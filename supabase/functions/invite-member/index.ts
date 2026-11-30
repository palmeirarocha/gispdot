import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function jsonResponse(body: unknown, status = 200, origin = "null") {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Vary": "Origin",
      "Content-Type": "application/json",
    },
  });
}

Deno.serve(async (request) => {
  const appBaseUrl = Deno.env.get("GISP_DOT_APP_URL");
  const allowedOrigins = new Set<string>();
  let validAppBaseUrl = false;
  if (appBaseUrl) {
    try {
      const appUrl = new URL(appBaseUrl);
      if (
        appUrl.protocol === "https:"
        || (appUrl.protocol === "http:" && ["localhost", "127.0.0.1"].includes(appUrl.hostname))
      ) {
        allowedOrigins.add(appUrl.origin);
        validAppBaseUrl = true;
      }
    } catch {
      console.error("GISP_DOT_APP_URL is not a valid URL");
    }
  }
  for (const value of (Deno.env.get("GISP_DOT_ALLOWED_ORIGINS") ?? "").split(",")) {
    try {
      const url = new URL(value.trim());
      if (
        url.protocol === "https:"
        || (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))
      ) {
        allowedOrigins.add(url.origin);
      }
    } catch {
      if (value.trim()) console.error("Ignoring an invalid origin in GISP_DOT_ALLOWED_ORIGINS");
    }
  }
  const primaryOrigin = [...allowedOrigins][0] ?? "";
  const requestOrigin = request.headers.get("Origin");
  const corsOrigin = requestOrigin && allowedOrigins.has(requestOrigin)
    ? requestOrigin
    : primaryOrigin || "null";

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": corsOrigin,
        "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Vary": "Origin",
      },
    });
  }

  if (request.method !== "POST") {
    return jsonResponse({ error: "method_not_allowed", message: "Método não permitido." }, 405, corsOrigin);
  }

  if (!validAppBaseUrl || !primaryOrigin) {
    console.error("GISP_DOT_APP_URL is missing or invalid");
    return jsonResponse({
      error: "server_not_configured",
      message: "A URL do GISP Dot não está configurada na função. Defina o secret GISP_DOT_APP_URL no Supabase.",
    }, 500, corsOrigin);
  }

  if (requestOrigin && !allowedOrigins.has(requestOrigin)) {
    return jsonResponse({ error: "origin_not_allowed", message: "Origem não autorizada." }, 403, corsOrigin);
  }

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return jsonResponse({ error: "authentication_required", message: "Entre na sua conta antes de convidar alguém." }, 401, corsOrigin);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    console.error("invite-member is missing required server configuration");
    return jsonResponse({
      error: "server_not_configured",
      message: "A função de convites está sem configuração de servidor. Verifique os secrets do projeto Supabase.",
    }, 500, corsOrigin);
  }

  const token = authorization.slice("Bearer ".length);
  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await callerClient.auth.getUser(token);
  if (userError || !userData.user) {
    return jsonResponse({ error: "invalid_session", message: "Sua sessão expirou. Entre novamente e tente de novo." }, 401, corsOrigin);
  }

  let input: {
    company_id?: unknown;
    email?: unknown;
    full_name?: unknown;
    schedule_id?: unknown;
  };
  try {
    input = await request.json();
  } catch {
    return jsonResponse({ error: "invalid_json", message: "Os dados do convite estão inválidos." }, 400, corsOrigin);
  }

  const companyId = typeof input.company_id === "string" ? input.company_id : "";
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  const fullName = typeof input.full_name === "string" ? input.full_name.trim() : "";
  const scheduleId = typeof input.schedule_id === "string" && input.schedule_id ? input.schedule_id : null;
  if (
    !companyId
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    || fullName.length < 2
    || fullName.length > 120
  ) {
    return jsonResponse({
      error: "invalid_invitation_details",
      message: "Informe um nome com pelo menos 2 caracteres e um endereço de e-mail válido.",
    }, 400, corsOrigin);
  }

  const { data: company, error: companyError } = await callerClient
    .from("companies")
    .select("status")
    .eq("id", companyId)
    .maybeSingle();
  if (companyError) {
    console.error("Could not verify company status for invitation", companyError.code);
    return jsonResponse({ error: "company_status_check_failed", message: "Não foi possível verificar o status da empresa." }, 500, corsOrigin);
  }
  if (!company || company.status !== "active") {
    return jsonResponse({ error: "company_suspended", message: "Esta empresa está suspensa e não pode enviar convites." }, 403, corsOrigin);
  }

  const { data: adminMembership, error: membershipError } = await callerClient
    .from("company_members")
    .select("id")
    .eq("company_id", companyId)
    .eq("user_id", userData.user.id)
    .eq("role", "admin")
    .eq("status", "active")
    .maybeSingle();

  if (membershipError) {
    console.error("Could not verify invitation permissions", membershipError);
    return jsonResponse({ error: "permission_check_failed", message: "Não foi possível verificar sua permissão. Tente novamente." }, 500, corsOrigin);
  }
  if (!adminMembership) {
    return jsonResponse({ error: "admin_membership_required", message: "Somente um administrador ativo desta empresa pode convidar colaboradores." }, 403, corsOrigin);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: schedule, error: scheduleError } = scheduleId
    ? await adminClient
      .from("work_schedules")
      .select("id")
      .eq("id", scheduleId)
      .eq("company_id", companyId)
      .maybeSingle()
    : { data: null, error: null };
  if (scheduleError) {
    console.error("Could not validate invitation schedule", scheduleError);
    return jsonResponse({ error: "schedule_check_failed", message: "Não foi possível validar a jornada selecionada." }, 500, corsOrigin);
  }
  if (scheduleId && !schedule) {
    return jsonResponse({ error: "schedule_not_found", message: "A jornada selecionada não existe nesta empresa. Atualize a página e tente novamente." }, 400, corsOrigin);
  }

  const { data: existingMembership, error: existingMembershipError } = await adminClient
    .from("company_members")
    .select("id,status")
    .eq("company_id", companyId)
    .ilike("email", email)
    .maybeSingle();
  if (existingMembershipError) {
    console.error("Could not check for an existing company membership", existingMembershipError);
    return jsonResponse({ error: "membership_check_failed", message: "Não foi possível verificar se este e-mail já pertence à empresa." }, 500, corsOrigin);
  }
  if (existingMembership) {
    return jsonResponse({
      error: "already_a_member",
      message: existingMembership.status === "invited"
        ? "Já existe um convite pendente para este e-mail. A pessoa deve procurar a mensagem anterior ou redefinir a senha."
        : "Este e-mail já está cadastrado nesta empresa.",
    }, 409, corsOrigin);
  }

  let userId: string;
  let status: "active" | "invited";
  let wasCreated = false;
  const { data: invitation, error: inviteError } = await adminClient.auth.admin.inviteUserByEmail(
    email,
    { data: { full_name: fullName, gisp_password_setup: true }, redirectTo: appBaseUrl },
  );
  if (!inviteError && invitation.user) {
    userId = invitation.user.id;
    status = "invited";
    wasCreated = true;
  } else if (inviteError && (
    inviteError.code === "email_exists"
    || inviteError.code === "user_already_exists"
    || /already\s+(been\s+)?registered|email.*already.*(exists|used)/i.test(inviteError.message)
  )) {
    const perPage = 1000;
    let existingUser: { id: string; email?: string; email_confirmed_at?: string | null } | undefined;
    for (let page = 1; page <= 100; page += 1) {
      const { data, error: listError } = await adminClient.auth.admin.listUsers({ page, perPage });
      if (listError) {
        console.error("Could not find an existing auth user", listError);
        return jsonResponse({ error: "account_lookup_failed", message: "Não foi possível verificar a conta existente. Tente novamente." }, 500, corsOrigin);
      }
      existingUser = data.users.find((user) => user.email?.toLowerCase() === email);
      if (existingUser || data.users.length < perPage) break;
    }
    if (!existingUser) {
      console.error("Supabase reported a duplicate email but the account was not found", inviteError);
      return jsonResponse({ error: "account_lookup_failed", message: "A conta já existe no Supabase, mas não foi possível localizá-la. Confira o e-mail e tente novamente." }, 409, corsOrigin);
    }
    userId = existingUser.id;
    status = existingUser.email_confirmed_at ? "active" : "invited";
  } else {
    console.error("Could not send employee invitation", inviteError);
    const emailError = inviteError?.message ?? "Erro desconhecido no serviço de e-mail.";
    const message = /smtp|email|mail|sender|rate.?limit/i.test(emailError)
      ? "O Supabase não conseguiu enviar o e-mail. Configure um SMTP próprio em Authentication → SMTP Settings e verifique o limite de envio."
      : `Falha ao criar o convite no Supabase: ${emailError}`;
    return jsonResponse({ error: "invitation_failed", message }, 502, corsOrigin);
  }

  const { error: insertError } = await adminClient.from("company_members").insert({
    company_id: companyId,
    user_id: userId,
    full_name: fullName,
    email,
    role: "employee",
    status,
    schedule_id: scheduleId,
  });
  if (insertError) {
    console.error("Could not create company membership", insertError);
    if (wasCreated) {
      const { error: cleanupError } = await adminClient.auth.admin.deleteUser(userId);
      if (cleanupError) {
        console.error("Could not remove the invited auth user after membership creation failed", cleanupError);
      }
    }
    if (insertError.code === "23505") {
      return jsonResponse({ error: "already_a_member", message: "Este e-mail já foi adicionado à empresa." }, 409, corsOrigin);
    }
    return jsonResponse({ error: "membership_creation_failed", message: "O usuário foi processado, mas o vínculo com a empresa falhou. Consulte os logs da função antes de tentar novamente." }, 500, corsOrigin);
  }

  return jsonResponse({
    invited: status === "invited",
    added: status === "active",
    message: status === "active"
      ? "A conta existente foi adicionada à empresa. A pessoa já pode entrar com seu login."
      : "Convite enviado por e-mail.",
  }, 200, corsOrigin);
});
