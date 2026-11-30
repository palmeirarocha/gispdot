create table public.employee_profiles (
  company_id uuid not null,
  member_id uuid not null,
  social_name text,
  birth_date date,
  nationality text,
  marital_status text,
  mother_name text,
  father_name text,
  education_level text,
  dependents_count smallint check (dependents_count is null or dependents_count >= 0),
  personal_email text,
  phone text,
  emergency_contact_name text,
  emergency_contact_relationship text,
  emergency_contact_phone text,
  postal_code text,
  address_street text,
  address_number text,
  address_complement text,
  address_neighborhood text,
  address_city text,
  address_state text,
  cpf text,
  rg_number text,
  rg_issuer text,
  rg_state text,
  rg_issue_date date,
  voter_registration text,
  voter_zone text,
  voter_section text,
  military_certificate text,
  cnh_number text,
  cnh_category text,
  cnh_expiry date,
  passport_number text,
  passport_expiry date,
  ctps_number text,
  ctps_series text,
  ctps_state text,
  ctps_digital boolean not null default false,
  pis_number text,
  employment_type text check (
    employment_type is null
    or employment_type in ('clt', 'temporary', 'apprentice', 'intern', 'pj', 'other')
  ),
  job_title text,
  department text,
  hire_date date,
  contract_end_date date,
  work_location text,
  union_name text,
  updated_at timestamptz not null default now(),
  primary key (company_id, member_id),
  foreign key (company_id, member_id)
    references public.company_members(company_id, id)
    on delete cascade
);

create table public.employee_compensation (
  company_id uuid not null,
  member_id uuid not null,
  salary_amount numeric(12, 2) check (salary_amount is null or salary_amount >= 0),
  salary_basis text check (
    salary_basis is null
    or salary_basis in ('monthly', 'hourly', 'daily')
  ),
  pay_frequency text check (
    pay_frequency is null
    or pay_frequency in ('monthly', 'biweekly', 'weekly')
  ),
  pay_method text check (
    pay_method is null
    or pay_method in ('bank_transfer', 'cash', 'other')
  ),
  bank_code text,
  bank_name text,
  bank_branch text,
  bank_account text,
  bank_account_digit text,
  bank_account_type text check (
    bank_account_type is null
    or bank_account_type in ('checking', 'savings', 'payment')
  ),
  pix_key_type text check (
    pix_key_type is null
    or pix_key_type in ('cpf', 'cnpj', 'email', 'phone', 'random')
  ),
  pix_key text,
  account_holder_name text,
  account_holder_cpf text,
  updated_at timestamptz not null default now(),
  primary key (company_id, member_id),
  foreign key (company_id, member_id)
    references public.company_members(company_id, id)
    on delete cascade
);

alter table public.employee_profiles enable row level security;
alter table public.employee_compensation enable row level security;

create policy "Members can read permitted employee profiles"
on public.employee_profiles for select to authenticated
using (
  (select public.is_company_admin(company_id))
  or (select public.is_my_company_membership(company_id, member_id))
);

create policy "Members can read permitted employee compensation"
on public.employee_compensation for select to authenticated
using (
  (select public.is_company_admin(company_id))
  or (select public.is_my_company_membership(company_id, member_id))
);

grant select on public.employee_profiles, public.employee_compensation to authenticated;

create function public.save_employee_profile(p_member_id uuid, p_data jsonb)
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
  if p_data is null or pg_catalog.jsonb_typeof(p_data) <> 'object' then
    raise exception 'invalid_employee_profile_data' using errcode = '22023';
  end if;
  if pg_catalog.pg_column_size(p_data) > 16384
    or exists (
      select 1
      from pg_catalog.jsonb_each_text(p_data) as item
      where pg_catalog.char_length(item.value) > 500
    ) then
    raise exception 'invalid_employee_profile_data' using errcode = '22023';
  end if;

  select m.company_id into v_company_id
  from public.company_members as m
  where m.id = p_member_id
    and (
      (select public.is_company_admin(m.company_id))
      or (
        m.status = 'active'
        and (select public.is_my_company_membership(m.company_id, m.id))
      )
    );

  if not found then
    raise exception 'employee_profile_permission_denied' using errcode = '42501';
  end if;

  insert into public.employee_profiles (
    company_id, member_id, social_name, birth_date, nationality, marital_status,
    mother_name, father_name, education_level, dependents_count,
    personal_email, phone, emergency_contact_name, emergency_contact_relationship,
    emergency_contact_phone, postal_code, address_street, address_number,
    address_complement, address_neighborhood, address_city, address_state,
    cpf, rg_number, rg_issuer, rg_state, rg_issue_date, voter_registration, voter_zone,
    voter_section, military_certificate, cnh_number, cnh_category, cnh_expiry,
    passport_number, passport_expiry,
    ctps_number, ctps_series, ctps_state, ctps_digital, pis_number,
    employment_type, job_title, department, hire_date, contract_end_date,
    work_location, union_name, updated_at
  )
  values (
    v_company_id, p_member_id, nullif(btrim(p_data ->> 'social_name'), ''),
    nullif(p_data ->> 'birth_date', '')::date,
    nullif(btrim(p_data ->> 'nationality'), ''),
    nullif(p_data ->> 'marital_status', ''),
    nullif(btrim(p_data ->> 'mother_name'), ''),
    nullif(btrim(p_data ->> 'father_name'), ''),
    nullif(p_data ->> 'education_level', ''),
    nullif(p_data ->> 'dependents_count', '')::smallint,
    nullif(btrim(p_data ->> 'personal_email'), ''),
    nullif(btrim(p_data ->> 'phone'), ''),
    nullif(btrim(p_data ->> 'emergency_contact_name'), ''),
    nullif(btrim(p_data ->> 'emergency_contact_relationship'), ''),
    nullif(btrim(p_data ->> 'emergency_contact_phone'), ''),
    nullif(btrim(p_data ->> 'postal_code'), ''),
    nullif(btrim(p_data ->> 'address_street'), ''),
    nullif(btrim(p_data ->> 'address_number'), ''),
    nullif(btrim(p_data ->> 'address_complement'), ''),
    nullif(btrim(p_data ->> 'address_neighborhood'), ''),
    nullif(btrim(p_data ->> 'address_city'), ''),
    nullif(upper(btrim(p_data ->> 'address_state')), ''),
    nullif(btrim(p_data ->> 'cpf'), ''),
    nullif(btrim(p_data ->> 'rg_number'), ''),
    nullif(btrim(p_data ->> 'rg_issuer'), ''),
    nullif(upper(btrim(p_data ->> 'rg_state')), ''),
    nullif(p_data ->> 'rg_issue_date', '')::date,
    nullif(btrim(p_data ->> 'voter_registration'), ''),
    nullif(btrim(p_data ->> 'voter_zone'), ''),
    nullif(btrim(p_data ->> 'voter_section'), ''),
    nullif(btrim(p_data ->> 'military_certificate'), ''),
    nullif(btrim(p_data ->> 'cnh_number'), ''),
    nullif(upper(btrim(p_data ->> 'cnh_category')), ''),
    nullif(p_data ->> 'cnh_expiry', '')::date,
    nullif(btrim(p_data ->> 'passport_number'), ''),
    nullif(p_data ->> 'passport_expiry', '')::date,
    nullif(btrim(p_data ->> 'ctps_number'), ''),
    nullif(btrim(p_data ->> 'ctps_series'), ''),
    nullif(upper(btrim(p_data ->> 'ctps_state')), ''),
    coalesce(nullif(p_data ->> 'ctps_digital', '')::boolean, false),
    nullif(btrim(p_data ->> 'pis_number'), ''),
    nullif(p_data ->> 'employment_type', ''),
    nullif(btrim(p_data ->> 'job_title'), ''),
    nullif(btrim(p_data ->> 'department'), ''),
    nullif(p_data ->> 'hire_date', '')::date,
    nullif(p_data ->> 'contract_end_date', '')::date,
    nullif(btrim(p_data ->> 'work_location'), ''),
    nullif(btrim(p_data ->> 'union_name'), ''),
    pg_catalog.now()
  )
  on conflict (company_id, member_id) do update set
    social_name = excluded.social_name,
    birth_date = excluded.birth_date,
    nationality = excluded.nationality,
    marital_status = excluded.marital_status,
    mother_name = excluded.mother_name,
    father_name = excluded.father_name,
    education_level = excluded.education_level,
    dependents_count = excluded.dependents_count,
    personal_email = excluded.personal_email,
    phone = excluded.phone,
    emergency_contact_name = excluded.emergency_contact_name,
    emergency_contact_relationship = excluded.emergency_contact_relationship,
    emergency_contact_phone = excluded.emergency_contact_phone,
    postal_code = excluded.postal_code,
    address_street = excluded.address_street,
    address_number = excluded.address_number,
    address_complement = excluded.address_complement,
    address_neighborhood = excluded.address_neighborhood,
    address_city = excluded.address_city,
    address_state = excluded.address_state,
    cpf = excluded.cpf,
    rg_number = excluded.rg_number,
    rg_issuer = excluded.rg_issuer,
    rg_state = excluded.rg_state,
    rg_issue_date = excluded.rg_issue_date,
    voter_registration = excluded.voter_registration,
    voter_zone = excluded.voter_zone,
    voter_section = excluded.voter_section,
    military_certificate = excluded.military_certificate,
    cnh_number = excluded.cnh_number,
    cnh_category = excluded.cnh_category,
    cnh_expiry = excluded.cnh_expiry,
    passport_number = excluded.passport_number,
    passport_expiry = excluded.passport_expiry,
    ctps_number = excluded.ctps_number,
    ctps_series = excluded.ctps_series,
    ctps_state = excluded.ctps_state,
    ctps_digital = excluded.ctps_digital,
    pis_number = excluded.pis_number,
    employment_type = excluded.employment_type,
    job_title = excluded.job_title,
    department = excluded.department,
    hire_date = excluded.hire_date,
    contract_end_date = excluded.contract_end_date,
    work_location = excluded.work_location,
    union_name = excluded.union_name,
    updated_at = excluded.updated_at;
end;
$$;

create function public.save_employee_compensation(p_member_id uuid, p_data jsonb)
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
  if p_data is null or pg_catalog.jsonb_typeof(p_data) <> 'object' then
    raise exception 'invalid_employee_compensation_data' using errcode = '22023';
  end if;
  if pg_catalog.pg_column_size(p_data) > 16384
    or exists (
      select 1
      from pg_catalog.jsonb_each_text(p_data) as item
      where pg_catalog.char_length(item.value) > 500
    ) then
    raise exception 'invalid_employee_compensation_data' using errcode = '22023';
  end if;

  select m.company_id into v_company_id
  from public.company_members as m
  where m.id = p_member_id
    and (select public.is_company_admin(m.company_id));

  if not found then
    raise exception 'employee_compensation_admin_required' using errcode = '42501';
  end if;

  insert into public.employee_compensation (
    company_id, member_id, salary_amount, salary_basis, pay_frequency,
    pay_method, bank_code, bank_name, bank_branch, bank_account,
    bank_account_digit, bank_account_type, pix_key_type, pix_key,
    account_holder_name, account_holder_cpf, updated_at
  )
  values (
    v_company_id, p_member_id, nullif(p_data ->> 'salary_amount', '')::numeric,
    nullif(p_data ->> 'salary_basis', ''),
    nullif(p_data ->> 'pay_frequency', ''),
    nullif(p_data ->> 'pay_method', ''),
    nullif(btrim(p_data ->> 'bank_code'), ''),
    nullif(btrim(p_data ->> 'bank_name'), ''),
    nullif(btrim(p_data ->> 'bank_branch'), ''),
    nullif(btrim(p_data ->> 'bank_account'), ''),
    nullif(btrim(p_data ->> 'bank_account_digit'), ''),
    nullif(p_data ->> 'bank_account_type', ''),
    nullif(p_data ->> 'pix_key_type', ''),
    nullif(btrim(p_data ->> 'pix_key'), ''),
    nullif(btrim(p_data ->> 'account_holder_name'), ''),
    nullif(btrim(p_data ->> 'account_holder_cpf'), ''),
    pg_catalog.now()
  )
  on conflict (company_id, member_id) do update set
    salary_amount = excluded.salary_amount,
    salary_basis = excluded.salary_basis,
    pay_frequency = excluded.pay_frequency,
    pay_method = excluded.pay_method,
    bank_code = excluded.bank_code,
    bank_name = excluded.bank_name,
    bank_branch = excluded.bank_branch,
    bank_account = excluded.bank_account,
    bank_account_digit = excluded.bank_account_digit,
    bank_account_type = excluded.bank_account_type,
    pix_key_type = excluded.pix_key_type,
    pix_key = excluded.pix_key,
    account_holder_name = excluded.account_holder_name,
    account_holder_cpf = excluded.account_holder_cpf,
    updated_at = excluded.updated_at;
end;
$$;

revoke all on function public.save_employee_profile(uuid, jsonb) from public, anon;
revoke all on function public.save_employee_compensation(uuid, jsonb) from public, anon;
grant execute on function public.save_employee_profile(uuid, jsonb) to authenticated;
grant execute on function public.save_employee_compensation(uuid, jsonb) to authenticated;
