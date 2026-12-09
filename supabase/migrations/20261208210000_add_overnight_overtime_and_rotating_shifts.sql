alter table public.work_schedules
  drop constraint if exists work_schedules_end_time_check;

alter table public.work_schedules
  add column shift_duration_minutes smallint,
  add column cycle_work_days smallint,
  add column cycle_rest_days smallint,
  add column cycle_start_date date;

update public.work_schedules
set shift_duration_minutes = case
  when end_time > start_time
    then (pg_catalog.date_part('epoch', end_time - start_time) / 60)::smallint
  else (pg_catalog.date_part('epoch', end_time - start_time + interval '1 day') / 60)::smallint
end;

alter table public.work_schedules
  alter column shift_duration_minutes set not null,
  alter column shift_duration_minutes set default 480,
  add constraint work_schedules_shift_duration_minutes_check
    check (shift_duration_minutes between 1 and 1440),
  add constraint work_schedules_cycle_configuration_check
    check (
      (cycle_work_days is null and cycle_rest_days is null and cycle_start_date is null)
      or (
        cycle_work_days is not null
        and cycle_rest_days is not null
        and cycle_start_date is not null
        and cycle_work_days between 1 and 31
        and cycle_rest_days between 1 and 31
        and cycle_work_days + cycle_rest_days <= 35
      )
    );

create function public.sync_work_schedule_end_time()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.shift_duration_minutes is null or new.shift_duration_minutes not between 1 and 1440 then
    raise exception 'invalid_shift_duration' using errcode = '22023';
  end if;
  new.end_time := (new.start_time + pg_catalog.make_interval(mins => new.shift_duration_minutes))::time;
  return new;
end;
$$;

update public.work_schedules
set end_time = (start_time + pg_catalog.make_interval(mins => shift_duration_minutes))::time;

alter table public.work_schedules
  add constraint work_schedules_end_matches_duration_check
    check (end_time = (start_time + pg_catalog.make_interval(mins => shift_duration_minutes))::time);

create trigger work_schedules_sync_end_time
before insert or update of start_time, shift_duration_minutes
on public.work_schedules
for each row execute function public.sync_work_schedule_end_time();

revoke all on function public.sync_work_schedule_end_time() from public, anon, authenticated;

drop trigger if exists punch_events_immutable on public.punch_events;

alter table public.punch_events
  add column work_date date;

update public.punch_events as event
set work_date = (event.happened_at at time zone company.timezone)::date
from public.companies as company
where company.id = event.company_id;

alter table public.punch_events
  alter column work_date set not null,
  drop constraint if exists punch_events_event_type_check,
  add constraint punch_events_event_type_check
    check (event_type in ('entry', 'break_start', 'break_end', 'exit', 'overtime_start', 'overtime_end'));

create trigger punch_events_immutable
before update or delete on public.punch_events
for each row execute function public.prevent_punch_event_mutation();

create index punch_events_member_work_date_idx
  on public.punch_events(company_id, member_id, work_date, happened_at);

alter table public.punch_corrections
  add column work_date date;

update public.punch_corrections as correction
set work_date = coalesce(
  (select event.work_date
   from public.punch_events as event
   where event.id = correction.punch_event_id),
  (correction.proposed_happened_at at time zone company.timezone)::date
)
from public.companies as company
where company.id = correction.company_id;

alter table public.punch_corrections
  alter column work_date set not null;

alter table public.punch_corrections
  drop constraint if exists punch_corrections_original_event_type_check,
  drop constraint if exists punch_corrections_proposed_event_type_check,
  add constraint punch_corrections_original_event_type_check
    check (original_event_type is null or original_event_type in (
      'entry', 'break_start', 'break_end', 'exit', 'overtime_start', 'overtime_end'
    )),
  add constraint punch_corrections_proposed_event_type_check
    check (proposed_event_type in (
      'entry', 'break_start', 'break_end', 'exit', 'overtime_start', 'overtime_end'
    ));

create or replace function public.register_punch_internal(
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
  v_work_date date;
  v_last_event public.punch_events%rowtype;
  v_has_event boolean;
  v_event public.punch_events%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if p_event_type is null or p_event_type not in (
    'entry', 'break_start', 'break_end', 'exit', 'overtime_start', 'overtime_end'
  ) then
    raise exception 'invalid_punch_type' using errcode = '22023';
  end if;
  if p_location_status is null
    or p_location_status not in ('captured', 'denied', 'unavailable', 'timeout', 'not_requested') then
    raise exception 'invalid_location_status' using errcode = '22023';
  end if;
  if p_location_status = 'captured' then
    if p_latitude is null or p_longitude is null or p_accuracy_meters is null
      or p_latitude not between -90 and 90 or p_longitude not between -180 and 180
      or p_accuracy_meters not between 0 and 100000 then
      raise exception 'invalid_location_data' using errcode = '22023';
    end if;
  elsif p_latitude is not null or p_longitude is not null or p_accuracy_meters is not null then
    raise exception 'location_data_requires_capture_status' using errcode = '22023';
  end if;

  select member.* into v_member
  from public.company_members as member
  where member.company_id = p_company_id
    and member.user_id = (select auth.uid())
    and member.status = 'active'
    and (select public.is_company_operational(p_company_id))
  for update;
  if not found then
    raise exception 'active_membership_required' using errcode = '42501';
  end if;

  select company.timezone into v_timezone
  from public.companies as company
  where company.id = p_company_id and company.status = 'active';
  if not found then
    raise exception 'company_suspended' using errcode = '42501';
  end if;
  v_local_date := (pg_catalog.now() at time zone v_timezone)::date;

  select event.* into v_last_event
  from public.punch_events as event
  where event.company_id = p_company_id and event.member_id = v_member.id
  order by event.happened_at desc, event.created_at desc, event.id desc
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
  elsif v_last_event.event_type = 'exit' then
    if p_event_type not in ('entry', 'overtime_start') then
      raise exception 'invalid_punch_transition' using errcode = '22023';
    end if;
  elsif v_last_event.event_type = 'overtime_start' then
    if p_event_type <> 'overtime_end' then
      raise exception 'invalid_punch_transition' using errcode = '22023';
    end if;
  elsif v_last_event.event_type = 'overtime_end' then
    if p_event_type <> 'entry' then
      raise exception 'invalid_punch_transition' using errcode = '22023';
    end if;
  else
    raise exception 'invalid_punch_transition' using errcode = '22023';
  end if;

  if p_event_type = 'entry' then
    v_work_date := v_local_date;
  else
    select event.work_date into v_work_date
    from public.punch_events as event
    where event.company_id = p_company_id
      and event.member_id = v_member.id
      and event.event_type = 'entry'
    order by event.happened_at desc, event.created_at desc, event.id desc
    limit 1;
    v_work_date := coalesce(v_work_date, v_local_date);
  end if;

  insert into public.punch_events (
    company_id, member_id, event_type, actor_user_id, latitude, longitude,
    accuracy_meters, location_status, work_date
  )
  values (
    p_company_id, v_member.id, p_event_type, (select auth.uid()), p_latitude,
    p_longitude, p_accuracy_meters, p_location_status, v_work_date
  )
  returning * into v_event;

  return v_event;
end;
$$;

create or replace function public.register_whatsapp_punch_internal(
  p_company_id uuid,
  p_member_id uuid,
  p_event_type text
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
  v_work_date date;
  v_last_event public.punch_events%rowtype;
  v_event public.punch_events%rowtype;
begin
  if coalesce((select auth.role()), '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_event_type is null or p_event_type not in (
    'entry', 'break_start', 'break_end', 'exit', 'overtime_start', 'overtime_end'
  ) then
    raise exception 'invalid_punch_type' using errcode = '22023';
  end if;

  select member.* into v_member
  from public.company_members as member
  join public.companies as company on company.id = member.company_id
  where member.id = p_member_id
    and member.company_id = p_company_id
    and member.status = 'active'
    and company.status = 'active'
  for update of member;
  if not found then
    raise exception 'active_membership_required' using errcode = '42501';
  end if;
  select company.timezone into v_timezone
  from public.companies as company where company.id = p_company_id;
  v_local_date := (pg_catalog.now() at time zone v_timezone)::date;

  select event.* into v_last_event
  from public.punch_events as event
  where event.company_id = p_company_id and event.member_id = p_member_id
  order by event.happened_at desc, event.created_at desc, event.id desc
  limit 1;

  if not found then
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
  elsif v_last_event.event_type = 'exit' then
    if p_event_type not in ('entry', 'overtime_start') then
      raise exception 'invalid_punch_transition' using errcode = '22023';
    end if;
  elsif v_last_event.event_type = 'overtime_start' then
    if p_event_type <> 'overtime_end' then
      raise exception 'invalid_punch_transition' using errcode = '22023';
    end if;
  elsif v_last_event.event_type = 'overtime_end' then
    if p_event_type <> 'entry' then
      raise exception 'invalid_punch_transition' using errcode = '22023';
    end if;
  else
    raise exception 'invalid_punch_transition' using errcode = '22023';
  end if;

  if p_event_type = 'entry' then
    v_work_date := v_local_date;
  else
    select event.work_date into v_work_date
    from public.punch_events as event
    where event.company_id = p_company_id
      and event.member_id = p_member_id
      and event.event_type = 'entry'
    order by event.happened_at desc, event.created_at desc, event.id desc
    limit 1;
    v_work_date := coalesce(v_work_date, v_local_date);
  end if;

  insert into public.punch_events (
    company_id, member_id, event_type, source, actor_user_id, work_date
  )
  values (p_company_id, p_member_id, p_event_type, 'whatsapp', v_member.user_id, v_work_date)
  returning * into v_event;
  return v_event;
end;
$$;

revoke all on function public.register_whatsapp_punch_internal(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.register_whatsapp_punch_internal(uuid, uuid, text)
  to service_role;

create function public.process_uazapi_extended_message(
  p_message_id text,
  p_sender_number text,
  p_action text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_previous_response text;
  v_response text;
  v_sender_hash text;
  v_request_count integer;
  v_link public.whatsapp_member_links%rowtype;
  v_event public.punch_events%rowtype;
  v_timezone text;
begin
  if coalesce((select auth.role()), '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_message_id is null or pg_catalog.char_length(p_message_id) not between 1 and 256
    or p_sender_number is null or p_sender_number !~ '^[0-9]{10,15}$'
    or p_action is null or p_action not in ('overtime_start', 'overtime_end', 'help', 'unknown') then
    raise exception 'invalid_whatsapp_message' using errcode = '22023';
  end if;

  insert into public.whatsapp_processed_messages (message_id, response_text)
  values (p_message_id, '')
  on conflict (message_id) do nothing;
  if not found then
    select message.response_text into v_previous_response
    from public.whatsapp_processed_messages as message
    where message.message_id = p_message_id;
    return pg_catalog.jsonb_build_object('response_text', coalesce(v_previous_response, ''), 'duplicate', true);
  end if;

  v_sender_hash := pg_catalog.encode(
    extensions.digest(pg_catalog.convert_to(p_sender_number, 'UTF8'), 'sha256'),
    'hex'
  );
  insert into public.whatsapp_sender_rate_limits (sender_hash, window_started_at, request_count)
  values (v_sender_hash, pg_catalog.now(), 1)
  on conflict (sender_hash) do update
  set window_started_at = case
        when public.whatsapp_sender_rate_limits.window_started_at < pg_catalog.now() - interval '10 minutes'
          then pg_catalog.now()
        else public.whatsapp_sender_rate_limits.window_started_at
      end,
      request_count = case
        when public.whatsapp_sender_rate_limits.window_started_at < pg_catalog.now() - interval '10 minutes'
          then 1
        when public.whatsapp_sender_rate_limits.request_count >= 31 then 31
        else public.whatsapp_sender_rate_limits.request_count + 1
      end
  returning request_count into v_request_count;

  if v_request_count > 30 then
    v_response := 'Muitas mensagens em pouco tempo. Aguarde alguns minutos e tente novamente.';
  elsif p_action in ('help', 'unknown') then
    v_response := E'Comandos de ponto:\nENTRADA — iniciar uma jornada\nINTERVALO — iniciar intervalo\nRETORNO — voltar do intervalo\nSAÍDA — encerrar o turno normal\nINICIAR HE — iniciar horas extras após a saída\nFIM HE — encerrar as horas extras\n\nPara vincular seu número, gere um código no GISP Dot e envie: VINCULAR <código>';
  else
    select link.* into v_link
    from public.whatsapp_member_links as link
    join public.company_members as member
      on member.id = link.member_id and member.company_id = link.company_id
    join public.companies as company
      on company.id = link.company_id and company.status = 'active'
    where link.phone_number = p_sender_number
      and link.revoked_at is null
      and member.status = 'active';

    if not found then
      v_response := 'Número ainda não vinculado ou acesso suspenso. Entre no GISP Dot para verificar seu vínculo.';
    else
      select company.timezone into v_timezone
      from public.companies as company where company.id = v_link.company_id;
      begin
        v_event := public.register_whatsapp_punch_internal(
          v_link.company_id, v_link.member_id, p_action
        );
        v_response := case p_action
          when 'overtime_start' then 'Início das horas extras registrado às '
          else 'Saída das horas extras registrada às '
        end || pg_catalog.to_char(v_event.happened_at at time zone v_timezone, 'HH24:MI') || '.';
      exception
        when sqlstate '22023' then
          v_response := case sqlerrm
            when 'first_punch_must_be_entry' then 'A primeira marcação deve ser ENTRADA.'
            when 'invalid_punch_transition' then 'Essa marcação não corresponde à próxima etapa. Digite AJUDA para ver as opções.'
            else 'Comando inválido. Digite AJUDA para ver as opções.'
          end;
        when sqlstate '42501' then
          v_response := 'Sua empresa ou seu acesso está suspenso. Fale com a administração.';
      end;
    end if;
  end if;

  update public.whatsapp_processed_messages
  set response_text = v_response
  where message_id = p_message_id;
  return pg_catalog.jsonb_build_object('response_text', v_response, 'duplicate', false);
end;
$$;

revoke all on function public.process_uazapi_extended_message(text, text, text)
  from public, anon, authenticated;
grant execute on function public.process_uazapi_extended_message(text, text, text)
  to service_role;

create or replace function public.get_effective_punch_events_with_work_date(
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
declare
  v_timezone text;
begin
  if (select auth.uid()) is null and coalesce((select auth.role()), '') <> 'service_role' then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if p_start is null or p_end is null or p_start >= p_end then
    raise exception 'invalid_punch_event_range' using errcode = '22023';
  end if;
  select company.timezone into v_timezone
  from public.companies as company
  where company.id = p_company_id;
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
  select
    event.id, event.company_id, event.member_id,
    coalesce(correction.proposed_event_type, event.event_type),
    event.source,
    coalesce(correction.proposed_happened_at, event.happened_at),
    event.work_date,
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
    and event.work_date >= (p_start at time zone v_timezone)::date
    and event.work_date <= ((p_end - interval '1 microsecond') at time zone v_timezone)::date

  union all

  select
    correction.id, correction.company_id, correction.member_id,
    correction.proposed_event_type, 'admin'::text, correction.proposed_happened_at,
    correction.work_date,
    null::double precision, null::double precision, null::double precision, 'not_requested'::text,
    null::text, null::timestamptz, correction.id, correction.reason
  from public.punch_corrections as correction
  where correction.punch_event_id is null
    and correction.status = 'accepted'
    and correction.company_id = p_company_id
    and (p_member_id is null or correction.member_id = p_member_id)
    and correction.work_date >= (p_start at time zone v_timezone)::date
    and correction.work_date <= ((p_end - interval '1 microsecond') at time zone v_timezone)::date
  order by 6, 1;
end;
$$;

revoke all on function public.get_effective_punch_events_with_work_date(uuid, uuid, timestamptz, timestamptz)
  from public, anon;
grant execute on function public.get_effective_punch_events_with_work_date(uuid, uuid, timestamptz, timestamptz)
  to authenticated, service_role;

create or replace function public.propose_punch_correction(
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
  if p_event_type is null or p_event_type not in (
    'entry', 'break_start', 'break_end', 'exit', 'overtime_start', 'overtime_end'
  ) or p_local_happened_at is null then
    raise exception 'invalid_punch_correction' using errcode = '22023';
  end if;
  v_reason := nullif(pg_catalog.btrim(p_reason), '');
  if v_reason is null or pg_catalog.char_length(v_reason) not between 5 and 500 then
    raise exception 'punch_correction_reason_required' using errcode = '22023';
  end if;

  select event.* into v_event
  from public.punch_events as event
  join public.companies as company
    on company.id = event.company_id and company.status = 'active'
  where event.id = p_punch_event_id;
  if not found then
    raise exception 'punch_event_not_found' using errcode = 'P0002';
  end if;
  if not (select public.is_company_admin(v_event.company_id)) then
    raise exception 'company_admin_required' using errcode = '42501';
  end if;
  select company.timezone into v_timezone
  from public.companies as company where company.id = v_event.company_id;

  insert into public.punch_corrections (
    company_id, member_id, punch_event_id, original_event_type, original_happened_at,
    proposed_event_type, proposed_happened_at, work_date, reason, proposed_by
  )
  values (
    v_event.company_id, v_event.member_id, v_event.id, v_event.event_type, v_event.happened_at,
    p_event_type, p_local_happened_at at time zone v_timezone, v_event.work_date,
    v_reason, (select auth.uid())
  )
  returning id into v_correction_id;
  return v_correction_id;
exception
  when unique_violation then
    raise exception 'punch_correction_already_pending' using errcode = '23505';
end;
$$;

create or replace function public.propose_missing_punch(
  p_member_id uuid,
  p_work_date date,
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
  v_company_id uuid;
  v_timezone text;
  v_reason text := nullif(pg_catalog.btrim(p_reason), '');
  v_correction_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if p_work_date is null
    or p_local_happened_at is null
    or p_local_happened_at::date not between p_work_date and p_work_date + 1
    or p_event_type is null
    or p_event_type not in ('entry', 'break_start', 'break_end', 'exit', 'overtime_start', 'overtime_end')
    or v_reason is null or pg_catalog.char_length(v_reason) not between 5 and 500 then
    raise exception 'invalid_missing_punch_proposal' using errcode = '22023';
  end if;

  select member.company_id, company.timezone
    into v_company_id, v_timezone
  from public.company_members as member
  join public.companies as company
    on company.id = member.company_id and company.status = 'active'
  where member.id = p_member_id
    and member.status = 'active'
    and (select public.is_company_admin(member.company_id));
  if not found then
    raise exception 'attendance_adjustment_admin_required' using errcode = '42501';
  end if;

  insert into public.punch_corrections (
    company_id, member_id, punch_event_id, original_event_type, original_happened_at,
    proposed_event_type, proposed_happened_at, work_date, reason, proposed_by
  )
  values (
    v_company_id, p_member_id, null, null, null, p_event_type,
    p_local_happened_at at time zone v_timezone, p_work_date,
    v_reason, (select auth.uid())
  )
  returning id into v_correction_id;
  return v_correction_id;
end;
$$;

revoke all on function public.propose_punch_correction(uuid, text, timestamp without time zone, text)
  from public, anon;
grant execute on function public.propose_punch_correction(uuid, text, timestamp without time zone, text)
  to authenticated;
revoke all on function public.propose_missing_punch(uuid, date, text, timestamp without time zone, text)
  from public, anon;
grant execute on function public.propose_missing_punch(uuid, date, text, timestamp without time zone, text)
  to authenticated;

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
    'format_version', 2,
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
            'work_date', event.work_date,
            'original_event_type', event.original_event_type,
            'original_happened_at', event.original_happened_at,
            'correction_id', event.correction_id,
            'correction_reason', event.correction_reason
          ) order by event.happened_at, event.id
        )
        from public.get_effective_punch_events_with_work_date(
          v_company_id, p_member_id, v_start - interval '36 hours', v_end + interval '36 hours'
        ) as event
        where event.work_date >= p_month_start and event.work_date < v_month_end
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

revoke all on function public.build_timesheet_event_snapshot(uuid, date) from public, anon;
grant execute on function public.build_timesheet_event_snapshot(uuid, date) to authenticated, service_role;

create or replace function public.acknowledge_monthly_timesheet_with_evidence(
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

  if exists (
    select 1 from public.punch_corrections as correction
    where correction.company_id = v_company_id
      and correction.member_id = p_member_id
      and correction.status = 'pending'
      and correction.work_date >= p_month_start
      and correction.work_date < (p_month_start + interval '1 month')::date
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

revoke all on function public.acknowledge_monthly_timesheet_with_evidence(
  uuid, date, text, uuid, text, text, text, double precision, double precision, double precision
) from public, anon, authenticated;
grant execute on function public.acknowledge_monthly_timesheet_with_evidence(
  uuid, date, text, uuid, text, text, text, double precision, double precision, double precision
) to service_role;
