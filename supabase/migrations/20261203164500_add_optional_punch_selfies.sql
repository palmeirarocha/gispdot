alter table public.companies
  add column selfie_capture_enabled boolean not null default false;

create table public.company_selfie_capture_audit (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  enabled boolean not null,
  changed_by uuid not null references auth.users(id) on delete restrict,
  changed_at timestamptz not null default now()
);

alter table public.company_selfie_capture_audit enable row level security;
revoke all on public.company_selfie_capture_audit from public, anon, authenticated;

create function public.set_company_selfie_capture_enabled(p_company_id uuid, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if p_enabled is null then
    raise exception 'invalid_selfie_capture_setting' using errcode = '22023';
  end if;

  select company.id into v_company_id
  from public.companies as company
  where company.id = p_company_id
    and company.status = 'active'
    and (select public.is_company_admin(company.id));
  if not found then
    raise exception 'active_company_admin_required' using errcode = '42501';
  end if;

  update public.companies
  set selfie_capture_enabled = p_enabled
  where id = v_company_id;

  insert into public.company_selfie_capture_audit(company_id, enabled, changed_by)
  values (v_company_id, p_enabled, (select auth.uid()));
end;
$$;

create table public.punch_selfies (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  member_id uuid not null,
  punch_event_id uuid not null unique references public.punch_events(id) on delete restrict,
  object_name text not null unique,
  uploaded boolean not null default false,
  captured_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '90 days'),
  foreign key (company_id, member_id)
    references public.company_members(company_id, id) on delete restrict,
  check (expires_at = captured_at + interval '90 days')
);

create index punch_selfies_expiry_idx on public.punch_selfies(expires_at);

alter table public.punch_selfies enable row level security;
revoke all on public.punch_selfies from public, anon, authenticated;
grant select on public.punch_selfies to authenticated;

create function public.can_access_punch_selfie(p_name text)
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
  if cardinality(v_folders) <> 3
    or v_folders[1] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    or v_folders[2] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    or v_folders[3] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    or storage.filename(p_name) !~* '^selfie-[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.jpg$' then
    return false;
  end if;

  return exists (
    select 1
    from public.punch_selfies as selfie
    join public.companies as company on company.id = selfie.company_id
    where selfie.object_name = p_name
      and selfie.company_id::text = v_folders[1]
      and selfie.member_id::text = v_folders[2]
      and selfie.punch_event_id::text = v_folders[3]
      and selfie.expires_at > pg_catalog.now()
      and selfie.uploaded
      and company.status = 'active'
      and (
        (select public.is_my_company_membership(selfie.company_id, selfie.member_id))
        or (select public.is_company_admin(selfie.company_id))
      )
  );
end;
$$;

create function public.can_upload_punch_selfie(p_name text)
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
  if cardinality(v_folders) <> 3
    or v_folders[1] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    or v_folders[2] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    or v_folders[3] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    or storage.filename(p_name) !~* '^selfie-[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.jpg$' then
    return false;
  end if;

  return exists (
    select 1
    from public.company_members as member
    join public.companies as company on company.id = member.company_id
    join public.punch_selfies as selfie
      on selfie.company_id = member.company_id
      and selfie.member_id = member.id
      and selfie.punch_event_id::text = v_folders[3]
      and selfie.object_name = p_name
      and selfie.expires_at > pg_catalog.now()
      and not selfie.uploaded
    join public.punch_events as event
      on event.id::text = v_folders[3]
      and event.company_id = member.company_id
      and event.member_id = member.id
      and event.actor_user_id = (select auth.uid())
      and event.source = 'web'
    where member.company_id::text = v_folders[1]
      and member.id::text = v_folders[2]
      and member.user_id = (select auth.uid())
      and member.status = 'active'
      and company.status = 'active'
      and company.selfie_capture_enabled
  );
end;
$$;

create policy "Members can read permitted punch selfies"
on public.punch_selfies for select to authenticated
using (
  uploaded
  and expires_at > pg_catalog.now()
  and (select public.is_company_operational(company_id))
  and (
    (select public.is_company_admin(company_id))
    or (select public.is_my_company_membership(company_id, member_id))
  )
);

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('punch-selfies', 'punch-selfies', false, 3145728, array['image/jpeg'])
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "Members can upload own punch selfies"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'punch-selfies'
  and (select public.can_upload_punch_selfie(name))
);

create policy "Members can view permitted punch selfies"
on storage.objects for select to authenticated
using (
  bucket_id = 'punch-selfies'
  and (select public.can_access_punch_selfie(name))
);

create function public.attach_punch_selfie(p_punch_event_id uuid, p_object_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.punch_events%rowtype;
  v_selfie_id uuid;
  v_expected_prefix text;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  select event.* into v_event
  from public.punch_events as event
  join public.companies as company on company.id = event.company_id
  join public.company_members as member
    on member.company_id = event.company_id and member.id = event.member_id
  where event.id = p_punch_event_id
    and event.actor_user_id = (select auth.uid())
    and event.source = 'web'
    and member.user_id = (select auth.uid())
    and member.status = 'active'
    and company.status = 'active'
    and company.selfie_capture_enabled;
  if not found then
    raise exception 'punch_selfie_permission_denied' using errcode = '42501';
  end if;

  v_expected_prefix := v_event.company_id::text || '/' || v_event.member_id::text
    || '/' || v_event.id::text || '/';
  if p_object_name is null
    or p_object_name not like v_expected_prefix || 'selfie-%'
    or p_object_name !~* ('^' || v_expected_prefix
      || 'selfie-[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.jpg$') then
    raise exception 'invalid_punch_selfie_object' using errcode = '22023';
  end if;

  insert into public.punch_selfies(company_id, member_id, punch_event_id, object_name)
  values (v_event.company_id, v_event.member_id, v_event.id, p_object_name)
  returning id into v_selfie_id;
  return v_selfie_id;
end;
$$;

create function public.confirm_punch_selfie_upload(p_object_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;

  update public.punch_selfies as selfie
  set uploaded = true
  where selfie.object_name = p_object_name
    and not selfie.uploaded
    and exists (
      select 1
      from public.punch_events as event
      join public.companies as company on company.id = event.company_id
      join public.company_members as member
        on member.company_id = event.company_id and member.id = event.member_id
      where event.id = selfie.punch_event_id
        and event.actor_user_id = (select auth.uid())
        and event.source = 'web'
        and member.user_id = (select auth.uid())
        and member.status = 'active'
        and company.status = 'active'
        and company.selfie_capture_enabled
    )
    and exists (
      select 1 from storage.objects as object
      where object.bucket_id = 'punch-selfies'
        and object.name = selfie.object_name
    );

  if not found then
    raise exception 'punch_selfie_upload_confirmation_denied' using errcode = '42501';
  end if;
end;
$$;

create table public.punch_selfie_cleanup_control (
  id smallint primary key check (id = 1),
  last_started_at timestamptz
);
insert into public.punch_selfie_cleanup_control(id, last_started_at) values (1, null);
alter table public.punch_selfie_cleanup_control enable row level security;
revoke all on public.punch_selfie_cleanup_control from public, anon, authenticated;

create function public.claim_punch_selfie_cleanup()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_claimed boolean;
begin
  if coalesce((select auth.role()), '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  update public.punch_selfie_cleanup_control
  set last_started_at = pg_catalog.now()
  where id = 1
    and (last_started_at is null or last_started_at < pg_catalog.now() - interval '20 hours');
  v_claimed := found;
  return v_claimed;
end;
$$;

revoke all on function public.set_company_selfie_capture_enabled(uuid, boolean)
  from public, anon;
revoke all on function public.can_access_punch_selfie(text)
  from public, anon;
revoke all on function public.can_upload_punch_selfie(text)
  from public, anon;
revoke all on function public.attach_punch_selfie(uuid, text)
  from public, anon;
revoke all on function public.confirm_punch_selfie_upload(text)
  from public, anon;
revoke all on function public.claim_punch_selfie_cleanup()
  from public, anon, authenticated;
grant execute on function public.set_company_selfie_capture_enabled(uuid, boolean)
  to authenticated;
grant execute on function public.can_access_punch_selfie(text)
  to authenticated;
grant execute on function public.can_upload_punch_selfie(text)
  to authenticated;
grant execute on function public.attach_punch_selfie(uuid, text)
  to authenticated;
grant execute on function public.confirm_punch_selfie_upload(text)
  to authenticated;
grant execute on function public.claim_punch_selfie_cleanup()
  to service_role;

create extension if not exists supabase_vault with schema vault;
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select cron.schedule(
  'delete-expired-punch-selfies',
  '0 4 * * *',
  $cron$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
        || '/functions/v1/cleanup-punch-selfies',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key'),
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')
      ),
      body := '{}'::jsonb
    )
    where exists (
      select 1
      where (select count(*) from vault.decrypted_secrets
        where name in ('project_url', 'service_role_key')) = 2
    );
  $cron$
);
