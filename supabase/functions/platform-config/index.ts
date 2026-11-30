import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

type Action = "read" | "save";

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

function encodeBase64(value: Uint8Array): string {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function encryptToken(value: string): Promise<{ ciphertext: string; iv: string }> {
  const encodedKey = Deno.env.get("UAZAPI_CONFIG_ENCRYPTION_KEY");
  if (!encodedKey) throw new Error("encryption_key_missing");
  const keyBytes = Uint8Array.from(atob(encodedKey), (character) => character.charCodeAt(0));
  if (keyBytes.length !== 32) throw new Error("encryption_key_invalid");
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["encrypt"]);
  const ivBytes = crypto.getRandomValues(new Uint8Array(12));
  const ciphertextBytes = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: ivBytes },
    key,
    new TextEncoder().encode(value),
  ));
  return { ciphertext: encodeBase64(ciphertextBytes), iv: encodeBase64(ivBytes) };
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
    console.error("platform-config is missing Supabase server configuration");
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

  let input: { action?: unknown; base_url?: unknown; admin_token?: unknown };
  try {
    input = await request.json();
  } catch {
    return jsonResponse({ error: "invalid_json", message: "A solicitação está inválida." }, 400, corsOrigin);
  }
  const action = input.action as Action;
  if (action !== "read" && action !== "save") {
    return jsonResponse({ error: "invalid_action", message: "Ação de configuração inválida." }, 400, corsOrigin);
  }

  const { data: currentConfig, error: configError } = await adminClient
    .from("platform_integrations")
    .select("base_url,token_ciphertext,token_iv")
    .eq("integration_key", "uazapi")
    .maybeSingle();
  if (configError) {
    console.error("Could not load Uazapi platform configuration", configError.code);
    return jsonResponse({ error: "config_read_failed", message: "Não foi possível carregar a configuração Uazapi." }, 500, corsOrigin);
  }

  if (action === "read") {
    return jsonResponse({
      base_url: currentConfig?.base_url ?? "",
      token_configured: Boolean(currentConfig?.token_ciphertext && currentConfig?.token_iv),
    }, 200, corsOrigin);
  }

  const rawUrl = typeof input.base_url === "string" ? input.base_url.trim() : "";
  let baseUrl: string;
  try {
    const parsedUrl = new URL(rawUrl);
    if (parsedUrl.protocol !== "https:" || parsedUrl.username || parsedUrl.password || parsedUrl.search || parsedUrl.hash) {
      throw new Error("invalid_url");
    }
    baseUrl = parsedUrl.toString().replace(/\/+$/, "");
  } catch {
    return jsonResponse({ error: "invalid_base_url", message: "Informe uma URL HTTPS válida do servidor Uazapi, sem usuário, senha ou parâmetros." }, 400, corsOrigin);
  }
  const adminToken = typeof input.admin_token === "string" ? input.admin_token.trim() : "";
  if (adminToken.length > 4096) {
    return jsonResponse({ error: "invalid_admin_token", message: "O token informado excede o tamanho permitido." }, 400, corsOrigin);
  }
  if (!adminToken && !currentConfig) {
    return jsonResponse({ error: "admin_token_required", message: "Informe o token global de administrador da Uazapi para a configuração inicial." }, 400, corsOrigin);
  }

  if (adminToken) {
    let encrypted: { ciphertext: string; iv: string };
    try {
      encrypted = await encryptToken(adminToken);
    } catch (error) {
      console.error("Could not encrypt Uazapi global token", error instanceof Error ? error.message : "unknown_error");
      return jsonResponse({
        error: "encryption_not_configured",
        message: "Configure o secret UAZAPI_CONFIG_ENCRYPTION_KEY na Edge Function antes de salvar um token.",
      }, 500, corsOrigin);
    }
    const { error: saveError } = await adminClient.from("platform_integrations").upsert({
      integration_key: "uazapi",
      base_url: baseUrl,
      token_ciphertext: encrypted.ciphertext,
      token_iv: encrypted.iv,
      updated_by: userData.user.id,
      updated_at: new Date().toISOString(),
    });
    if (saveError) {
      console.error("Could not save encrypted Uazapi global token", saveError.code);
      return jsonResponse({ error: "config_save_failed", message: "Não foi possível salvar a configuração Uazapi." }, 500, corsOrigin);
    }
  } else {
    const { error: updateError } = await adminClient.from("platform_integrations")
      .update({ base_url: baseUrl, updated_by: userData.user.id, updated_at: new Date().toISOString() })
      .eq("integration_key", "uazapi");
    if (updateError) {
      console.error("Could not update Uazapi base URL", updateError.code);
      return jsonResponse({ error: "config_save_failed", message: "Não foi possível atualizar a URL Uazapi." }, 500, corsOrigin);
    }
  }

  return jsonResponse({ saved: true, base_url: baseUrl, token_configured: true }, 200, corsOrigin);
});
