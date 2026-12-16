import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { decryptSecret, encryptSecret } from "../_shared/encryption.ts";

type JsonRecord = Record<string, unknown>;
type Provider = "meta" | "uazapi";

type CloudConfig = {
  singleton: boolean;
  phone_number_id: string;
  waba_id: string;
  access_token_ciphertext: string;
  access_token_iv: string;
  app_secret_ciphertext: string;
  app_secret_iv: string;
  webhook_verify_token_ciphertext: string;
  webhook_verify_token_iv: string;
  graph_api_version: string;
  active_provider: Provider;
  waba_subscribed_at: string | null;
};

const graphVersion = "v27.0";
const suggestedTemplates = [
  {
    name: "gisp_ponto_registrado",
    category: "UTILITY",
    language: "pt_BR",
    components: [{
      type: "BODY",
      text: "Olá, {{1}}. Seu registro de {{2}} foi realizado em {{3}}. Consulte seu espelho no GISP Dot.",
      example: { body_text: [["Maria Silva", "entrada", "08:03"]] },
    }],
  },
  {
    name: "gisp_correcao_espelho",
    category: "UTILITY",
    language: "pt_BR",
    components: [{
      type: "BODY",
      text: "Olá, {{1}}. A administração enviou uma proposta de correção para seu espelho de ponto de {{2}}. Acesse o GISP Dot para aceitar ou rejeitar a alteração.",
      example: { body_text: [["Maria Silva", "14/12/2026"]] },
    }],
  },
  {
    name: "gisp_jornada_pendente",
    category: "UTILITY",
    language: "pt_BR",
    components: [{
      type: "BODY",
      text: "Olá, {{1}}. A jornada iniciada em {{2}} ainda não tem saída registrada. Acesse o GISP Dot para conferir seu espelho ou falar com a administração.",
      example: { body_text: [["Maria Silva", "14/12/2026 às 08:03"]] },
    }],
  },
];

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function jsonResponse(body: unknown, status: number, origin: string): Response {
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

function safeGraphError(payload: unknown): string {
  if (!isRecord(payload) || !isRecord(payload.error)) return "A Meta Graph API recusou a operação.";
  const error = payload.error;
  const message = typeof error.error_user_msg === "string" ? error.error_user_msg
    : typeof error.message === "string" ? error.message
      : "A Meta Graph API recusou a operação.";
  return message.slice(0, 500);
}

async function graphRequest(
  token: string,
  path: string,
  method: "GET" | "POST",
  body?: JsonRecord,
): Promise<JsonRecord> {
  const url = new URL(`https://graph.facebook.com/${graphVersion}/${path}`);
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("A Meta Graph API retornou uma resposta inválida.");
  }
  if (!response.ok) throw new Error(safeGraphError(payload));
  if (!isRecord(payload)) throw new Error("A Meta Graph API retornou dados inválidos.");
  return payload;
}

function webhookUrl(): string {
  const url = Deno.env.get("SUPABASE_URL");
  if (!url) throw new Error("SUPABASE_URL não está configurada na Edge Function.");
  return `${url.replace(/\/+$/, "")}/functions/v1/whatsapp-cloud-api`;
}

Deno.serve(async (request) => {
  const allowedOrigins = new Set<string>();
  const primaryUrl = Deno.env.get("GISP_DOT_APP_URL");
  if (primaryUrl) {
    try {
      const url = new URL(primaryUrl);
      if (url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) {
        allowedOrigins.add(url.origin);
      }
    } catch {
      console.error("Ignoring invalid GISP_DOT_APP_URL configuration");
    }
  }
  for (const candidate of (Deno.env.get("GISP_DOT_ALLOWED_ORIGINS") ?? "").split(",")) {
    if (!candidate.trim()) continue;
    try {
      const url = new URL(candidate.trim());
      if (url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) {
        allowedOrigins.add(url.origin);
      }
    } catch {
      console.error("Ignoring invalid origin in GISP_DOT_ALLOWED_ORIGINS");
    }
  }

  const requestOrigin = request.headers.get("Origin");
  const originAllowed = !requestOrigin || allowedOrigins.has(requestOrigin);
  const corsOrigin = requestOrigin && originAllowed ? requestOrigin : [...allowedOrigins][0] ?? "null";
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
  if (!originAllowed) {
    return jsonResponse({ error: "origin_not_allowed", message: "Origem não autorizada." }, 403, corsOrigin);
  }

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return jsonResponse({ error: "authentication_required", message: "Entre com uma conta superadministradora." }, 401, corsOrigin);
  }
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    console.error("whatsapp-cloud-admin is missing Supabase server configuration");
    return jsonResponse({ error: "server_not_configured", message: "A função não está configurada no Supabase." }, 500, corsOrigin);
  }

  const jwt = authorization.slice("Bearer ".length);
  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await callerClient.auth.getUser(jwt);
  if (userError || !userData.user) {
    return jsonResponse({ error: "invalid_session", message: "Sua sessão expirou. Entre novamente." }, 401, corsOrigin);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: superadmin, error: permissionError } = await adminClient
    .from("platform_superadmins")
    .select("user_id")
    .eq("user_id", userData.user.id)
    .maybeSingle();
  if (permissionError) {
    console.error("Could not verify platform superadmin permission", permissionError.code);
    return jsonResponse({ error: "permission_check_failed", message: "Não foi possível verificar sua permissão." }, 500, corsOrigin);
  }
  if (!superadmin) {
    return jsonResponse({ error: "platform_superadmin_required", message: "Apenas um superadministrador pode acessar esta configuração." }, 403, corsOrigin);
  }

  let input: JsonRecord;
  try {
    const body: unknown = await request.json();
    if (!isRecord(body)) throw new Error("invalid_json");
    input = body;
  } catch {
    return jsonResponse({ error: "invalid_json", message: "A solicitação está inválida." }, 400, corsOrigin);
  }
  const action = typeof input.action === "string" ? input.action : "";
  const { data: currentConfig, error: configError } = await adminClient
    .from("platform_whatsapp_cloud_config")
    .select("*")
    .eq("singleton", true)
    .maybeSingle();
  if (configError) {
    console.error("Could not load Meta WhatsApp configuration", configError.code);
    return jsonResponse({ error: "config_read_failed", message: "Não foi possível carregar a configuração da API oficial." }, 500, corsOrigin);
  }
  const current = currentConfig as CloudConfig | null;

  if (action === "read") {
    return jsonResponse({
      configured: Boolean(current),
      phone_number_id: current?.phone_number_id ?? "",
      waba_id: current?.waba_id ?? "",
      graph_api_version: graphVersion,
      access_token_configured: Boolean(current?.access_token_ciphertext && current.access_token_iv),
      app_secret_configured: Boolean(current?.app_secret_ciphertext && current.app_secret_iv),
      webhook_verify_token_configured: Boolean(current?.webhook_verify_token_ciphertext && current.webhook_verify_token_iv),
      active_provider: current?.active_provider ?? "uazapi",
      waba_subscribed_at: current?.waba_subscribed_at ?? null,
      webhook_url: webhookUrl(),
    }, 200, corsOrigin);
  }

  if (action === "save") {
    const phoneNumberId = typeof input.phone_number_id === "string" ? input.phone_number_id.trim() : "";
    const wabaId = typeof input.waba_id === "string" ? input.waba_id.trim() : "";
    const accessToken = typeof input.access_token === "string" ? input.access_token.trim() : "";
    const appSecret = typeof input.app_secret === "string" ? input.app_secret.trim() : "";
    const verifyToken = typeof input.webhook_verify_token === "string" ? input.webhook_verify_token.trim() : "";
    if (!/^[0-9]{5,32}$/.test(phoneNumberId) || !/^[0-9]{5,32}$/.test(wabaId)) {
      return jsonResponse({ error: "invalid_meta_ids", message: "Informe Phone Number ID e WABA ID numéricos válidos." }, 400, corsOrigin);
    }
    if (accessToken.length > 4096 || (accessToken && accessToken.length < 20)) {
      return jsonResponse({ error: "invalid_access_token", message: "O token de acesso informado é inválido." }, 400, corsOrigin);
    }
    if (appSecret && !/^[a-fA-F0-9]{32,128}$/.test(appSecret)) {
      return jsonResponse({ error: "invalid_app_secret", message: "O App Secret da Meta deve ser hexadecimal." }, 400, corsOrigin);
    }
    if (verifyToken && !/^[A-Za-z0-9._~-]{20,256}$/.test(verifyToken)) {
      return jsonResponse({ error: "invalid_verify_token", message: "Use um token de verificação com 20 a 256 caracteres (letras, números, ponto, traço ou sublinhado)." }, 400, corsOrigin);
    }
    if (!current && (!accessToken || !appSecret || !verifyToken)) {
      return jsonResponse({ error: "meta_secrets_required", message: "Na primeira configuração, informe token de acesso, App Secret e token de verificação do webhook." }, 400, corsOrigin);
    }
    if (accessToken && !appSecret && !current?.app_secret_ciphertext
      || accessToken && !verifyToken && !current?.webhook_verify_token_ciphertext) {
      return jsonResponse({ error: "meta_secrets_required", message: "Informe App Secret e token de verificação do webhook." }, 400, corsOrigin);
    }

    try {
      const encryptedAccess = accessToken ? await encryptSecret(accessToken) : null;
      const encryptedApp = appSecret ? await encryptSecret(appSecret) : null;
      const encryptedVerify = verifyToken ? await encryptSecret(verifyToken) : null;
      const { error: saveError } = await adminClient.from("platform_whatsapp_cloud_config").upsert({
        singleton: true,
        phone_number_id: phoneNumberId,
        waba_id: wabaId,
        access_token_ciphertext: encryptedAccess?.ciphertext ?? current?.access_token_ciphertext,
        access_token_iv: encryptedAccess?.iv ?? current?.access_token_iv,
        app_secret_ciphertext: encryptedApp?.ciphertext ?? current?.app_secret_ciphertext,
        app_secret_iv: encryptedApp?.iv ?? current?.app_secret_iv,
        webhook_verify_token_ciphertext: encryptedVerify?.ciphertext ?? current?.webhook_verify_token_ciphertext,
        webhook_verify_token_iv: encryptedVerify?.iv ?? current?.webhook_verify_token_iv,
        graph_api_version: graphVersion,
        active_provider: current?.active_provider ?? "uazapi",
        waba_subscribed_at: current?.waba_subscribed_at ?? null,
        updated_at: new Date().toISOString(),
        updated_by: userData.user.id,
      }, { onConflict: "singleton" });
      if (saveError) {
        console.error("Could not save Meta WhatsApp configuration", saveError.code);
        return jsonResponse({ error: "config_save_failed", message: "Não foi possível salvar a configuração da API oficial." }, 500, corsOrigin);
      }
    } catch (error) {
      console.error("Could not encrypt Meta WhatsApp credentials", error instanceof Error ? error.message : "unknown_error");
      return jsonResponse({
        error: "encryption_not_configured",
        message: "Configure UAZAPI_CONFIG_ENCRYPTION_KEY nos secrets das Edge Functions antes de salvar as credenciais.",
      }, 500, corsOrigin);
    }
    return jsonResponse({ saved: true, webhook_url: webhookUrl(), graph_api_version: graphVersion }, 200, corsOrigin);
  }

  if (!current) {
    return jsonResponse({ error: "meta_not_configured", message: "Configure primeiro a API oficial do WhatsApp." }, 409, corsOrigin);
  }

  let accessToken: string;
  try {
    accessToken = await decryptSecret(current.access_token_ciphertext, current.access_token_iv);
  } catch (error) {
    console.error("Could not decrypt Meta access token", error instanceof Error ? error.message : "unknown_error");
    return jsonResponse({ error: "credential_unavailable", message: "Não foi possível acessar a credencial criptografada." }, 500, corsOrigin);
  }

  if (action === "test" || action === "activate_meta") {
    try {
      const phone = await graphRequest(accessToken, `${encodeURIComponent(current.phone_number_id)}?fields=id,display_phone_number,verified_name`, "GET");
      if (action === "test") {
        return jsonResponse({
          connected: true,
          phone_number_id: current.phone_number_id,
          display_phone_number: typeof phone.display_phone_number === "string" ? phone.display_phone_number : "",
          verified_name: typeof phone.verified_name === "string" ? phone.verified_name : "",
        }, 200, corsOrigin);
      }
      const subscribeResult = await graphRequest(accessToken, `${encodeURIComponent(current.waba_id)}/subscribed_apps`, "POST", {});
      if (subscribeResult.success !== true) {
        return jsonResponse({ error: "webhook_subscription_failed", message: "A Meta não confirmou a inscrição do webhook." }, 502, corsOrigin);
      }
      const { error: activateError } = await adminClient.from("platform_whatsapp_cloud_config")
        .update({ active_provider: "meta", waba_subscribed_at: new Date().toISOString(), updated_at: new Date().toISOString(), updated_by: userData.user.id })
        .eq("singleton", true);
      if (activateError) {
        console.error("Could not activate Meta WhatsApp provider", activateError.code);
        return jsonResponse({ error: "provider_switch_failed", message: "Não foi possível selecionar a API oficial como principal." }, 500, corsOrigin);
      }
      return jsonResponse({
        activated: true,
        active_provider: "meta",
        subscribed: true,
        note: "Confirme também no Meta for Developers que a URL de callback está validada e o campo messages está inscrito.",
      }, 200, corsOrigin);
    } catch (error) {
      return jsonResponse({ error: "meta_api_request_failed", message: error instanceof Error ? error.message : "Falha na Meta Graph API." }, 502, corsOrigin);
    }
  }

  if (action === "activate_uazapi") {
    const { data: uazapi, error: uazapiError } = await adminClient.from("platform_integrations")
      .select("whatsapp_instance_token_ciphertext,whatsapp_instance_connected,whatsapp_webhook_configured_at")
      .eq("integration_key", "uazapi")
      .maybeSingle();
    if (uazapiError) {
      console.error("Could not verify Uazapi standby status", uazapiError.code);
      return jsonResponse({ error: "uazapi_status_failed", message: "Não foi possível verificar o status da Uazapi." }, 500, corsOrigin);
    }
    if (!uazapi?.whatsapp_instance_token_ciphertext || !uazapi.whatsapp_instance_connected || !uazapi.whatsapp_webhook_configured_at) {
      return jsonResponse({ error: "uazapi_not_ready", message: "Configure, conecte e valide o webhook da instância Uazapi antes de selecioná-la como reserva ativa." }, 409, corsOrigin);
    }
    const { error: activateError } = await adminClient.from("platform_whatsapp_cloud_config")
      .update({ active_provider: "uazapi", updated_at: new Date().toISOString(), updated_by: userData.user.id })
      .eq("singleton", true);
    if (activateError) {
      console.error("Could not activate Uazapi provider", activateError.code);
      return jsonResponse({ error: "provider_switch_failed", message: "Não foi possível selecionar a Uazapi." }, 500, corsOrigin);
    }
    return jsonResponse({ activated: true, active_provider: "uazapi" }, 200, corsOrigin);
  }

  if (action === "subscribe") {
    try {
      const result = await graphRequest(accessToken, `${encodeURIComponent(current.waba_id)}/subscribed_apps`, "POST", {});
      if (result.success !== true) throw new Error("A Meta não confirmou a inscrição do webhook.");
      const { error: updateError } = await adminClient.from("platform_whatsapp_cloud_config")
        .update({ waba_subscribed_at: new Date().toISOString(), updated_at: new Date().toISOString(), updated_by: userData.user.id })
        .eq("singleton", true);
      if (updateError) {
        console.error("Could not save Meta webhook subscription status", updateError.code);
        return jsonResponse({ error: "subscription_status_save_failed", message: "A Meta confirmou a inscrição, mas não foi possível salvar o status local." }, 500, corsOrigin);
      }
      return jsonResponse({ subscribed: true }, 200, corsOrigin);
    } catch (error) {
      return jsonResponse({ error: "webhook_subscription_failed", message: error instanceof Error ? error.message : "Não foi possível inscrever o webhook." }, 502, corsOrigin);
    }
  }

  if (action === "templates") {
    try {
      const result = await graphRequest(
        accessToken,
        `${encodeURIComponent(current.waba_id)}/message_templates?fields=id,name,status,category,language&limit=100`,
        "GET",
      );
      return jsonResponse({ templates: Array.isArray(result.data) ? result.data : [] }, 200, corsOrigin);
    } catch (error) {
      return jsonResponse({ error: "template_list_failed", message: error instanceof Error ? error.message : "Não foi possível consultar os templates." }, 502, corsOrigin);
    }
  }

  if (action === "submit_suggested_templates") {
    try {
      const existingResult = await graphRequest(
        accessToken,
        `${encodeURIComponent(current.waba_id)}/message_templates?fields=id,name,status,category,language&limit=100`,
        "GET",
      );
      const existingNames = new Set(
        (Array.isArray(existingResult.data) ? existingResult.data : [])
          .filter(isRecord)
          .map((template) => typeof template.name === "string" ? template.name : ""),
      );
      const results: Array<{ name: string; status: string; id?: string; message?: string }> = [];
      for (const template of suggestedTemplates) {
        if (existingNames.has(template.name)) {
          results.push({ name: template.name, status: "already_exists" });
          continue;
        }
        try {
          const created = await graphRequest(
            accessToken,
            `${encodeURIComponent(current.waba_id)}/message_templates`,
            "POST",
            template,
          );
          results.push({
            name: template.name,
            status: typeof created.status === "string" ? created.status : "submitted",
            ...(typeof created.id === "string" ? { id: created.id } : {}),
          });
        } catch (error) {
          results.push({
            name: template.name,
            status: "error",
            message: error instanceof Error ? error.message : "Falha ao enviar este modelo.",
          });
        }
      }
      return jsonResponse({ results }, 200, corsOrigin);
    } catch (error) {
      return jsonResponse({ error: "template_submission_failed", message: error instanceof Error ? error.message : "Não foi possível enviar os modelos." }, 502, corsOrigin);
    }
  }

  return jsonResponse({ error: "invalid_action", message: "Ação de administração Meta inválida." }, 400, corsOrigin);
});
