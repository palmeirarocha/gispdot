import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { decryptSecret } from "../_shared/encryption.ts";

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function normalizeText(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .trim().replace(/\s+/g, " ").toLocaleUpperCase("pt-BR");
}

function phoneNumber(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const firstJidPart = value.split("@", 1)[0].split(":", 1)[0];
  const digits = firstJidPart.replace(/\D/g, "");
  return /^[0-9]{10,15}$/.test(digits) ? digits : null;
}

function messageText(message: JsonRecord): string {
  if (typeof message.text === "string") return message.text;
  const content = message.content;
  if (typeof content === "string") return content;
  if (isRecord(content)) {
    for (const key of ["text", "conversation", "caption"]) {
      if (typeof content[key] === "string") return content[key] as string;
    }
    if (isRecord(content.extendedTextMessage) && typeof content.extendedTextMessage.text === "string") {
      return content.extendedTextMessage.text;
    }
  }
  return "";
}

async function tokenMatches(received: string, expected: string): Promise<boolean> {
  const [receivedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", new TextEncoder().encode(received)),
    crypto.subtle.digest("SHA-256", new TextEncoder().encode(expected)),
  ]);
  const receivedBytes = new Uint8Array(receivedHash);
  const expectedBytes = new Uint8Array(expectedHash);
  let difference = 0;
  for (let index = 0; index < receivedBytes.length; index += 1) {
    difference |= receivedBytes[index] ^ expectedBytes[index];
  }
  return difference === 0;
}

function parseCommand(value: string): { action: string; linkCode: string | null } {
  const command = normalizeText(value);
  const linkMatch = /^VINCULAR(?:\s+([A-F0-9]{16}))?$/.exec(command);
  if (linkMatch) return { action: "link", linkCode: linkMatch[1] ?? null };
  if (["ENTRADA", "INICIAR JORNADA"].includes(command)) return { action: "entry", linkCode: null };
  if (["INTERVALO", "INICIAR INTERVALO"].includes(command)) return { action: "break_start", linkCode: null };
  if (["RETORNO", "VOLTAR DO INTERVALO"].includes(command)) return { action: "break_end", linkCode: null };
  if (["SAIDA", "ENCERRAR", "ENCERRAR JORNADA"].includes(command)) return { action: "exit", linkCode: null };
  if (["INICIAR HE", "INICIO HORA EXTRA", "INICIAR HORA EXTRA"].includes(command)) {
    return { action: "overtime_start", linkCode: null };
  }
  if (["FIM HE", "SAIDA HORA EXTRA", "ENCERRAR HORA EXTRA"].includes(command)) {
    return { action: "overtime_end", linkCode: null };
  }
  if (["AJUDA", "OPCOES", "MENU"].includes(command)) return { action: "help", linkCode: null };
  return { action: "unknown", linkCode: null };
}

Deno.serve(async (request) => {
  if (request.method !== "POST") {
    return jsonResponse({ error: "method_not_allowed" }, 405);
  }
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    console.error("uazapi-webhook is missing Supabase server configuration");
    return jsonResponse({ error: "server_not_configured" }, 500);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "invalid_json" }, 400);
  }
  if (!isRecord(body)) return jsonResponse({ error: "invalid_payload" }, 400);
  const eventType = typeof body.EventType === "string" ? body.EventType.toLowerCase() : "";
  if (eventType !== "messages") return jsonResponse({ received: true });

  const message = isRecord(body.data) ? body.data
    : isRecord(body.message) ? body.message
      : body;
  if (message.fromMe === true || message.isGroup === true) return jsonResponse({ received: true });
  const sender = phoneNumber(message.sender) ?? phoneNumber(message.chatid);
  const messageId = typeof message.messageid === "string" ? message.messageid
    : typeof message.id === "string" ? message.id : "";
  const receivedToken = typeof body.token === "string" ? body.token : "";
  const text = messageText(message);
  if (!sender || !messageId || !receivedToken) {
    console.error("Ignoring malformed Uazapi message event");
    return jsonResponse({ error: "invalid_message_event" }, 400);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: providerConfig, error: providerError } = await adminClient
    .from("platform_whatsapp_cloud_config")
    .select("active_provider")
    .eq("singleton", true)
    .maybeSingle();
  if (providerError) {
    console.error("Could not load active WhatsApp provider", providerError.code);
    return jsonResponse({ error: "provider_read_failed" }, 500);
  }
  if (providerConfig?.active_provider === "meta") return jsonResponse({ received: true, provider_inactive: true });

  const { data: integration, error: integrationError } = await adminClient.from("platform_integrations")
    .select("base_url,whatsapp_instance_token_ciphertext,whatsapp_instance_token_iv")
    .eq("integration_key", "uazapi")
    .maybeSingle();
  if (integrationError) {
    console.error("Could not load Uazapi webhook configuration", integrationError.code);
    return jsonResponse({ error: "configuration_read_failed" }, 500);
  }
  if (!integration
    || typeof integration.whatsapp_instance_token_ciphertext !== "string"
    || typeof integration.whatsapp_instance_token_iv !== "string") {
    console.error("Uazapi webhook arrived before an instance was configured");
    return jsonResponse({ error: "instance_not_configured" }, 503);
  }

  let instanceToken: string;
  try {
    instanceToken = await decryptSecret(
      integration.whatsapp_instance_token_ciphertext,
      integration.whatsapp_instance_token_iv,
    );
  } catch (error) {
    console.error("Could not decrypt Uazapi webhook token", error instanceof Error ? error.message : "unknown_error");
    return jsonResponse({ error: "instance_credential_unavailable" }, 500);
  }
  if (!await tokenMatches(receivedToken, instanceToken)) {
    return jsonResponse({ error: "invalid_instance_token" }, 401);
  }

  const { action, linkCode } = parseCommand(text);
  const { data: result, error: processError } = (
    action === "overtime_start" || action === "overtime_end" || action === "help" || action === "unknown"
  )
    ? await adminClient.rpc("process_uazapi_extended_message", {
      p_message_id: messageId,
      p_sender_number: sender,
      p_action: action,
    })
    : await adminClient.rpc("process_uazapi_message", {
      p_message_id: messageId,
      p_sender_number: sender,
      p_action: action,
      p_link_code: linkCode,
    });
  if (processError) {
    console.error("Could not process Uazapi message", processError.code);
    return jsonResponse({ error: "message_processing_failed" }, 500);
  }
  const responseText = isRecord(result) && typeof result.response_text === "string"
    ? result.response_text : "";
  if (!responseText) return jsonResponse({ received: true });

  const baseUrl = typeof integration.base_url === "string" ? integration.base_url : "";
  let sendResponse: Response;
  try {
    sendResponse = await fetch(new URL("/send/text", `${baseUrl.replace(/\/+$/, "")}/`), {
      method: "POST",
      headers: { "Content-Type": "application/json", token: instanceToken },
      body: JSON.stringify({ number: sender, text: responseText }),
    });
  } catch {
    console.error("Could not send Uazapi reply", "network_error");
    return jsonResponse({ error: "reply_delivery_failed" }, 502);
  }
  if (!sendResponse.ok) {
    console.error("Uazapi reply failed", sendResponse.status);
    return jsonResponse({ error: "reply_delivery_failed" }, 502);
  }
  return jsonResponse({ received: true });
});
