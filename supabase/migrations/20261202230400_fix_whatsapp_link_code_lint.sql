create or replace function public.create_whatsapp_link_code(p_member_id uuid)
returns table (link_code text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid;
  v_code text;
  v_expires_at timestamptz := pg_catalog.now() + interval '10 minutes';
begin
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;

  select member.company_id into v_company_id
  from public.company_members as member
  join public.companies as company on company.id = member.company_id
  where member.id = p_member_id
    and member.user_id = (select auth.uid())
    and member.status = 'active'
    and company.status = 'active';

  if not found then
    raise exception 'active_membership_required' using errcode = '42501';
  end if;

  v_code := pg_catalog.upper(pg_catalog.substr(
    pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''),
    1,
    16
  ));

  delete from public.whatsapp_link_codes as link_code_row
  where link_code_row.used_at is not null
    or link_code_row.expires_at <= pg_catalog.now();

  update public.whatsapp_link_codes
  set used_at = pg_catalog.now()
  where member_id = p_member_id
    and used_at is null;

  insert into public.whatsapp_link_codes (company_id, member_id, code_hash, expires_at)
  values (
    v_company_id,
    p_member_id,
    pg_catalog.encode(extensions.digest(pg_catalog.convert_to(v_code, 'UTF8'), 'sha256'), 'hex'),
    v_expires_at
  );

  return query select v_code, v_expires_at;
end;
$$;

create or replace function public.process_uazapi_message(
  p_message_id text,
  p_sender_number text,
  p_action text,
  p_link_code text default null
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
  v_code public.whatsapp_link_codes%rowtype;
  v_link public.whatsapp_member_links%rowtype;
  v_member_is_active boolean;
  v_company_name text;
  v_event public.punch_events%rowtype;
  v_timezone text;
begin
  if p_message_id is null or pg_catalog.char_length(p_message_id) not between 1 and 256
    or p_sender_number is null or p_sender_number !~ '^[0-9]{10,15}$'
    or p_action is null or p_action not in (
      'link', 'entry', 'break_start', 'break_end', 'exit', 'help', 'unknown'
    ) then
    raise exception 'invalid_whatsapp_message' using errcode = '22023';
  end if;

  insert into public.whatsapp_processed_messages (message_id, response_text)
  values (p_message_id, '')
  on conflict (message_id) do nothing;

  if not found then
    select response_text into v_previous_response
    from public.whatsapp_processed_messages
    where message_id = p_message_id;
    return pg_catalog.jsonb_build_object(
      'response_text', coalesce(v_previous_response, ''),
      'duplicate', true
    );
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
  elsif p_action = 'help' or p_action = 'unknown' then
    v_response := E'Comandos de ponto:\nENTRADA — iniciar a jornada\nINTERVALO — iniciar o intervalo\nRETORNO — voltar do intervalo\nSAÍDA — encerrar a jornada\n\nPara vincular seu número, gere um código no GISP Dot e envie: VINCULAR <código>';
  elsif p_action = 'link' then
    if p_link_code is null or pg_catalog.char_length(p_link_code) <> 16 then
      v_response := 'Código inválido. Gere um novo código no GISP Dot e envie: VINCULAR <código>';
    else
      select * into v_code
      from public.whatsapp_link_codes
      where code_hash = pg_catalog.encode(
        extensions.digest(pg_catalog.convert_to(pg_catalog.upper(p_link_code), 'UTF8'), 'sha256'),
        'hex'
      )
        and used_at is null
        and expires_at > pg_catalog.now()
      for update;

      if not found then
        v_response := 'Código inválido ou expirado. Gere um novo código no GISP Dot.';
      else
        select exists (
          select 1
          from public.company_members as member
          join public.companies as company on company.id = member.company_id
          where member.id = v_code.member_id
            and member.company_id = v_code.company_id
            and member.status = 'active'
            and company.status = 'active'
        ) into v_member_is_active;

        if not v_member_is_active then
          update public.whatsapp_link_codes
          set used_at = pg_catalog.now()
          where id = v_code.id;
          v_response := 'Seu acesso à empresa não está ativo. Fale com a administração.';
        else
          select * into v_link
          from public.whatsapp_member_links
          where phone_number = p_sender_number
            and revoked_at is null;

          if found and (v_link.company_id <> v_code.company_id or v_link.member_id <> v_code.member_id) then
            v_response := 'Este número já está vinculado a outro acesso. Fale com a administração para corrigir o vínculo.';
          else
            begin
              update public.whatsapp_link_codes
              set used_at = pg_catalog.now()
              where id = v_code.id;

              if not found then
                v_response := 'Não foi possível concluir o vínculo. Gere um novo código no GISP Dot.';
              else
                update public.whatsapp_member_links
                set revoked_at = pg_catalog.now(),
                    phone_number = null
                where company_id = v_code.company_id
                  and member_id = v_code.member_id
                  and revoked_at is null;

                insert into public.whatsapp_member_links (company_id, member_id, phone_number)
                values (v_code.company_id, v_code.member_id, p_sender_number)
                on conflict (company_id, member_id) where revoked_at is null
                do update set phone_number = excluded.phone_number, linked_at = pg_catalog.now();

                select company.name into v_company_name
                from public.companies as company
                where company.id = v_code.company_id;
                v_response := 'Número vinculado com sucesso a ' || coalesce(v_company_name, 'sua empresa') || '. Digite AJUDA para ver os comandos de ponto.';
              end if;
            exception
              when unique_violation then
                v_response := 'Este número já está vinculado a outro acesso. Fale com a administração para corrigir o vínculo.';
            end;
          end if;
        end if;
      end if;
    end if;
  else
    select link.* into v_link
    from public.whatsapp_member_links as link
    where link.phone_number = p_sender_number
      and link.revoked_at is null;

    if not found then
      v_response := 'Número ainda não vinculado. Entre no GISP Dot, gere um código em Ponto via WhatsApp e envie: VINCULAR <código>';
    else
      select company.name, company.timezone
      into v_company_name, v_timezone
      from public.company_members as member
      join public.companies as company on company.id = member.company_id
      where member.id = v_link.member_id
        and member.company_id = v_link.company_id
        and member.status = 'active'
        and company.status = 'active';

      if not found then
        v_response := 'Número ainda não vinculado. Entre no GISP Dot, gere um código em Ponto via WhatsApp e envie: VINCULAR <código>';
      else
        begin
          v_event := public.register_whatsapp_punch_internal(
            v_link.company_id,
            v_link.member_id,
            p_action
          );
          v_response := case p_action
            when 'entry' then 'Entrada registrada às '
            when 'break_start' then 'Início do intervalo registrado às '
            when 'break_end' then 'Retorno do intervalo registrado às '
            else 'Saída registrada às '
          end || pg_catalog.to_char(v_event.happened_at at time zone v_timezone, 'HH24:MI') || '.';
        exception
          when sqlstate '22023' then
            v_response := case sqlerrm
              when 'first_punch_must_be_entry' then 'A primeira marcação do dia deve ser ENTRADA.'
              when 'invalid_punch_transition' then 'Esse comando não corresponde à próxima etapa da jornada. Digite AJUDA para consultar as opções.'
              when 'workday_already_closed' then 'A jornada de hoje já foi encerrada.'
              else 'Comando inválido. Digite AJUDA para consultar as opções.'
            end;
          when sqlstate '42501' then
            v_response := 'Sua empresa ou seu acesso está suspenso. Fale com a administração.';
        end;
      end if;
    end if;
  end if;

  update public.whatsapp_processed_messages
  set response_text = v_response
  where message_id = p_message_id;

  return pg_catalog.jsonb_build_object('response_text', v_response, 'duplicate', false);
end;
$$;
