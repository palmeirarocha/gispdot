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
