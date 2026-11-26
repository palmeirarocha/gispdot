create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  timezone text not null default 'America/Sao_Paulo',
  created_at timestamptz not null default now()
);

create table public.work_schedules (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  start_time time not null,
  end_time time not null check (end_time > start_time),
  break_duration_minutes smallint not null default 60
    check (break_duration_minutes between 0 and 300),
  working_days smallint[] not null default array[1, 2, 3, 4, 5]::smallint[]
    check (
      cardinality(working_days) between 1 and 7
      and working_days <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]
    ),
  created_at timestamptz not null default now(),
  unique (company_id, id)
);

create table public.company_members (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 2 and 120),
  email text not null,
  role text not null default 'employee' check (role in ('admin', 'employee')),
  status text not null default 'active' check (status in ('active', 'invited', 'suspended')),
  schedule_id uuid,
  created_at timestamptz not null default now(),
  unique (company_id, user_id),
  unique (company_id, id),
  foreign key (company_id, schedule_id)
    references public.work_schedules(company_id, id)
    on delete set null (schedule_id)
);

create index company_members_user_idx on public.company_members(user_id);
create index company_members_company_idx on public.company_members(company_id, status);

create table public.punch_events (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  member_id uuid not null,
  event_type text not null check (event_type in ('entry', 'break_start', 'break_end', 'exit')),
  source text not null default 'web' check (source in ('web', 'whatsapp', 'admin')),
  happened_at timestamptz not null default now(),
  actor_user_id uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (company_id, member_id)
    references public.company_members(company_id, id)
    on delete restrict
);

create index punch_events_member_time_idx on public.punch_events(company_id, member_id, happened_at desc);

create function public.is_company_member(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.company_members as m
    where m.company_id = p_company_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
  );
$$;

create function public.is_company_admin(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.company_members as m
    where m.company_id = p_company_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and m.role = 'admin'
  );
$$;

create function public.is_my_company_membership(p_company_id uuid, p_member_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.company_members as m
    where m.id = p_member_id
      and m.company_id = p_company_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
  );
$$;

create function public.create_company(p_name text, p_timezone text default 'America/Sao_Paulo')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid;
  v_email text;
  v_name text;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;

  if p_name is null or char_length(btrim(p_name)) not between 2 and 120 then
    raise exception 'invalid_company_name' using errcode = '22023';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_timezone_names
    where name = p_timezone
  ) then
    raise exception 'invalid_timezone' using errcode = '22023';
  end if;

  v_email := (select auth.jwt() ->> 'email');
  v_name := coalesce(
    nullif(btrim((select auth.jwt() -> 'user_metadata' ->> 'full_name')), ''),
    nullif(split_part(v_email, '@', 1), ''),
    'Administrador'
  );

  insert into public.companies (name, timezone)
  values (btrim(p_name), p_timezone)
  returning id into v_company_id;

  insert into public.company_members (company_id, user_id, full_name, email, role)
  values (v_company_id, (select auth.uid()), v_name, v_email, 'admin');

  return v_company_id;
end;
$$;

create function public.accept_pending_memberships()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;

  update public.company_members
  set status = 'active'
  where user_id = (select auth.uid())
    and status = 'invited';

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create function public.register_punch(p_company_id uuid, p_event_type text)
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

  if p_event_type not in ('entry', 'break_start', 'break_end', 'exit') then
    raise exception 'invalid_punch_type' using errcode = '22023';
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

  insert into public.punch_events (company_id, member_id, event_type, actor_user_id)
  values (p_company_id, v_member.id, p_event_type, (select auth.uid()))
  returning * into v_event;

  return v_event;
end;
$$;

create function public.prevent_punch_event_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'punch_events_are_immutable' using errcode = '42501';
end;
$$;

create trigger punch_events_immutable
before update or delete on public.punch_events
for each row execute function public.prevent_punch_event_mutation();

alter table public.companies enable row level security;
alter table public.work_schedules enable row level security;
alter table public.company_members enable row level security;
alter table public.punch_events enable row level security;

create policy "Members can read their companies"
on public.companies for select to authenticated
using ((select public.is_company_member(id)));

create policy "Members can read company schedules"
on public.work_schedules for select to authenticated
using ((select public.is_company_member(company_id)));

create policy "Admins can create company schedules"
on public.work_schedules for insert to authenticated
with check ((select public.is_company_admin(company_id)));

create policy "Admins can update company schedules"
on public.work_schedules for update to authenticated
using ((select public.is_company_admin(company_id)))
with check ((select public.is_company_admin(company_id)));

create policy "Admins can delete company schedules"
on public.work_schedules for delete to authenticated
using ((select public.is_company_admin(company_id)));

create policy "Members can read company members"
on public.company_members for select to authenticated
using (
  (select public.is_company_admin(company_id))
  or (select public.is_my_company_membership(company_id, id))
);

create policy "Admins can update company members"
on public.company_members for update to authenticated
using ((select public.is_company_admin(company_id)))
with check ((select public.is_company_admin(company_id)));

create policy "Members can read permitted punch events"
on public.punch_events for select to authenticated
using (
  (select public.is_company_admin(company_id))
  or (select public.is_my_company_membership(company_id, member_id))
);

revoke all on function public.is_company_member(uuid) from public, anon;
revoke all on function public.is_company_admin(uuid) from public, anon;
revoke all on function public.is_my_company_membership(uuid, uuid) from public, anon;
revoke all on function public.create_company(text, text) from public, anon;
revoke all on function public.accept_pending_memberships() from public, anon;
revoke all on function public.register_punch(uuid, text) from public, anon;
grant execute on function public.is_company_member(uuid) to authenticated;
grant execute on function public.is_company_admin(uuid) to authenticated;
grant execute on function public.is_my_company_membership(uuid, uuid) to authenticated;
grant execute on function public.create_company(text, text) to authenticated;
grant execute on function public.accept_pending_memberships() to authenticated;
grant execute on function public.register_punch(uuid, text) to authenticated;

grant select on public.companies, public.work_schedules, public.company_members, public.punch_events to authenticated;
grant insert, update, delete on public.work_schedules to authenticated;
grant update on public.company_members to authenticated;
