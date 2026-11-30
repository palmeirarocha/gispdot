alter table public.company_members
  add column badge_photo_path text;

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'employee-badge-photos',
  'employee-badge-photos',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create function public.can_access_badge_photo(p_name text)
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

create function public.set_badge_photo_path(p_member_id uuid, p_object_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member public.company_members%rowtype;
  v_path text;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;

  if p_object_name is not null
    and p_object_name !~ '^badge-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'invalid_badge_photo_name' using errcode = '22023';
  end if;

  select *
  into v_member
  from public.company_members
  where id = p_member_id
    and (
      (user_id = (select auth.uid()) and status = 'active')
      or public.is_company_admin(company_id)
    )
  for update;

  if not found then
    raise exception 'badge_photo_permission_denied' using errcode = '42501';
  end if;

  if p_object_name is not null then
    v_path := v_member.company_id::text || '/' || v_member.id::text || '/' || p_object_name;
  end if;

  update public.company_members
  set badge_photo_path = v_path
  where id = v_member.id;

  return v_path;
end;
$$;

revoke all on function public.can_access_badge_photo(text) from public, anon;
revoke all on function public.set_badge_photo_path(uuid, text) from public, anon;
grant execute on function public.can_access_badge_photo(text) to authenticated;
grant execute on function public.set_badge_photo_path(uuid, text) to authenticated;

create policy "Company members can view permitted badge photos"
on storage.objects for select to authenticated
using (
  bucket_id = 'employee-badge-photos'
  and (select public.can_access_badge_photo(name))
);

create policy "Members can upload permitted badge photos"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'employee-badge-photos'
  and (select public.can_access_badge_photo(name))
);

create policy "Members can update permitted badge photos"
on storage.objects for update to authenticated
using (
  bucket_id = 'employee-badge-photos'
  and (select public.can_access_badge_photo(name))
)
with check (
  bucket_id = 'employee-badge-photos'
  and (select public.can_access_badge_photo(name))
);

create policy "Members can remove permitted badge photos"
on storage.objects for delete to authenticated
using (
  bucket_id = 'employee-badge-photos'
  and (select public.can_access_badge_photo(name))
);
