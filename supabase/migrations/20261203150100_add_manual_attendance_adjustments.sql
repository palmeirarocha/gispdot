create table public.attendance_adjustments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  member_id uuid not null,
  work_date date not null,
  adjustment_type text not null check (
    adjustment_type in (
      'absence_justified',
      'absence_unjustified',
      'absence_agreed',
      'paid_leave',
      'overtime',
      'bank_credit',
      'bank_debit',
      'system_failure',
      'other'
    )
  ),
  minutes integer not null check (minutes between 1 and 1440),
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

create index attendance_adjustments_member_date_idx
  on public.attendance_adjustments(company_id, member_id, work_date desc, created_at desc);

alter table public.attendance_adjustments enable row level security;
revoke all on public.attendance_adjustments from public, anon, authenticated;
grant select on public.attendance_adjustments to authenticated;

create policy "Members can read permitted attendance adjustments"
on public.attendance_adjustments for select to authenticated
using (
  (select public.is_company_operational(company_id))
  and (
    (select public.is_company_admin(company_id))
    or (select public.is_my_company_membership(company_id, member_id))
  )
);

create function public.propose_attendance_adjustment(
  p_member_id uuid,
  p_work_date date,
  p_adjustment_type text,
  p_minutes integer,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid;
  v_reason text := nullif(pg_catalog.btrim(p_reason), '');
  v_adjustment_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if p_work_date is null
    or p_adjustment_type is null
    or p_adjustment_type not in (
      'absence_justified', 'absence_unjustified', 'absence_agreed', 'paid_leave',
      'overtime', 'bank_credit', 'bank_debit', 'system_failure', 'other'
    )
    or p_minutes is null or p_minutes not between 1 and 1440
    or v_reason is null or pg_catalog.char_length(v_reason) not between 5 and 500 then
    raise exception 'invalid_attendance_adjustment' using errcode = '22023';
  end if;

  select member.company_id into v_company_id
  from public.company_members as member
  join public.companies as company
    on company.id = member.company_id
    and company.status = 'active'
  where member.id = p_member_id
    and member.status = 'active'
    and (select public.is_company_admin(member.company_id));
  if not found then
    raise exception 'attendance_adjustment_admin_required' using errcode = '42501';
  end if;

  insert into public.attendance_adjustments (
    company_id, member_id, work_date, adjustment_type, minutes, reason, proposed_by
  )
  values (
    v_company_id, p_member_id, p_work_date, p_adjustment_type, p_minutes, v_reason, (select auth.uid())
  )
  returning id into v_adjustment_id;

  return v_adjustment_id;
end;
$$;

create function public.review_attendance_adjustment(
  p_adjustment_id uuid,
  p_decision text,
  p_response text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_response text := nullif(pg_catalog.btrim(p_response), '');
begin
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if p_decision is null or p_decision not in ('accepted', 'rejected')
    or (v_response is not null and pg_catalog.char_length(v_response) > 500) then
    raise exception 'invalid_attendance_adjustment_decision' using errcode = '22023';
  end if;

  update public.attendance_adjustments as adjustment
  set status = p_decision,
      decided_by = (select auth.uid()),
      decided_at = pg_catalog.now(),
      employee_response = v_response
  from public.company_members as member
  join public.companies as company
    on company.id = member.company_id
    and company.status = 'active'
  where adjustment.id = p_adjustment_id
    and adjustment.company_id = member.company_id
    and adjustment.member_id = member.id
    and member.user_id = (select auth.uid())
    and member.status = 'active'
    and adjustment.proposed_by <> (select auth.uid())
    and adjustment.status = 'pending';

  if not found then
    raise exception 'pending_attendance_adjustment_not_found' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.propose_attendance_adjustment(uuid, date, text, integer, text)
  from public, anon;
revoke all on function public.review_attendance_adjustment(uuid, text, text)
  from public, anon;
grant execute on function public.propose_attendance_adjustment(uuid, date, text, integer, text)
  to authenticated;
grant execute on function public.review_attendance_adjustment(uuid, text, text)
  to authenticated;

alter table public.punch_corrections
  alter column punch_event_id drop not null,
  alter column original_event_type drop not null,
  alter column original_happened_at drop not null;

create function public.propose_missing_punch(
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
    or p_local_happened_at::date <> p_work_date
    or p_event_type is null
    or p_event_type not in ('entry', 'break_start', 'break_end', 'exit')
    or v_reason is null or pg_catalog.char_length(v_reason) not between 5 and 500 then
    raise exception 'invalid_missing_punch_proposal' using errcode = '22023';
  end if;

  select member.company_id, company.timezone
    into v_company_id, v_timezone
  from public.company_members as member
  join public.companies as company
    on company.id = member.company_id
    and company.status = 'active'
  where member.id = p_member_id
    and member.status = 'active'
    and (select public.is_company_admin(member.company_id));
  if not found then
    raise exception 'attendance_adjustment_admin_required' using errcode = '42501';
  end if;

  insert into public.punch_corrections (
    company_id, member_id, punch_event_id,
    original_event_type, original_happened_at,
    proposed_event_type, proposed_happened_at, reason, proposed_by
  )
  values (
    v_company_id, p_member_id, null,
    null, null,
    p_event_type, p_local_happened_at at time zone v_timezone, v_reason, (select auth.uid())
  )
  returning id into v_correction_id;

  return v_correction_id;
end;
$$;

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
            'original_event_type', event.original_event_type,
            'original_happened_at', event.original_happened_at,
            'correction_id', event.correction_id,
            'correction_reason', event.correction_reason
          ) order by event.happened_at, event.id
        )
        from public.get_effective_punch_events(v_company_id, p_member_id, v_start, v_end) as event
      ),
      '[]'::jsonb
    ),
    'adjustments', coalesce(
      (
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'adjustment_id', adjustment.id,
            'work_date', adjustment.work_date,
            'adjustment_type', adjustment.adjustment_type,
            'minutes', adjustment.minutes,
            'reason', adjustment.reason,
            'status', adjustment.status,
            'decided_at', adjustment.decided_at
          ) order by adjustment.work_date, adjustment.created_at, adjustment.id
        )
        from public.attendance_adjustments as adjustment
        where adjustment.company_id = v_company_id
          and adjustment.member_id = p_member_id
          and adjustment.work_date >= p_month_start
          and adjustment.work_date < v_month_end
          and adjustment.status = 'accepted'
      ),
      '[]'::jsonb
    )
  )
  into v_snapshot;
  return v_snapshot;
end;
$$;

create function public.prevent_timesheet_signing_with_pending_adjustments()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.attendance_adjustments as adjustment
    where adjustment.company_id = new.company_id
      and adjustment.member_id = new.member_id
      and adjustment.work_date >= new.month_start
      and adjustment.work_date < (new.month_start + interval '1 month')::date
      and adjustment.status = 'pending'
  ) then
    raise exception 'timesheet_has_pending_adjustments' using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger timesheet_signatures_pending_adjustments
before insert on public.timesheet_signatures
for each row execute function public.prevent_timesheet_signing_with_pending_adjustments();

revoke all on function public.propose_missing_punch(uuid, date, text, timestamp without time zone, text)
  from public, anon;
revoke all on function public.prevent_timesheet_signing_with_pending_adjustments()
  from public, anon, authenticated;
grant execute on function public.propose_missing_punch(uuid, date, text, timestamp without time zone, text)
  to authenticated;
