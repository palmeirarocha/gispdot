create function public.update_company_member_name(p_member_id uuid, p_full_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_full_name text := nullif(pg_catalog.btrim(p_full_name), '');
begin
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if v_full_name is null or pg_catalog.char_length(v_full_name) not between 2 and 120 then
    raise exception 'invalid_member_name' using errcode = '22023';
  end if;

  update public.company_members as member
  set full_name = v_full_name
  from public.companies as company
  where member.id = p_member_id
    and company.id = member.company_id
    and company.status = 'active'
    and member.status in ('active', 'invited')
    and (select public.is_company_admin(member.company_id));

  if not found then
    raise exception 'member_name_update_denied' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.update_company_member_name(uuid, text) from public, anon;
grant execute on function public.update_company_member_name(uuid, text) to authenticated;
