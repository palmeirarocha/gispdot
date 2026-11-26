alter table public.punch_events
  add column latitude double precision,
  add column longitude double precision,
  add column accuracy_meters double precision,
  add column location_status text not null default 'not_requested'
    check (location_status in ('captured', 'denied', 'unavailable', 'timeout', 'not_requested')),
  add constraint punch_events_latitude_range
    check (latitude is null or latitude between -90 and 90),
  add constraint punch_events_longitude_range
    check (longitude is null or longitude between -180 and 180),
  add constraint punch_events_location_accuracy_range
    check (accuracy_meters is null or accuracy_meters between 0 and 100000),
  add constraint punch_events_location_completeness
    check (
      (
        location_status = 'captured'
        and latitude is not null
        and longitude is not null
        and accuracy_meters is not null
      )
      or (
        location_status <> 'captured'
        and latitude is null
        and longitude is null
        and accuracy_meters is null
      )
    );

create function public.register_punch_internal(
  p_company_id uuid,
  p_event_type text,
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy_meters double precision,
  p_location_status text
)
returns public.punch_events
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member public.company_members%rowtype;
  v_timezone text;
  v_local_date date;
  v_last_event public.punch_events%rowtype;
  v_has_event boolean;
  v_event public.punch_events%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;

  if p_event_type is null or p_event_type not in ('entry', 'break_start', 'break_end', 'exit') then
    raise exception 'invalid_punch_type' using errcode = '22023';
  end if;

  if p_location_status is null
    or p_location_status not in ('captured', 'denied', 'unavailable', 'timeout', 'not_requested') then
    raise exception 'invalid_location_status' using errcode = '22023';
  end if;

  if p_location_status = 'captured' then
    if p_latitude is null
      or p_longitude is null
      or p_accuracy_meters is null
      or p_latitude not between -90 and 90
      or p_longitude not between -180 and 180
      or p_accuracy_meters not between 0 and 100000 then
      raise exception 'invalid_location_data' using errcode = '22023';
    end if;
  elsif p_latitude is not null or p_longitude is not null or p_accuracy_meters is not null then
    raise exception 'location_data_requires_capture_status' using errcode = '22023';
  end if;

  select *
  into v_member
  from public.company_members
  where company_id = p_company_id
    and user_id = (select auth.uid())
    and status = 'active'
  for update;

  if not found then
    raise exception 'active_membership_required' using errcode = '42501';
  end if;

  select timezone
  into v_timezone
  from public.companies
  where id = p_company_id;

  v_local_date := (pg_catalog.now() at time zone v_timezone)::date;

  select *
  into v_last_event
  from public.punch_events
  where company_id = p_company_id
    and member_id = v_member.id
    and (happened_at at time zone v_timezone)::date = v_local_date
  order by happened_at desc, created_at desc, id desc
  limit 1;
  v_has_event := found;

  if not v_has_event then
    if p_event_type <> 'entry' then
      raise exception 'first_punch_must_be_entry' using errcode = '22023';
    end if;
  elsif v_last_event.event_type = 'entry' then
    if p_event_type not in ('break_start', 'exit') then
      raise exception 'invalid_punch_transition' using errcode = '22023';
    end if;
  elsif v_last_event.event_type = 'break_start' then
    if p_event_type <> 'break_end' then
      raise exception 'invalid_punch_transition' using errcode = '22023';
    end if;
  elsif v_last_event.event_type = 'break_end' then
    if p_event_type not in ('break_start', 'exit') then
      raise exception 'invalid_punch_transition' using errcode = '22023';
    end if;
  else
    raise exception 'workday_already_closed' using errcode = '22023';
  end if;

  insert into public.punch_events (
    company_id,
    member_id,
    event_type,
    actor_user_id,
    latitude,
    longitude,
    accuracy_meters,
    location_status
  )
  values (
    p_company_id,
    v_member.id,
    p_event_type,
    (select auth.uid()),
    p_latitude,
    p_longitude,
    p_accuracy_meters,
    p_location_status
  )
  returning * into v_event;

  return v_event;
end;
$$;

revoke all on function public.register_punch_internal(uuid, text, double precision, double precision, double precision, text)
  from public, anon, authenticated;

create or replace function public.register_punch(p_company_id uuid, p_event_type text)
returns public.punch_events
language plpgsql
security definer
set search_path = ''
as $$
begin
  return public.register_punch_internal(
    p_company_id,
    p_event_type,
    null,
    null,
    null,
    'not_requested'
  );
end;
$$;

create function public.register_punch(
  p_company_id uuid,
  p_event_type text,
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy_meters double precision,
  p_location_status text
)
returns public.punch_events
language sql
security definer
set search_path = ''
as $$
  select public.register_punch_internal(
    p_company_id,
    p_event_type,
    p_latitude,
    p_longitude,
    p_accuracy_meters,
    p_location_status
  );
$$;

revoke all on function public.register_punch(uuid, text, double precision, double precision, double precision, text)
  from public, anon;
grant execute on function public.register_punch(uuid, text, double precision, double precision, double precision, text)
  to authenticated;
