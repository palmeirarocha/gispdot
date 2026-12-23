import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { decryptSecret } from "../_shared/encryption.ts";

type JsonRecord = Record<string, unknown>;
type ProviderAction = { action: string; linkCode: string | null };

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
  const digits = value.replace(/\D/g, "");
  return /^[0-9]{10,15}$/.test(digits) ? digits : null;
}

function parseCommand(value: string): ProviderAction {
  const command = normalizeText(value);
  const linkMatch = /^VINCULAR(?:\s+([A-F0-9]{16}))?$/.exec(command);
  if (linkMatch) return { action: "link", linkCode: linkMatch[1] ?? null };
  if (["PONTO", "MENU", "MENU PONTO", "MENU DE PONTO", "BATER PONTO", "MARCAR PONTO", "REGISTRAR PONTO", "OPCOES DE PONTO"].includes(command)) {
    return { action: "menu", linkCode: null };
  }
  if (["ENTRADA", "INICIAR JORNADA", "ENTRY"].includes(command)) return { action: "entry", linkCode: null };
  if (["INTERVALO", "INICIAR INTERVALO", "BREAK_START"].includes(command)) return { action: "break_start", linkCode: null };
  if (["RETORNO", "VOLTAR DO INTERVALO", "BREAK_END"].includes(command)) return { action: "break_end", linkCode: null };
  if (["SAIDA", "ENCERRAR", "ENCERRAR JORNADA", "EXIT"].includes(command)) return { action: "exit", linkCode: null };
  if (["INICIAR HE", "INICIO HORA EXTRA", "INICIAR HORA EXTRA", "OVERTIME_START"].includes(command)) {
    return { action: "overtime_start", linkCode: null };
  }
  if (["FIM HE", "ENCERRAR HE", "SAIDA HORA EXTRA", "ENCERRAR HORA EXTRA", "OVERTIME_END"].includes(command)) {
    return { action: "overtime_end", linkCode: null };
  }
  if (["AJUDA", "OPCOES", "COMANDOS", "AJUDA EM TEXTO", "COMANDOS EM TEXTO", "HELP"].includes(command)) {
    return { action: "help", linkCode: null };
  }
  return { action: "unknown", linkCode: null };
}

function messageText(message: JsonRecord): string {
  if (message.type === "text" && isRecord(message.text) && typeof message.text.body === "string") {
    return message.text.body;
  }
  if (message.type === "interactive" && isRecord(message.interactive)) {
    const interactive = message.interactive;
    if (isRecord(interactive.button_reply)) {
      if (typeof interactive.button_reply.id === "string" && interactive.button_reply.id.trim()) {
        return interactive.button_reply.id;
      }
      if (typeof interactive.button_reply.title === "string") return interactive.button_reply.title;
    }
    if (isRecord(interactive.list_reply)) {
      if (typeof interactive.list_reply.id === "string" && interactive.list_reply.id.trim()) {
        return interactive.list_reply.id;
      }
      if (typeof interactive.list_reply.title === "string") return interactive.list_reply.title;
    }
  }
  return "";
}

function safeEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
  return difference === 0;
}

async function signatureMatches(rawBody: string, appSecret: string, header: string | null): Promise<boolean> {
  if (!header || !/^sha256=[a-f0-9]{64}$/i.test(header)) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
  const received = Uint8Array.from(
    header.slice("sha256=".length).match(/.{2}/g) ?? [],
    (byte) => Number.parseInt(byte, 16),
  );
  return safeEqual(digest, received);
}

async function getConfig(adminClient: ReturnType<typeof createClient>) {
  const { data, error } = await adminClient.from("platform_whatsapp_cloud_config")
    .select("phone_number_id,waba_id,access_token_ciphertext,access_token_iv,app_secret_ciphertext,app_secret_iv,webhook_verify_token_ciphertext,webhook_verify_token_iv,active_provider")
    .eq("singleton", true)
    .maybeSingle();
  if (error) {
    console.error("Could not load Meta WhatsApp webhook configuration", error.code);
    throw new Error("configuration_read_failed");
  }
  if (!data) throw new Error("meta_not_configured");
  return data;
}

async function processMessage(
  adminClient: ReturnType<typeof createClient>,
  messageId: string,
  sender: string,
  text: string,
): Promise<{ responseText: string; action: string; linked: boolean }> {
  const { action, linkCode } = parseCommand(text);
  const result = action === "overtime_start" || action === "overtime_end" || action === "help" || action === "menu" || action === "unknown"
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
  if (result.error) {
    console.error("Could not process Meta WhatsApp message", result.error.code);
    throw new Error("message_processing_failed");
  }
  const response = isRecord(result.data) ? result.data : {};
  return {
    responseText: typeof response.response_text === "string" ? response.response_text : "",
    action,
    linked: response.linked === true,
  };
}

Deno.serve(async (request) => {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    console.error("whatsapp-cloud-api is missing Supabase server configuration");
    return jsonResponse({ error: "server_not_configured" }, 500);
  }
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (request.method === "GET") {
    let config;
    try {
      config = await getConfig(adminClient);
    } catch (error) {
      return jsonResponse({ error: error instanceof Error ? error.message : "configuration_read_failed" }, 503);
    }
    const url = new URL(request.url);
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token") ?? "";
    const challenge = url.searchParams.get("hub.challenge");
    if (mode !== "subscribe" || !challenge) {
      return jsonResponse({ error: "invalid_verification_request" }, 400);
    }
    let expectedToken: string;
    try {
      expectedToken = await decryptSecret(
        config.webhook_verify_token_ciphertext,
        config.webhook_verify_token_iv,
      );
    } catch (error) {
      console.error("Could not decrypt Meta webhook verification token", error instanceof Error ? error.message : "unknown_error");
      return jsonResponse({ error: "verification_token_unavailable" }, 500);
    }
    const received = new TextEncoder().encode(token);
    const expected = new TextEncoder().encode(expectedToken);
    if (!safeEqual(received, expected)) return jsonResponse({ error: "verification_failed" }, 403);
    return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
  }

  if (request.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405);

  let config;
  try {
    config = await getConfig(adminClient);
  } catch (error) {
    return jsonResponse({ error: error instanceof Error ? error.message : "configuration_read_failed" }, 503);
  }
  let appSecret: string;
  try {
    appSecret = await decryptSecret(config.app_secret_ciphertext, config.app_secret_iv);
  } catch (error) {
    console.error("Could not decrypt Meta App Secret", error instanceof Error ? error.message : "unknown_error");
    return jsonResponse({ error: "app_secret_unavailable" }, 500);
  }

  const rawBody = await request.text();
  if (!await signatureMatches(rawBody, appSecret, request.headers.get("x-hub-signature-256"))) {
    return jsonResponse({ error: "invalid_signature" }, 401);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: "invalid_json" }, 400);
  }
  if (!isRecord(payload) || payload.object !== "whatsapp_business_account" || !Array.isArray(payload.entry)) {
    return jsonResponse({ error: "invalid_webhook_payload" }, 400);
  }
  if (config.active_provider !== "meta") return jsonResponse({ received: true, provider_inactive: true });

  const messages: Array<{ id: string; sender: string; text: string }> = [];
  for (const entry of payload.entry) {
    if (!isRecord(entry) || entry.id !== config.waba_id || !Array.isArray(entry.changes)) continue;
    for (const change of entry.changes) {
      if (!isRecord(change) || change.field !== "messages" || !isRecord(change.value)) continue;
      const value = change.value;
      if (!isRecord(value.metadata) || value.metadata.phone_number_id !== config.phone_number_id) continue;
      if (!Array.isArray(value.messages)) continue;
      for (const message of value.messages) {
        if (!isRecord(message)) continue;
        const id = typeof message.id === "string" ? message.id : "";
        const sender = phoneNumber(message.from);
        const text = messageText(message);
        if (id && sender && text) messages.push({ id, sender, text });
      }
    }
  }
  if (!messages.length) return jsonResponse({ received: true });

  let accessToken: string;
  try {
    accessToken = await decryptSecret(config.access_token_ciphertext, config.access_token_iv);
  } catch (error) {
    console.error("Could not decrypt Meta WhatsApp access token", error instanceof Error ? error.message : "unknown_error");
    return jsonResponse({ error: "access_token_unavailable" }, 500);
  }

  for (const message of messages) {
    let response: { responseText: string; action: string; linked: boolean };
    try {
      response = await processMessage(adminClient, message.id, message.sender, message.text);
    } catch {
      return jsonResponse({ error: "message_processing_failed" }, 500);
    }
    if (!response.responseText) continue;
    const outboundPayload = response.action === "menu" && response.linked
      ? {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: message.sender,
        type: "interactive",
        interactive: {
          type: "list",
          body: { text: response.responseText },
          footer: { text: "GISP Dot · Ponto via WhatsApp" },
          action: {
            button: "Opções de ponto",
            sections: [
              {
                title: "Jornada normal",
                rows: [
                  { id: "ENTRADA", title: "Entrada", description: "Iniciar a jornada de trabalho" },
                  { id: "INTERVALO", title: "Intervalo", description: "Iniciar pausa para intervalo" },
                  { id: "RETORNO", title: "Retorno", description: "Voltar do intervalo" },
                  { id: "SAIDA", title: "Saída", description: "Encerrar o turno normal" },
                ],
              },
              {
                title: "Horas extras",
                rows: [
                  { id: "INICIAR HE", title: "Iniciar HE", description: "Iniciar bloco separado de horas extras" },
                  { id: "FIM HE", title: "Fim HE", description: "Encerrar bloco de horas extras" },
                ],
              },
              {
                title: "Ajuda",
                rows: [
                  { id: "AJUDA", title: "Ajuda em texto", description: "Receber a lista de comandos por texto" },
                ],
              },
            ],
          },
        },
      }
      : {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: message.sender,
        type: "text",
        text: { preview_url: false, body: response.responseText },
      };
    let sendResponse: Response;
    try {
      sendResponse = await fetch(
        `https://graph.facebook.com/v27.0/${encodeURIComponent(config.phone_number_id)}/messages`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(outboundPayload),
        },
      );
    } catch {
      console.error("Could not send Meta WhatsApp reply", "network_error");
      return jsonResponse({ error: "reply_delivery_failed" }, 502);
    }
    if (!sendResponse.ok) {
      const graphError = await sendResponse.json().catch(() => null);
      console.error("Meta WhatsApp reply failed", sendResponse.status, isRecord(graphError) && isRecord(graphError.error) ? graphError.error.code : "graph_api_error");
      return jsonResponse({ error: "reply_delivery_failed" }, 502);
    }
  }
  return jsonResponse({ received: true });
});
