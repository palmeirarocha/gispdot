alter table public.work_schedules
  add column is_active boolean not null default true;

revoke delete on public.work_schedules from authenticated;

create function public.ensure_active_schedule_assignment()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.schedule_id is not null
    and not exists (
      select 1
      from public.work_schedules as schedule
      where schedule.id = new.schedule_id
        and schedule.company_id = new.company_id
        and schedule.is_active
    ) then
    raise exception 'schedule_not_active' using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger company_members_require_active_schedule
before insert or update of schedule_id on public.company_members
for each row execute function public.ensure_active_schedule_assignment();

revoke all on function public.ensure_active_schedule_assignment() from public, anon, authenticated;

create table public.punch_corrections (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  member_id uuid not null,
  punch_event_id uuid not null references public.punch_events(id) on delete restrict,
  original_event_type text not null check (original_event_type in ('entry', 'break_start', 'break_end', 'exit')),
  original_happened_at timestamptz not null,
  proposed_event_type text not null check (proposed_event_type in ('entry', 'break_start', 'break_end', 'exit')),
  proposed_happened_at timestamptz not null,
  reason text not null check (char_length(btrim(reason)) between 5 and 500),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  proposed_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  decided_by uuid references auth.users(id) on delete restrict,
  decided_at timestamptz,
  employee_response text check (employee_response is null or char_length(employee_response) <= 500),
  foreign key (company_id, member_id)
    references public.company_members(company_id, id) on delete cascade,
  check (
    (status = 'pending' and decided_by is null and decided_at is null)
    or (status in ('accepted', 'rejected') and decided_by is not null and decided_at is not null)
  )
);

create unique index punch_corrections_one_pending_per_event_idx
  on public.punch_corrections(punch_event_id)
  where status = 'pending';

create index punch_corrections_member_time_idx
  on public.punch_corrections(company_id, member_id, original_happened_at desc);

alter table public.punch_corrections enable row level security;
revoke all on public.punch_corrections from public, anon, authenticated;
grant select on public.punch_corrections to authenticated;

create policy "Members can read permitted punch corrections"
on public.punch_corrections for select to authenticated
using (
  (select public.is_company_operational(company_id))
  and (
    (select public.is_company_admin(company_id))
    or (select public.is_my_company_membership(company_id, member_id))
  )
);

create function public.propose_punch_correction(
  p_punch_event_id uuid,
  p_event_type text,
  p_local_happened_at timestamp without time zone,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.punch_events%rowtype;
  v_timezone text;
  v_reason text;
  v_correction_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if p_event_type is null or p_event_type not in ('entry', 'break_start', 'break_end', 'exit')
    or p_local_happened_at is null then
    raise exception 'invalid_punch_correction' using errcode = '22023';
  end if;

  v_reason := nullif(pg_catalog.btrim(p_reason), '');
  if v_reason is null or pg_catalog.char_length(v_reason) < 5 or pg_catalog.char_length(v_reason) > 500 then
    raise exception 'punch_correction_reason_required' using errcode = '22023';
  end if;

  select event.* into v_event
  from public.punch_events as event
  join public.companies as company
    on company.id = event.company_id
    and company.status = 'active'
  where event.id = p_punch_event_id;
  if not found then
    raise exception 'punch_event_not_found' using errcode = 'P0002';
  end if;
  if not (select public.is_company_admin(v_event.company_id)) then
    raise exception 'company_admin_required' using errcode = '42501';
  end if;

  select company.timezone into v_timezone
  from public.companies as company
  where company.id = v_event.company_id;

  insert into public.punch_corrections (
    company_id, member_id, punch_event_id,
    original_event_type, original_happened_at,
    proposed_event_type, proposed_happened_at, reason, proposed_by
  )
  values (
    v_event.company_id, v_event.member_id, v_event.id,
    v_event.event_type, v_event.happened_at,
    p_event_type, p_local_happened_at at time zone v_timezone,
    v_reason, (select auth.uid())
  )
  returning id into v_correction_id;

  return v_correction_id;
exception
  when unique_violation then
    raise exception 'punch_correction_already_pending' using errcode = '23505';
end;
$$;

create function public.review_punch_correction(p_correction_id uuid, p_decision text, p_response text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_response text;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if p_decision is null or p_decision not in ('accepted', 'rejected') then
    raise exception 'invalid_punch_correction_decision' using errcode = '22023';
  end if;

  v_response := nullif(pg_catalog.btrim(p_response), '');
  if v_response is not null and pg_catalog.char_length(v_response) > 500 then
    raise exception 'punch_correction_response_too_long' using errcode = '22023';
  end if;

  update public.punch_corrections as correction
  set status = p_decision,
      decided_by = (select auth.uid()),
      decided_at = pg_catalog.now(),
      employee_response = v_response
  from public.company_members as member
  join public.companies as company
    on company.id = member.company_id
    and company.status = 'active'
  where correction.id = p_correction_id
    and correction.member_id = member.id
    and correction.company_id = member.company_id
    and member.user_id = (select auth.uid())
    and member.status = 'active'
    and correction.proposed_by <> (select auth.uid())
    and correction.status = 'pending';

  if not found then
    raise exception 'pending_punch_correction_not_found' using errcode = 'P0002';
  end if;
end;
$$;

create function public.get_effective_punch_events(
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
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if p_start is null or p_end is null or p_start >= p_end then
    raise exception 'invalid_punch_event_range' using errcode = '22023';
  end if;
  if not (select public.is_company_operational(p_company_id)) then
    raise exception 'active_company_membership_required' using errcode = '42501';
  end if;
  if (select public.is_company_admin(p_company_id)) then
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
    event.id,
    event.company_id,
    event.member_id,
    coalesce(correction.proposed_event_type, event.event_type),
    event.source,
    coalesce(correction.proposed_happened_at, event.happened_at),
    event.latitude,
    event.longitude,
    event.accuracy_meters,
    event.location_status,
    event.event_type,
    event.happened_at,
    correction.id,
    correction.reason
  from public.punch_events as event
  left join lateral (
    select item.id, item.proposed_event_type, item.proposed_happened_at, item.reason
    from public.punch_corrections as item
    where item.punch_event_id = event.id
      and item.status = 'accepted'
    order by item.decided_at desc, item.id desc
    limit 1
  ) as correction on true
  where event.company_id = p_company_id
    and (p_member_id is null or event.member_id = p_member_id)
    and coalesce(correction.proposed_happened_at, event.happened_at) >= p_start
    and coalesce(correction.proposed_happened_at, event.happened_at) < p_end
  order by coalesce(correction.proposed_happened_at, event.happened_at), event.id;
end;
$$;

create function public.build_timesheet_event_snapshot(p_member_id uuid, p_month_start date)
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
begin
  if (select auth.uid()) is null then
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
    and company.status = 'active'
    and (
      (member.user_id = (select auth.uid()) and member.status = 'active')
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
    'events',
    coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'event_id', event.id,
        'event_type', event.event_type,
        'source', event.source,
        'happened_at', event.happened_at,
        'original_event_type', event.original_event_type,
        'original_happened_at', event.original_happened_at,
        'correction_id', event.correction_id,
        'correction_reason', event.correction_reason
      )
      order by event.happened_at, event.id
    ),
    '[]'::jsonb
    )
  )
  into v_snapshot
  from public.get_effective_punch_events(v_company_id, p_member_id, v_start, v_end) as event;

  return v_snapshot;
end;
$$;

create function public.get_timesheet_fingerprint(p_member_id uuid, p_month_start date)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.encode(
    extensions.digest(
      pg_catalog.convert_to(public.build_timesheet_event_snapshot(p_member_id, p_month_start)::text, 'UTF8'),
      'sha256'
    ),
    'hex'
  );
$$;

create table public.timesheet_signatures (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  member_id uuid not null,
  month_start date not null check (pg_catalog.date_part('day', month_start) = 1),
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  event_snapshot jsonb not null,
  signed_by uuid not null references auth.users(id) on delete restrict,
  signed_at timestamptz not null default now(),
  foreign key (company_id, member_id)
    references public.company_members(company_id, id) on delete restrict
);

create index timesheet_signatures_latest_idx
  on public.timesheet_signatures(company_id, member_id, month_start, signed_at desc);
create unique index timesheet_signatures_one_per_version_idx
  on public.timesheet_signatures(company_id, member_id, month_start, content_hash);

alter table public.timesheet_signatures enable row level security;
revoke all on public.timesheet_signatures from public, anon, authenticated;
grant select on public.timesheet_signatures to authenticated;

create policy "Members can read permitted timesheet signatures"
on public.timesheet_signatures for select to authenticated
using (
  (select public.is_company_operational(company_id))
  and (
    (select public.is_company_admin(company_id))
    or (select public.is_my_company_membership(company_id, member_id))
  )
);

create function public.acknowledge_monthly_timesheet(
  p_member_id uuid,
  p_month_start date,
  p_expected_fingerprint text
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
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;

  select member.company_id, company.timezone into v_company_id, v_timezone
  from public.company_members as member
  join public.companies as company on company.id = member.company_id
  where member.id = p_member_id
    and member.user_id = (select auth.uid())
    and member.status = 'active'
    and company.status = 'active';
  if not found then
    raise exception 'only_the_employee_can_sign_their_timesheet' using errcode = '42501';
  end if;
  if p_month_start is null
    or pg_catalog.date_part('day', p_month_start) <> 1
    or p_month_start >= pg_catalog.date_trunc('month', pg_catalog.now() at time zone v_timezone)::date then
    raise exception 'timesheet_month_not_closed' using errcode = '22023';
  end if;
  v_start := p_month_start::timestamp at time zone v_timezone;
  v_end := (p_month_start + interval '1 month')::timestamp at time zone v_timezone;
  if exists (
    select 1
    from public.punch_corrections as correction
    where correction.company_id = v_company_id
      and correction.member_id = p_member_id
      and correction.status = 'pending'
      and (
        correction.original_happened_at >= v_start and correction.original_happened_at < v_end
        or correction.proposed_happened_at >= v_start and correction.proposed_happened_at < v_end
      )
  ) then
    raise exception 'timesheet_has_pending_corrections' using errcode = '22023';
  end if;

  v_snapshot := public.build_timesheet_event_snapshot(p_member_id, p_month_start);
  v_content_hash := pg_catalog.encode(
    extensions.digest(pg_catalog.convert_to(v_snapshot::text, 'UTF8'), 'sha256'),
    'hex'
  );
  if p_expected_fingerprint is null or p_expected_fingerprint <> v_content_hash then
    raise exception 'timesheet_changed_refresh_before_signing' using errcode = '40001';
  end if;

  insert into public.timesheet_signatures (
    company_id, member_id, month_start, content_hash, event_snapshot, signed_by
  )
  values (
    v_company_id, p_member_id, p_month_start, v_content_hash, v_snapshot, (select auth.uid())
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

revoke all on function public.propose_punch_correction(uuid, text, timestamp without time zone, text)
  from public, anon;
revoke all on function public.review_punch_correction(uuid, text, text)
  from public, anon;
revoke all on function public.get_effective_punch_events(uuid, uuid, timestamptz, timestamptz)
  from public, anon;
revoke all on function public.build_timesheet_event_snapshot(uuid, date)
  from public, anon;
revoke all on function public.get_timesheet_fingerprint(uuid, date)
  from public, anon;
revoke all on function public.acknowledge_monthly_timesheet(uuid, date, text)
  from public, anon;

grant execute on function public.propose_punch_correction(uuid, text, timestamp without time zone, text)
  to authenticated;
grant execute on function public.review_punch_correction(uuid, text, text)
  to authenticated;
grant execute on function public.get_effective_punch_events(uuid, uuid, timestamptz, timestamptz)
  to authenticated;
grant execute on function public.build_timesheet_event_snapshot(uuid, date)
  to authenticated;
grant execute on function public.get_timesheet_fingerprint(uuid, date)
  to authenticated;
grant execute on function public.acknowledge_monthly_timesheet(uuid, date, text)
  to authenticated;
