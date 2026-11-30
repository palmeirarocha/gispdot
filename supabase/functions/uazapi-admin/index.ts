import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { decryptSecret, encryptSecret } from "../_shared/encryption.ts";

type Action = "read" | "create-instance" | "connect" | "status" | "setup-webhook";
type JsonRecord = Record<string, unknown>;

class UazapiError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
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

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function allowedOrigins(): Set<string> {
  const result = new Set<string>();
  const candidates = [
    Deno.env.get("GISP_DOT_APP_URL") ?? "",
    ...(Deno.env.get("GISP_DOT_ALLOWED_ORIGINS") ?? "").split(","),
  ];
  for (const candidate of candidates) {
    if (!candidate.trim()) continue;
    try {
      const url = new URL(candidate.trim());
      if (url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) {
        result.add(url.origin);
      }
    } catch {
      console.error("Ignoring invalid Uazapi admin origin configuration");
    }
  }
  return result;
}

async function providerRequest(
  baseUrl: string,
  path: string,
  token: string,
  headerName: "token" | "admintoken",
  method = "GET",
  body?: JsonRecord,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(new URL(path, `${baseUrl.replace(/\/+$/, "")}/`), {
      method,
      headers: {
        [headerName]: token,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new UazapiError("Não foi possível conectar ao servidor Uazapi.", 502);
  }
  if (!response.ok) {
    console.error("Uazapi request failed", path, response.status);
    throw new UazapiError(
      response.status === 401 || response.status === 403
        ? "O servidor Uazapi recusou a credencial configurada."
        : "O servidor Uazapi não concluiu a operação.",
      response.status >= 400 && response.status < 600 ? response.status : 502,
    );
  }
  try {
    return await response.json();
  } catch {
    throw new UazapiError("O servidor Uazapi retornou uma resposta inválida.", 502);
  }
}

async function loadInstanceToken(
  integration: JsonRecord,
): Promise<string> {
  if (typeof integration.whatsapp_instance_token_ciphertext !== "string"
    || typeof integration.whatsapp_instance_token_iv !== "string") {
    throw new UazapiError("Crie a instância global antes de executar esta ação.", 409);
  }
  try {
    return await decryptSecret(
      integration.whatsapp_instance_token_ciphertext,
      integration.whatsapp_instance_token_iv,
    );
  } catch (error) {
    console.error("Could not decrypt Uazapi instance token", error instanceof Error ? error.message : "unknown_error");
    throw new UazapiError("Não foi possível descriptografar a instância. Confira a chave de criptografia configurada.");
  }
}

async function saveInstance(
  adminClient: ReturnType<typeof createClient>,
  integration: JsonRecord,
  instance: JsonRecord,
  baseUrl: string,
): Promise<JsonRecord> {
  const nested = isRecord(instance.instance) ? instance.instance : instance;
  const name = typeof nested.name === "string" ? nested.name : "gisp-dot-global";
  const id = typeof nested.id === "string" ? nested.id : null;
  const instanceToken = typeof instance.token === "string"
    ? instance.token
    : typeof nested.token === "string" ? nested.token : null;
  if (!instanceToken) {
    throw new UazapiError("A Uazapi não retornou o token da instância. Confira a instância no painel Uazapi.");
  }
  let encrypted: { ciphertext: string; iv: string };
  try {
    encrypted = await encryptSecret(instanceToken);
  } catch (error) {
    console.error("Could not encrypt Uazapi instance token", error instanceof Error ? error.message : "unknown_error");
    throw new UazapiError("Configure UAZAPI_CONFIG_ENCRYPTION_KEY na Edge Function antes de criar a instância.");
  }
  const { data, error } = await adminClient.from("platform_integrations")
    .update({
      whatsapp_instance_id: id,
      whatsapp_instance_name: name,
      whatsapp_instance_token_ciphertext: encrypted.ciphertext,
      whatsapp_instance_token_iv: encrypted.iv,
      whatsapp_instance_phone: null,
      whatsapp_instance_connected: false,
      whatsapp_webhook_configured_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq("integration_key", "uazapi")
    .select("whatsapp_instance_id,whatsapp_instance_name")
    .maybeSingle();
  if (error || !data) {
    console.error("Could not save encrypted Uazapi instance token", error?.code ?? "row_missing");
    throw new UazapiError("A instância foi criada, mas não foi possível salvar suas credenciais no Supabase.");
  }
  return { ...data, base_url: baseUrl, instance_exists: true };
}

async function ensureInstance(
  adminClient: ReturnType<typeof createClient>,
  integration: JsonRecord,
  adminToken: string,
  baseUrl: string,
): Promise<{ token: string; metadata: JsonRecord }> {
  if (typeof integration.whatsapp_instance_token_ciphertext === "string"
    && typeof integration.whatsapp_instance_token_iv === "string") {
    try {
      const token = await loadInstanceToken(integration);
      return {
        token,
        metadata: {
          instance_exists: true,
          instance_name: integration.whatsapp_instance_name,
          instance_id: integration.whatsapp_instance_id,
          webhook_configured: Boolean(integration.whatsapp_webhook_configured_at),
          connected: integration.whatsapp_instance_connected === true,
          phone_number: integration.whatsapp_instance_phone,
        },
      };
    } catch {
      const listed = await providerRequest(baseUrl, "/instance/all", adminToken, "admintoken");
      const instances = Array.isArray(listed)
        ? listed
        : isRecord(listed) && Array.isArray(listed.instances) ? listed.instances : [];
      const configuredName = typeof integration.whatsapp_instance_name === "string"
        ? integration.whatsapp_instance_name : "gisp-dot-global";
      const existing = instances.find((item) => isRecord(item) && item.name === configuredName);
      if (!existing || !isRecord(existing)) {
        throw new UazapiError("Não foi possível recuperar a instância após a troca da chave de criptografia.");
      }
      const nested = isRecord(existing.instance) ? existing.instance : existing;
      const token = typeof existing.token === "string" ? existing.token
        : typeof nested.token === "string" ? nested.token : "";
      if (!token) throw new UazapiError("A Uazapi não retornou o token da instância para recuperá-la.");
      const metadata = await saveInstance(adminClient, integration, existing, baseUrl);
      return { token, metadata };
    }
  }

  const configuredName = "gisp-dot-global";
  const listed = await providerRequest(baseUrl, "/instance/all", adminToken, "admintoken");
  const instances = Array.isArray(listed)
    ? listed
    : isRecord(listed) && Array.isArray(listed.instances) ? listed.instances : [];
  const existing = instances.find((item) => isRecord(item) && item.name === configuredName);
  if (existing && isRecord(existing)) {
    const nested = isRecord(existing.instance) ? existing.instance : existing;
    const token = typeof existing.token === "string" ? existing.token
      : typeof nested.token === "string" ? nested.token : "";
    if (!token) {
      throw new UazapiError("A Uazapi encontrou uma instância com o nome reservado, mas não retornou o token dela.");
    }
    const metadata = await saveInstance(adminClient, integration, existing, baseUrl);
    return {
      token,
      metadata,
    };
  }

  const created = await providerRequest(
    baseUrl,
    "/instance/create",
    adminToken,
    "admintoken",
    "POST",
    { name: configuredName, systemName: "GISP Dot" },
  );
  if (!isRecord(created)) throw new UazapiError("A Uazapi retornou dados inválidos ao criar a instância.", 502);
  const saved = await saveInstance(adminClient, integration, created, baseUrl);
  const nested = isRecord(created.instance) ? created.instance : {};
  const token = typeof created.token === "string" ? created.token
    : typeof nested.token === "string" ? nested.token : "";
  if (!token) throw new UazapiError("A Uazapi não retornou o token da instância.");
  return { token, metadata: saved };
}

async function setupWebhook(
  adminClient: ReturnType<typeof createClient>,
  instanceToken: string,
  baseUrl: string,
): Promise<void> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  if (!supabaseUrl) throw new UazapiError("A URL do projeto Supabase não está configurada na Edge Function.", 500);
  const webhookUrl = `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/uazapi-webhook`;
  await providerRequest(baseUrl, "/webhook", instanceToken, "token", "POST", {
    enabled: true,
    url: webhookUrl,
    events: ["messages", "connection"],
    excludeMessages: ["wasSentByApi", "fromMeYes", "isGroupYes"],
    addUrlEvents: false,
    addUrlTypesMessages: false,
  });
  const { error } = await adminClient.from("platform_integrations")
    .update({ whatsapp_webhook_configured_at: new Date().toISOString() })
    .eq("integration_key", "uazapi");
  if (error) {
    console.error("Could not save Uazapi webhook status", error.code);
    throw new UazapiError("O webhook foi enviado à Uazapi, mas não foi possível atualizar o estado no Supabase.");
  }
}

function statusPayload(value: unknown): {
  connected: boolean;
  status: string;
  profile_name: string;
  phone_number: string | null;
} {
  const response = isRecord(value) ? value : {};
  const instance = isRecord(response.instance) ? response.instance : {};
  const status = isRecord(response.status) ? response.status : {};
  const jid = isRecord(status.jid) ? status.jid : {};
  const state = typeof instance.status === "string" ? instance.status : "disconnected";
  const phone = typeof jid.user === "string" ? jid.user.replace(/\D/g, "") : "";
  return {
    connected: status.connected === true || state === "connected",
    status: state,
    profile_name: typeof instance.profileName === "string" ? instance.profileName : "",
    phone_number: /^[0-9]{10,15}$/.test(phone) ? phone : null,
  };
}

Deno.serve(async (request) => {
  const origins = allowedOrigins();
  const requestOrigin = request.headers.get("Origin");
  const originAllowed = !requestOrigin || origins.has(requestOrigin);
  const corsOrigin = requestOrigin && originAllowed ? requestOrigin : [...origins][0] ?? "null";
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
    console.error("uazapi-admin is missing Supabase server configuration");
    return jsonResponse({ error: "server_not_configured", message: "A função não está configurada no Supabase." }, 500, corsOrigin);
  }

  try {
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
      return jsonResponse({ error: "platform_superadmin_required", message: "Apenas um superadministrador pode administrar a instância." }, 403, corsOrigin);
    }

    let input: { action?: unknown };
    try {
      input = await request.json();
    } catch {
      return jsonResponse({ error: "invalid_json", message: "A solicitação está inválida." }, 400, corsOrigin);
    }
    const action = input.action as Action;
    if (!["read", "create-instance", "connect", "status", "setup-webhook"].includes(action)) {
      return jsonResponse({ error: "invalid_action", message: "Ação Uazapi inválida." }, 400, corsOrigin);
    }

    const { data: integration, error: integrationError } = await adminClient.from("platform_integrations")
      .select("base_url,token_ciphertext,token_iv,whatsapp_instance_id,whatsapp_instance_name,whatsapp_instance_token_ciphertext,whatsapp_instance_token_iv,whatsapp_instance_phone,whatsapp_instance_connected,whatsapp_webhook_configured_at")
      .eq("integration_key", "uazapi")
      .maybeSingle();
    if (integrationError) {
      console.error("Could not load Uazapi configuration", integrationError.code);
      return jsonResponse({ error: "config_read_failed", message: "Não foi possível carregar a configuração Uazapi." }, 500, corsOrigin);
    }
    if (!integration || typeof integration.base_url !== "string"
      || typeof integration.token_ciphertext !== "string" || typeof integration.token_iv !== "string") {
      return jsonResponse({ error: "uazapi_not_configured", message: "Configure e salve a URL e o token Uazapi global primeiro." }, 409, corsOrigin);
    }

    if (action === "read") {
      return jsonResponse({
        instance_exists: Boolean(integration.whatsapp_instance_token_ciphertext),
        instance_name: integration.whatsapp_instance_name,
        webhook_configured: Boolean(integration.whatsapp_webhook_configured_at),
        phone_number: integration.whatsapp_instance_phone,
        connected: integration.whatsapp_instance_connected === true,
      }, 200, corsOrigin);
    }

    let adminToken = "";
    if (action === "create-instance") {
      try {
        adminToken = await decryptSecret(integration.token_ciphertext, integration.token_iv);
      } catch (error) {
        console.error("Could not decrypt Uazapi admin token", error instanceof Error ? error.message : "unknown_error");
        throw new UazapiError("Não foi possível descriptografar o token global. Confira a chave de criptografia configurada.");
      }
    }
    if (action === "create-instance") {
      const instance = await ensureInstance(adminClient, integration, adminToken, integration.base_url);
      await setupWebhook(adminClient, instance.token, integration.base_url);
      return jsonResponse({
        ...instance.metadata,
        instance_exists: true,
        webhook_configured: true,
      }, 200, corsOrigin);
    }

    const instanceToken = await loadInstanceToken(integration);
    if (action === "setup-webhook") {
      await setupWebhook(adminClient, instanceToken, integration.base_url);
      return jsonResponse({ webhook_configured: true }, 200, corsOrigin);
    }
    if (action === "connect") {
      const response = await providerRequest(
        integration.base_url,
        "/instance/connect",
        instanceToken,
        "token",
        "POST",
        {},
      );
      const data = isRecord(response) ? response : {};
      const nested = isRecord(data.instance) ? data.instance : {};
      const qr = typeof nested.qrcode === "string" ? nested.qrcode
        : typeof data.qrcode === "string" ? data.qrcode : "";
      const qrImage = qr.startsWith("data:image/") && /^data:image\/(?:png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(qr)
        ? qr
        : /^[a-zA-Z0-9+/=]{100,}$/.test(qr) ? `data:image/png;base64,${qr}` : "";
      const pairCode = typeof nested.paircode === "string" ? nested.paircode
        : typeof data.paircode === "string" ? data.paircode : "";
      return jsonResponse({ qrcode: qrImage, paircode: pairCode }, 200, corsOrigin);
    }

    const statusResult = statusPayload(await providerRequest(
      integration.base_url,
      "/instance/status",
      instanceToken,
      "token",
    ));
    const { error: statusSaveError } = await adminClient.from("platform_integrations")
      .update({
        whatsapp_instance_phone: statusResult.phone_number,
        whatsapp_instance_connected: statusResult.connected,
      })
      .eq("integration_key", "uazapi");
    if (statusSaveError) {
      console.error("Could not save Uazapi connection status", statusSaveError.code);
      throw new UazapiError("Não foi possível atualizar o status da instância no Supabase.");
    }
    return jsonResponse(statusResult, 200, corsOrigin);
  } catch (error) {
    if (error instanceof UazapiError) {
      return jsonResponse({ error: "uazapi_operation_failed", message: error.message }, error.status, corsOrigin);
    }
    console.error("Uazapi admin operation failed", error instanceof Error ? error.message : "unknown_error");
    return jsonResponse({ error: "uazapi_operation_failed", message: "Não foi possível concluir a operação Uazapi." }, 500, corsOrigin);
  }
});
