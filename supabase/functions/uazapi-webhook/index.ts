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

function isNonDirectJid(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const trimmed = value.trim().toLowerCase();
  return trimmed.endsWith("@g.us") || trimmed.endsWith("@newsletter") || trimmed.endsWith("@broadcast");
}

function phoneNumber(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.includes("@")) {
    const [userPart, domainPart, ...extra] = trimmed.split("@");
    if (!userPart || !domainPart || extra.length > 0) return null;
    const domain = domainPart.toLowerCase();
    if (domain !== "s.whatsapp.net" && domain !== "c.us") return null;
    const digits = userPart.split(":", 1)[0].replace(/\D/g, "");
    return /^[0-9]{10,15}$/.test(digits) ? digits : null;
  }
  const digits = trimmed.split(":", 1)[0].replace(/\D/g, "");
  return /^[0-9]{10,15}$/.test(digits) ? digits : null;
}

function lidIdentifier(value: unknown): { jid: string; digits: string | null } | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed.includes("@")) return null;
  const [userPart, domainPart, ...extra] = trimmed.split("@");
  if (!userPart || !domainPart || extra.length > 0 || domainPart.toLowerCase() !== "lid") return null;
  const user = userPart.split(":", 1)[0].trim();
  if (!/^[a-zA-Z0-9._-]{1,64}$/.test(user)) return null;
  return {
    jid: `${user}@lid`,
    digits: /^[0-9]{10,15}$/.test(user) ? user : null,
  };
}

function directChatJid(value: unknown): string | null {
  if (typeof value !== "string" || !value.includes("@")) return null;
  const phone = phoneNumber(value);
  if (phone) return `${phone}@s.whatsapp.net`;
  return lidIdentifier(value)?.jid ?? null;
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

  const chat = isRecord(body.chat) ? body.chat : null;
  const message = isRecord(body.data) ? body.data
    : isRecord(body.message) ? body.message
      : body;
  if (
    message.fromMe === true
    || message.wasSentByApi === true
    || message.isGroup === true
    || chat?.wa_isGroup === true
    || isNonDirectJid(message.chatid)
    || isNonDirectJid(chat?.wa_chatid)
    || message.messageType === "ReactionMessage"
    || (typeof message.reaction === "string" && message.reaction.trim().length > 0)
  ) {
    return jsonResponse({ received: true });
  }

  const lid = lidIdentifier(message.sender_lid)
    ?? lidIdentifier(message.sender)
    ?? lidIdentifier(message.chatid)
    ?? lidIdentifier(chat?.wa_chatlid)
    ?? lidIdentifier(chat?.wa_chatid)
    ?? lidIdentifier(body.sender_lid)
    ?? lidIdentifier(body.chatlid);
  const jidPhone = phoneNumber(message.sender_pn)
    ?? phoneNumber(message.chatid)
    ?? phoneNumber(message.sender)
    ?? phoneNumber(chat?.wa_chatid)
    ?? phoneNumber(body.sender_pn)
    ?? phoneNumber(body.chatid);
  const rawChatPhone = phoneNumber(chat?.phone);
  const senderPhone = jidPhone
    ?? (rawChatPhone && rawChatPhone !== lid?.digits ? rawChatPhone : null);
  const sender = senderPhone ?? lid?.digits ?? null;

  const replyCandidates = [
    directChatJid(message.chatid),
    directChatJid(chat?.wa_chatid),
    senderPhone ? `${senderPhone}@s.whatsapp.net` : null,
    lid?.jid ?? null,
    directChatJid(message.sender_pn),
    directChatJid(message.sender),
  ];
  const replyTargets = [...new Set(replyCandidates.filter((item): item is string => Boolean(item)))];

  const messageId = typeof message.messageid === "string" ? message.messageid
    : typeof message.id === "string" ? message.id : "";
  const receivedToken = typeof body.token === "string" ? body.token : "";
  const text = messageText(message);
  if (!sender || !messageId || !receivedToken || replyTargets.length === 0) {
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

  if (senderPhone && lid?.digits && senderPhone !== lid.digits) {
    const { data: existingPhoneLink, error: phoneLookupError } = await adminClient
      .from("whatsapp_member_links")
      .select("id")
      .eq("phone_number", senderPhone)
      .is("revoked_at", null)
      .maybeSingle();
    if (!phoneLookupError && !existingPhoneLink) {
      const { error: healError } = await adminClient
        .from("whatsapp_member_links")
        .update({ phone_number: senderPhone })
        .eq("phone_number", lid.digits)
        .is("revoked_at", null);
      if (healError) {
        console.error("Could not migrate LID WhatsApp link to phone number", healError.code);
      }
    }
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

  const baseUrl = typeof integration.base_url === "string" ? integration.base_url.trim() : "";
  if (!baseUrl) {
    console.error("Uazapi base_url is missing");
    return jsonResponse({ error: "configuration_read_failed" }, 500);
  }

  let sendEndpoint: URL;
  try {
    sendEndpoint = new URL("send/text", `${baseUrl.replace(/\/+$/, "")}/`);
  } catch {
    console.error("Invalid Uazapi base_url");
    return jsonResponse({ error: "configuration_read_failed" }, 500);
  }

  for (let index = 0; index < replyTargets.length; index += 1) {
    const target = replyTargets[index];
    let sendResponse: Response;
    try {
      sendResponse = await fetch(sendEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", token: instanceToken },
        body: JSON.stringify({ number: target, text: responseText }),
      });
    } catch {
      console.error("Could not send Uazapi reply", "network_error");
      return jsonResponse({ error: "reply_delivery_failed" }, 502);
    }
    if (sendResponse.ok) {
      return jsonResponse({ received: true });
    }
    const errorPayload = await sendResponse.json().catch(() => null);
    const errorKey = isRecord(errorPayload) && typeof errorPayload.error_key === "string"
      ? errorPayload.error_key
      : isRecord(errorPayload) && typeof errorPayload.error === "string"
        ? errorPayload.error.slice(0, 120)
        : "unknown_uazapi_error";
    console.error("Uazapi reply failed", sendResponse.status, errorKey);

    const canRetryAlternateTarget = index + 1 < replyTargets.length
      && (sendResponse.status === 400 || sendResponse.status === 404 || sendResponse.status === 422 || sendResponse.status >= 500);
    if (!canRetryAlternateTarget) {
      return jsonResponse({ error: "reply_delivery_failed" }, 502);
    }
  }
  return jsonResponse({ error: "reply_delivery_failed" }, 502);
});
