alter table public.companies
  add column status text not null default 'active'
    check (status in ('active', 'suspended')),
  add column suspended_at timestamptz,
  add column suspended_by uuid references auth.users(id) on delete set null,
  add column suspension_reason text;

create table public.platform_superadmins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);

alter table public.platform_superadmins enable row level security;
revoke all on public.platform_superadmins from public, anon, authenticated;

create table public.platform_integrations (
  integration_key text primary key check (integration_key = 'uazapi'),
  base_url text not null,
  token_ciphertext text not null,
  token_iv text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

alter table public.platform_integrations enable row level security;
revoke all on public.platform_integrations from public, anon, authenticated;
grant select, insert, update on public.platform_integrations to service_role;

create table public.company_status_audit (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  status text not null check (status in ('active', 'suspended')),
  reason text,
  changed_by uuid not null references auth.users(id),
  changed_at timestamptz not null default now()
);

alter table public.company_status_audit enable row level security;
revoke all on public.company_status_audit from public, anon, authenticated;

create function public.is_platform_superadmin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.platform_superadmins as superadmin
    where superadmin.user_id = (select auth.uid())
  );
$$;

create or replace function public.is_company_admin(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.company_members as m
    join public.companies as c on c.id = m.company_id
    where m.company_id = p_company_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and m.role = 'admin'
      and c.status = 'active'
  );
$$;

create function public.is_company_operational(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.companies as c
    where c.id = p_company_id
      and c.status = 'active'
      and (select public.is_company_member(c.id))
  );
$$;

create function public.platform_list_companies()
returns table (
  company_id uuid,
  company_name text,
  created_at timestamptz,
  status text,
  suspended_at timestamptz,
  suspension_reason text,
  member_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select public.is_platform_superadmin()) then
    raise exception 'platform_superadmin_required' using errcode = '42501';
  end if;

  return query
  select c.id, c.name, c.created_at, c.status, c.suspended_at,
    c.suspension_reason, count(m.id)
  from public.companies as c
  left join public.company_members as m on m.company_id = c.id
  group by c.id
  order by c.created_at desc;
end;
$$;

create function public.set_company_status(
  p_company_id uuid,
  p_status text,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current_status text;
  v_reason text;
begin
  if not (select public.is_platform_superadmin()) then
    raise exception 'platform_superadmin_required' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('active', 'suspended') then
    raise exception 'invalid_company_status' using errcode = '22023';
  end if;

  v_reason := nullif(btrim(p_reason), '');
  if p_status = 'suspended'
    and (v_reason is null or char_length(v_reason) < 5 or char_length(v_reason) > 500) then
    raise exception 'company_suspension_reason_required' using errcode = '22023';
  end if;

  select c.status into v_current_status
  from public.companies as c
  where c.id = p_company_id
  for update;
  if not found then
    raise exception 'company_not_found' using errcode = 'P0002';
  end if;
  if v_current_status = p_status then
    return;
  end if;

  update public.companies
  set status = p_status,
      suspended_at = case when p_status = 'suspended' then pg_catalog.now() else null end,
      suspended_by = case when p_status = 'suspended' then (select auth.uid()) else null end,
      suspension_reason = case when p_status = 'suspended' then v_reason else null end
  where id = p_company_id;

  insert into public.company_status_audit (company_id, status, reason, changed_by)
  values (p_company_id, p_status, v_reason, (select auth.uid()));
end;
$$;

create or replace function public.accept_pending_memberships()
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

drop policy "Members can read company schedules" on public.work_schedules;
create policy "Members can read company schedules"
on public.work_schedules for select to authenticated
using ((select public.is_company_operational(company_id)));

drop policy "Members can read permitted punch events" on public.punch_events;
create policy "Members can read permitted punch events"
on public.punch_events for select to authenticated
using (
  (select public.is_company_operational(company_id))
  and (
    (select public.is_company_admin(company_id))
    or (select public.is_my_company_membership(company_id, member_id))
  )
);

drop policy "Members can read permitted employee profiles" on public.employee_profiles;
create policy "Members can read permitted employee profiles"
on public.employee_profiles for select to authenticated
using (
  (select public.is_company_operational(company_id))
  and (
    (select public.is_company_admin(company_id))
    or (select public.is_my_company_membership(company_id, member_id))
  )
);

drop policy "Members can read permitted employee compensation" on public.employee_compensation;
create policy "Members can read permitted employee compensation"
on public.employee_compensation for select to authenticated
using (
  (select public.is_company_operational(company_id))
  and (
    (select public.is_company_admin(company_id))
    or (select public.is_my_company_membership(company_id, member_id))
  )
);

create or replace function public.can_access_badge_photo(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_folders text[];
begin
  if (select auth.uid()) is null then
    return false;
  end if;

  v_folders := storage.foldername(p_name);
  if cardinality(v_folders) <> 2
    or storage.filename(p_name) !~ '^badge-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;

  return exists (
    select 1
    from public.company_members as target
    join public.companies as company
      on company.id = target.company_id
      and company.status = 'active'
    where target.company_id::text = v_folders[1]
      and target.id::text = v_folders[2]
      and (
        (target.user_id = (select auth.uid()) and target.status = 'active')
        or exists (
          select 1
          from public.company_members as admin
          where admin.company_id = target.company_id
            and admin.user_id = (select auth.uid())
            and admin.role = 'admin'
            and admin.status = 'active'
        )
      )
  );
end;
$$;

create function public.reject_punch_for_suspended_company()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.companies as c
    where c.id = new.company_id
      and c.status = 'active'
  ) then
    raise exception 'company_suspended' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger punch_events_require_active_company
before insert on public.punch_events
for each row execute function public.reject_punch_for_suspended_company();

create function public.reject_hr_writes_for_suspended_company()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.companies as c
    where c.id = new.company_id
      and c.status = 'active'
  ) then
    raise exception 'company_suspended' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger employee_profiles_require_active_company
before insert or update on public.employee_profiles
for each row execute function public.reject_hr_writes_for_suspended_company();

create trigger employee_compensation_require_active_company
before insert or update on public.employee_compensation
for each row execute function public.reject_hr_writes_for_suspended_company();

create trigger badge_photo_changes_require_active_company
before update of badge_photo_path on public.company_members
for each row
when (old.badge_photo_path is distinct from new.badge_photo_path)
execute function public.reject_hr_writes_for_suspended_company();

revoke all on function public.is_platform_superadmin() from public, anon;
revoke all on function public.is_company_operational(uuid) from public, anon;
revoke all on function public.platform_list_companies() from public, anon;
revoke all on function public.set_company_status(uuid, text, text) from public, anon;
revoke all on function public.reject_punch_for_suspended_company() from public, anon, authenticated;
revoke all on function public.reject_hr_writes_for_suspended_company() from public, anon, authenticated;
grant execute on function public.is_platform_superadmin() to authenticated;
grant execute on function public.is_company_operational(uuid) to authenticated;
grant execute on function public.platform_list_companies() to authenticated;
grant execute on function public.set_company_status(uuid, text, text) to authenticated;
grant execute on function public.accept_pending_memberships() to authenticated;
grant execute on function public.is_company_admin(uuid) to authenticated;
