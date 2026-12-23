create or replace function public.process_uazapi_extended_message(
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
  v_last_event public.punch_events%rowtype;
  v_last_label text;
  v_company_name text;
  v_timezone text;
  v_linked boolean := false;
begin
  if coalesce((select auth.role()), '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_message_id is null or pg_catalog.char_length(p_message_id) not between 1 and 256
    or p_sender_number is null or p_sender_number !~ '^[0-9]{10,15}$'
    or p_action is null or p_action not in ('overtime_start', 'overtime_end', 'help', 'menu', 'unknown') then
    raise exception 'invalid_whatsapp_message' using errcode = '22023';
  end if;

  insert into public.whatsapp_processed_messages (message_id, response_text)
  values (p_message_id, '')
  on conflict (message_id) do nothing;
  if not found then
    select message.response_text into v_previous_response
    from public.whatsapp_processed_messages as message
    where message.message_id = p_message_id;

    if p_action = 'menu' then
      select exists (
        select 1
        from public.whatsapp_member_links as link
        join public.company_members as member
          on member.id = link.member_id and member.company_id = link.company_id
        join public.companies as company
          on company.id = link.company_id and company.status = 'active'
        where link.phone_number = p_sender_number
          and link.revoked_at is null
          and member.status = 'active'
      ) into v_linked;
    end if;

    return pg_catalog.jsonb_build_object(
      'response_text', coalesce(v_previous_response, ''),
      'duplicate', true,
      'linked', v_linked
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
  elsif p_action in ('help', 'unknown') then
    v_response := E'Comandos de ponto:\nPONTO — abrir menu interativo de opções\nENTRADA — iniciar uma jornada\nINTERVALO — iniciar intervalo\nRETORNO — voltar do intervalo\nSAÍDA — encerrar o turno normal\nINICIAR HE — iniciar horas extras após a saída\nFIM HE — encerrar as horas extras\nAJUDA — listar estas opções por texto\n\nPara vincular seu número, gere um código no GISP Dot e envie: VINCULAR <código>';
  elsif p_action = 'menu' then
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
      v_response := 'Número ainda não vinculado ou acesso suspenso. Entre no GISP Dot em Ponto via WhatsApp, gere um código e envie: VINCULAR <código>';
    else
      v_linked := true;
      select company.name, company.timezone
      into v_company_name, v_timezone
      from public.companies as company
      where company.id = v_link.company_id;

      select event.* into v_last_event
      from public.punch_events as event
      where event.company_id = v_link.company_id
        and event.member_id = v_link.member_id
      order by event.happened_at desc, event.created_at desc, event.id desc
      limit 1;

      if found then
        v_last_label := case v_last_event.event_type
          when 'entry' then 'Entrada'
          when 'break_start' then 'Início do intervalo'
          when 'break_end' then 'Retorno do intervalo'
          when 'exit' then 'Saída'
          when 'overtime_start' then 'Início de HE'
          when 'overtime_end' then 'Fim de HE'
          else v_last_event.event_type
        end;
        v_response := coalesce(v_company_name, 'GISP Dot')
          || E'\nÚltima marcação: ' || v_last_label
          || ' às ' || pg_catalog.to_char(v_last_event.happened_at at time zone v_timezone, 'HH24:MI')
          || E'.\nToque no botão abaixo para escolher a opção desejada:';
      else
        v_response := coalesce(v_company_name, 'GISP Dot')
          || E'\nToque no botão abaixo para escolher a opção de ponto:';
      end if;
    end if;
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
            when 'invalid_punch_transition' then 'Essa marcação não corresponde à próxima etapa. Digite PONTO para abrir o menu ou AJUDA para ver as opções.'
            else 'Comando inválido. Digite PONTO para abrir o menu ou AJUDA para ver as opções.'
          end;
        when sqlstate '42501' then
          v_response := 'Sua empresa ou seu acesso está suspenso. Fale com a administração.';
      end;
    end if;
  end if;

  update public.whatsapp_processed_messages
  set response_text = v_response
  where message_id = p_message_id;
  return pg_catalog.jsonb_build_object(
    'response_text', v_response,
    'duplicate', false,
    'linked', v_linked,
    'last_event_type', v_last_event.event_type
  );
end;
$$;

revoke all on function public.process_uazapi_extended_message(text, text, text)
  from public, anon, authenticated;
grant execute on function public.process_uazapi_extended_message(text, text, text)
  to service_role;
