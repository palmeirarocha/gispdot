alter table public.timesheet_signatures
  add column signature_method text not null default 'legacy_simple'
    check (signature_method in ('legacy_simple', 'authenticated_acceptance')),
  add column capture_ip inet,
  add column user_agent text check (user_agent is null or char_length(user_agent) <= 512),
  add column location_status text not null default 'legacy'
    check (location_status in ('captured', 'denied', 'unavailable', 'not_requested', 'legacy')),
  add column latitude double precision,
  add column longitude double precision,
  add column accuracy_meters double precision,
  add column consent_version text,
  add constraint timesheet_signature_location_check check (
    (location_status = 'captured'
      and latitude is not null
      and latitude between -90 and 90
      and longitude is not null
      and longitude between -180 and 180
      and accuracy_meters is not null
      and accuracy_meters between 0 and 100000)
    or (location_status <> 'captured'
      and latitude is null
      and longitude is null
      and accuracy_meters is null)
  ),
  add constraint timesheet_signature_evidence_method_check check (
    (signature_method = 'legacy_simple' and consent_version is null)
    or (signature_method = 'authenticated_acceptance' and consent_version = 'timesheet-acceptance-v1')
  );

create or replace function public.get_effective_punch_events(
  p_company_id uuid,
  p_member_id uuid,
  p_start timestamptz,
  p_end timestamptz
)
returns table (
  id uuid,
  company_id uuid,
  member_id uuid,
  event_type text,
  source text,
  happened_at timestamptz,
  latitude double precision,
  longitude double precision,
  accuracy_meters double precision,
  location_status text,
  original_event_type text,
  original_happened_at timestamptz,
  correction_id uuid,
  correction_reason text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null and coalesce((select auth.role()), '') <> 'service_role' then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if p_start is null or p_end is null or p_start >= p_end then
    raise exception 'invalid_punch_event_range' using errcode = '22023';
  end if;
  if coalesce((select auth.role()), '') = 'service_role' then
    if not exists (
      select 1
      from public.companies as company
      where company.id = p_company_id and company.status = 'active'
    ) or (p_member_id is not null and not exists (
      select 1
      from public.company_members as member
      where member.id = p_member_id
        and member.company_id = p_company_id
        and member.status = 'active'
    )) then
      raise exception 'company_member_not_found' using errcode = 'P0002';
    end if;
  elsif not (select public.is_company_operational(p_company_id)) then
    raise exception 'active_company_membership_required' using errcode = '42501';
  elsif (select public.is_company_admin(p_company_id)) then
    if p_member_id is not null and not exists (
      select 1 from public.company_members as member
      where member.id = p_member_id and member.company_id = p_company_id
    ) then
      raise exception 'company_member_not_found' using errcode = 'P0002';
    end if;
  elsif p_member_id is null or not (select public.is_my_company_membership(p_company_id, p_member_id)) then
    raise exception 'punch_event_permission_denied' using errcode = '42501';
  end if;

  return query
  select
    event.id, event.company_id, event.member_id,
    coalesce(correction.proposed_event_type, event.event_type),
    event.source,
    coalesce(correction.proposed_happened_at, event.happened_at),
    event.latitude, event.longitude, event.accuracy_meters, event.location_status,
    event.event_type, event.happened_at, correction.id, correction.reason
  from public.punch_events as event
  left join lateral (
    select item.id, item.proposed_event_type, item.proposed_happened_at, item.reason
    from public.punch_corrections as item
    where item.punch_event_id = event.id and item.status = 'accepted'
    order by item.decided_at desc, item.id desc
    limit 1
  ) as correction on true
  where event.company_id = p_company_id
    and (p_member_id is null or event.member_id = p_member_id)
    and coalesce(correction.proposed_happened_at, event.happened_at) >= p_start
    and coalesce(correction.proposed_happened_at, event.happened_at) < p_end

  union all

  select
    correction.id, correction.company_id, correction.member_id,
    correction.proposed_event_type, 'admin'::text, correction.proposed_happened_at,
    null::double precision, null::double precision, null::double precision, 'not_requested'::text,
    null::text, null::timestamptz, correction.id, correction.reason
  from public.punch_corrections as correction
  where correction.punch_event_id is null
    and correction.status = 'accepted'
    and correction.company_id = p_company_id
    and (p_member_id is null or correction.member_id = p_member_id)
    and correction.proposed_happened_at >= p_start
    and correction.proposed_happened_at < p_end
  order by 6, 1;
end;
$$;

create or replace function public.build_timesheet_event_snapshot(p_member_id uuid, p_month_start date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_company_id uuid;
  v_timezone text;
  v_company_name text;
  v_member_name text;
  v_month_end date;
  v_start timestamptz;
  v_end timestamptz;
  v_snapshot jsonb;
  v_adjustments jsonb;
begin
  if (select auth.uid()) is null and coalesce((select auth.role()), '') <> 'service_role' then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if p_month_start is null or pg_catalog.date_part('day', p_month_start) is distinct from 1 then
    raise exception 'invalid_timesheet_month' using errcode = '22023';
  end if;

  select member.company_id, company.timezone, company.name, member.full_name
    into v_company_id, v_timezone, v_company_name, v_member_name
  from public.company_members as member
  join public.companies as company on company.id = member.company_id
  where member.id = p_member_id
    and member.status = 'active'
    and company.status = 'active'
    and (
      coalesce((select auth.role()), '') = 'service_role'
      or member.user_id = (select auth.uid())
      or (select public.is_company_admin(member.company_id))
    );
  if not found then
    raise exception 'timesheet_permission_denied' using errcode = '42501';
  end if;

  v_month_end := (p_month_start + interval '1 month')::date;
  v_start := p_month_start::timestamp at time zone v_timezone;
  v_end := v_month_end::timestamp at time zone v_timezone;

  select pg_catalog.jsonb_build_object(
    'format_version', 1,
    'company_id', v_company_id,
    'company_name', v_company_name,
    'member_id', p_member_id,
    'member_name', v_member_name,
    'month_start', p_month_start,
    'timezone', v_timezone,
    'events', coalesce(
      (
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'event_id', event.id,
            'event_type', event.event_type,
            'source', event.source,
            'happened_at', event.happened_at,
            'original_event_type', event.original_event_type,
            'original_happened_at', event.original_happened_at,
            'correction_id', event.correction_id,
            'correction_reason', event.correction_reason
          ) order by event.happened_at, event.id
        )
        from public.get_effective_punch_events(v_company_id, p_member_id, v_start, v_end) as event
      ),
      '[]'::jsonb
    )
  )
  into v_snapshot;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'adjustment_id', adjustment.id,
        'work_date', adjustment.work_date,
        'adjustment_type', adjustment.adjustment_type,
        'minutes', adjustment.minutes,
        'reason', adjustment.reason,
        'status', adjustment.status,
        'decided_at', adjustment.decided_at
      ) order by adjustment.work_date, adjustment.created_at, adjustment.id
    ),
    '[]'::jsonb
  )
  into v_adjustments
  from public.attendance_adjustments as adjustment
  where adjustment.company_id = v_company_id
    and adjustment.member_id = p_member_id
    and adjustment.work_date >= p_month_start
    and adjustment.work_date < v_month_end
    and adjustment.status = 'accepted';

  if v_adjustments <> '[]'::jsonb then
    v_snapshot := v_snapshot || pg_catalog.jsonb_build_object('adjustments', v_adjustments);
  end if;
  return v_snapshot;
end;
$$;

create function public.acknowledge_monthly_timesheet_with_evidence(
  p_member_id uuid,
  p_month_start date,
  p_expected_fingerprint text,
  p_signed_by uuid,
  p_capture_ip text,
  p_user_agent text,
  p_location_status text,
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy_meters double precision
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid;
  v_timezone text;
  v_snapshot jsonb;
  v_content_hash text;
  v_signature_id uuid;
  v_start timestamptz;
  v_end timestamptz;
begin
  if coalesce((select auth.role()), '') <> 'service_role' then
    raise exception 'trusted_signature_capture_required' using errcode = '42501';
  end if;
  if p_member_id is null or p_signed_by is null
    or p_month_start is null or pg_catalog.date_part('day', p_month_start) <> 1
    or p_expected_fingerprint is null or p_expected_fingerprint !~ '^[0-9a-f]{64}$'
    or (p_capture_ip is not null and pg_catalog.char_length(p_capture_ip) > 64)
    or (p_user_agent is not null and pg_catalog.char_length(p_user_agent) > 512)
    or p_location_status is null
    or p_location_status not in ('captured', 'denied', 'unavailable', 'not_requested')
    or (p_location_status = 'captured'
      and (p_latitude is null or p_latitude not between -90 and 90
        or p_longitude is null or p_longitude not between -180 and 180
        or p_accuracy_meters is null or p_accuracy_meters not between 0 and 100000))
    or (p_location_status <> 'captured'
      and (p_latitude is not null or p_longitude is not null or p_accuracy_meters is not null)) then
    raise exception 'invalid_timesheet_signature_evidence' using errcode = '22023';
  end if;

  select member.company_id, company.timezone
    into v_company_id, v_timezone
  from public.company_members as member
  join public.companies as company
    on company.id = member.company_id and company.status = 'active'
  where member.id = p_member_id
    and member.user_id = p_signed_by
    and member.status = 'active';
  if not found then
    raise exception 'only_the_employee_can_sign_their_timesheet' using errcode = '42501';
  end if;
  if p_month_start >= pg_catalog.date_trunc('month', pg_catalog.now() at time zone v_timezone)::date then
    raise exception 'timesheet_month_not_closed' using errcode = '22023';
  end if;

  v_start := p_month_start::timestamp at time zone v_timezone;
  v_end := (p_month_start + interval '1 month')::timestamp at time zone v_timezone;
  if exists (
    select 1 from public.punch_corrections as correction
    where correction.company_id = v_company_id
      and correction.member_id = p_member_id
      and correction.status = 'pending'
      and (
        (correction.original_happened_at >= v_start and correction.original_happened_at < v_end)
        or (correction.proposed_happened_at >= v_start and correction.proposed_happened_at < v_end)
      )
  ) or exists (
    select 1 from public.attendance_adjustments as adjustment
    where adjustment.company_id = v_company_id
      and adjustment.member_id = p_member_id
      and adjustment.status = 'pending'
      and adjustment.work_date >= p_month_start
      and adjustment.work_date < (p_month_start + interval '1 month')::date
  ) then
    raise exception 'timesheet_has_pending_changes' using errcode = '22023';
  end if;

  v_snapshot := public.build_timesheet_event_snapshot(p_member_id, p_month_start);
  v_content_hash := pg_catalog.encode(
    extensions.digest(pg_catalog.convert_to(v_snapshot::text, 'UTF8'), 'sha256'),
    'hex'
  );
  if p_expected_fingerprint <> v_content_hash then
    raise exception 'timesheet_changed_refresh_before_signing' using errcode = '40001';
  end if;

  insert into public.timesheet_signatures (
    company_id, member_id, month_start, content_hash, event_snapshot, signed_by,
    signature_method, capture_ip, user_agent, location_status, latitude,
    longitude, accuracy_meters, consent_version
  )
  values (
    v_company_id, p_member_id, p_month_start, v_content_hash, v_snapshot, p_signed_by,
    'authenticated_acceptance', nullif(p_capture_ip, '')::inet, p_user_agent, p_location_status,
    p_latitude, p_longitude, p_accuracy_meters, 'timesheet-acceptance-v1'
  )
  on conflict (company_id, member_id, month_start, content_hash) do nothing
  returning id into v_signature_id;

  if v_signature_id is null then
    select signature.id into v_signature_id
    from public.timesheet_signatures as signature
    where signature.company_id = v_company_id
      and signature.member_id = p_member_id
      and signature.month_start = p_month_start
      and signature.content_hash = v_content_hash;
  end if;
  return v_signature_id;
end;
$$;

revoke all on function public.acknowledge_monthly_timesheet(uuid, date, text)
  from authenticated;
revoke all on function public.acknowledge_monthly_timesheet_with_evidence(
  uuid, date, text, uuid, text, text, text, double precision, double precision, double precision
) from public, anon, authenticated;
grant execute on function public.acknowledge_monthly_timesheet_with_evidence(
  uuid, date, text, uuid, text, text, text, double precision, double precision, double precision
) to service_role;
grant execute on function public.get_effective_punch_events(uuid, uuid, timestamptz, timestamptz)
  to service_role;
grant execute on function public.build_timesheet_event_snapshot(uuid, date)
  to service_role;
