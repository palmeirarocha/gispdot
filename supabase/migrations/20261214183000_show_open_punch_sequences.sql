create function public.get_open_punch_events_with_work_date(
  p_company_id uuid,
  p_member_id uuid
)
returns table (
  id uuid,
  company_id uuid,
  member_id uuid,
  event_type text,
  source text,
  happened_at timestamptz,
  work_date date,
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
  if coalesce((select auth.role()), '') = 'service_role' then
    if not exists (
      select 1 from public.companies as company
      where company.id = p_company_id and company.status = 'active'
    ) or (p_member_id is not null and not exists (
      select 1 from public.company_members as member
      where member.id = p_member_id and member.company_id = p_company_id and member.status = 'active'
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
  with effective_events as (
    select
      event.id,
      event.company_id,
      event.member_id,
      coalesce(correction.proposed_event_type, event.event_type) as event_type,
      event.source,
      coalesce(correction.proposed_happened_at, event.happened_at) as happened_at,
      event.work_date,
      event.latitude,
      event.longitude,
      event.accuracy_meters,
      event.location_status,
      event.event_type as original_event_type,
      event.happened_at as original_happened_at,
      correction.id as correction_id,
      correction.reason as correction_reason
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

    union all

    select
      correction.id,
      correction.company_id,
      correction.member_id,
      correction.proposed_event_type,
      'admin'::text,
      correction.proposed_happened_at,
      correction.work_date,
      null::double precision,
      null::double precision,
      null::double precision,
      'not_requested'::text,
      null::text,
      null::timestamptz,
      correction.id,
      correction.reason
    from public.punch_corrections as correction
    where correction.punch_event_id is null
      and correction.status = 'accepted'
      and correction.company_id = p_company_id
      and (p_member_id is null or correction.member_id = p_member_id)
  ),
  latest_event_by_member as (
    select distinct on (event.member_id)
      event.member_id,
      event.event_type,
      event.work_date
    from effective_events as event
    order by event.member_id, event.happened_at desc, event.id desc
  ),
  open_work_dates as (
    select latest.member_id, latest.work_date
    from latest_event_by_member as latest
    where latest.event_type in ('entry', 'break_start', 'break_end', 'overtime_start')
  )
  select event.*
  from effective_events as event
  join open_work_dates as open_date
    on open_date.member_id = event.member_id
    and open_date.work_date = event.work_date
  order by event.happened_at, event.id;
end;
$$;

revoke all on function public.get_open_punch_events_with_work_date(uuid, uuid) from public, anon;
grant execute on function public.get_open_punch_events_with_work_date(uuid, uuid) to authenticated, service_role;
