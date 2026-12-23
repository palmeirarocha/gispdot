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
  if (typeof message.text === "string" && message.text.trim()) return message.text;
  const content = message.content;
  if (typeof content === "string" && content.trim()) return content;
  if (isRecord(content)) {
    for (const key of ["text", "conversation", "caption", "selectedDisplayText", "title"]) {
      if (typeof content[key] === "string" && (content[key] as string).trim()) {
        return content[key] as string;
      }
    }
    if (isRecord(content.extendedTextMessage) && typeof content.extendedTextMessage.text === "string") {
      return content.extendedTextMessage.text;
    }
    if (isRecord(content.listResponseMessage) && typeof content.listResponseMessage.title === "string") {
      return content.listResponseMessage.title;
    }
    if (isRecord(content.buttonsResponseMessage) && typeof content.buttonsResponseMessage.selectedDisplayText === "string") {
      return content.buttonsResponseMessage.selectedDisplayText;
    }
    if (isRecord(content.templateButtonReplyMessage) && typeof content.templateButtonReplyMessage.selectedDisplayText === "string") {
      return content.templateButtonReplyMessage.selectedDisplayText;
    }
  }
  return "";
}

function interactiveSelectionCandidates(message: JsonRecord): string[] {
  const candidates: string[] = [];
  const push = (value: unknown) => {
    if (typeof value === "string" && value.trim()) candidates.push(value.trim());
  };

  push(message.buttonOrListid);
  push(message.vote);

  const content = isRecord(message.content) ? message.content : null;
  if (content) {
    push(content.selectedID);
    push(content.selectedId);
    push(content.selectedButtonID);
    push(content.selectedButtonId);
    push(content.selectedRowID);
    push(content.selectedRowId);

    if (isRecord(content.singleSelectReply)) {
      push(content.singleSelectReply.selectedRowID);
      push(content.singleSelectReply.selectedRowId);
    }
    if (isRecord(content.listResponseMessage)) {
      const listMsg = content.listResponseMessage;
      if (isRecord(listMsg.singleSelectReply)) {
        push(listMsg.singleSelectReply.selectedRowId);
        push(listMsg.singleSelectReply.selectedRowID);
      }
      push(listMsg.title);
    }
    if (isRecord(content.buttonsResponseMessage)) {
      push(content.buttonsResponseMessage.selectedButtonId);
      push(content.buttonsResponseMessage.selectedButtonID);
      push(content.buttonsResponseMessage.selectedDisplayText);
    }
    if (isRecord(content.templateButtonReplyMessage)) {
      push(content.templateButtonReplyMessage.selectedId);
      push(content.templateButtonReplyMessage.selectedID);
      push(content.templateButtonReplyMessage.selectedDisplayText);
    }
    const nativeFlow = isRecord(content.interactiveResponseMessage) && isRecord(content.interactiveResponseMessage.nativeFlowResponseMessage)
      ? content.interactiveResponseMessage.nativeFlowResponseMessage
      : isRecord(content.nativeFlowResponseMessage)
        ? content.nativeFlowResponseMessage
        : null;
    if (nativeFlow && typeof nativeFlow.paramsJson === "string") {
      try {
        const parsed: unknown = JSON.parse(nativeFlow.paramsJson);
        if (isRecord(parsed)) {
          push(parsed.id);
          push(parsed.display_text);
        }
      } catch {
        // Ignore non-JSON paramsJson
      }
    }
  }
  return candidates;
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

const PUNCH_LIST_CHOICES = [
  "[Jornada normal]",
  "Entrada|ENTRADA|Iniciar a jornada de trabalho",
  "Intervalo|INTERVALO|Iniciar pausa para intervalo",
  "Retorno|RETORNO|Voltar do intervalo",
  "Saída|SAIDA|Encerrar o turno normal",
  "[Horas extras]",
  "Iniciar HE|INICIAR HE|Iniciar bloco separado de horas extras",
  "Fim HE|FIM HE|Encerrar bloco de horas extras",
  "[Ajuda]",
  "Ajuda em texto|AJUDA|Receber a lista de comandos por texto",
];

const TEXT_HELP_FALLBACK =
  "Comandos de ponto:\nPONTO — abrir menu interativo de opções\nENTRADA — iniciar uma jornada\nINTERVALO — iniciar intervalo\nRETORNO — voltar do intervalo\nSAÍDA — encerrar o turno normal\nINICIAR HE — iniciar horas extras após a saída\nFIM HE — encerrar as horas extras\nAJUDA — listar estas opções por texto";

function parseCommand(value: string): { action: string; linkCode: string | null } {
  const command = normalizeText(value);
  if (!command) return { action: "unknown", linkCode: null };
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

function parseIncomingMessage(message: JsonRecord): { action: string; linkCode: string | null } {
  for (const candidate of interactiveSelectionCandidates(message)) {
    const parsed = parseCommand(candidate);
    if (parsed.action !== "unknown") return parsed;
  }
  return parseCommand(messageText(message));
}

function quickReplyButtonsFor(action: string, responseText: string): string[] | null {
  if (action === "help" || action === "menu") return null;
  if (
    responseText.startsWith("Muitas mensagens")
    || responseText.startsWith("Número ainda não vinculado")
    || responseText.startsWith("Código inválido")
    || responseText.startsWith("Este número já está vinculado")
    || responseText.startsWith("Não foi possível concluir")
    || responseText.includes("suspenso")
    || responseText.includes("não está ativo")
  ) {
    return null;
  }
  if (action === "link" && responseText.startsWith("Número vinculado com sucesso")) {
    return ["Entrada|ENTRADA", "Menu de ponto|PONTO", "Ajuda em texto|AJUDA"];
  }
  if (action === "entry" && responseText.startsWith("Entrada registrada")) {
    return ["Intervalo|INTERVALO", "Saída|SAIDA", "Menu de ponto|PONTO"];
  }
  if (action === "break_start" && responseText.startsWith("Início do intervalo")) {
    return ["Retorno|RETORNO", "Menu de ponto|PONTO"];
  }
  if (action === "break_end" && responseText.startsWith("Retorno do intervalo")) {
    return ["Saída|SAIDA", "Intervalo|INTERVALO", "Menu de ponto|PONTO"];
  }
  if (action === "exit" && responseText.startsWith("Saída registrada")) {
    return ["Iniciar HE|INICIAR HE", "Menu de ponto|PONTO"];
  }
  if (action === "overtime_start" && responseText.startsWith("Início das horas extras")) {
    return ["Encerrar HE|FIM HE", "Menu de ponto|PONTO"];
  }
  if (action === "overtime_end" && responseText.startsWith("Saída das horas extras")) {
    return ["Menu de ponto|PONTO", "Ajuda em texto|AJUDA"];
  }
  return ["Menu de ponto|PONTO", "Ajuda em texto|AJUDA"];
}

async function logUazapiFailure(label: string, response: Response): Promise<void> {
  const errorPayload = await response.json().catch(() => null);
  const errorKey = isRecord(errorPayload) && typeof errorPayload.error_key === "string"
    ? errorPayload.error_key
    : isRecord(errorPayload) && typeof errorPayload.error === "string"
      ? errorPayload.error.slice(0, 120)
      : "unknown_uazapi_error";
  console.error(label, response.status, errorKey);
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

  const { action, linkCode } = parseIncomingMessage(message);
  const { data: result, error: processError } = (
    action === "overtime_start" || action === "overtime_end" || action === "help" || action === "menu" || action === "unknown"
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

  let sendTextEndpoint: URL;
  let sendMenuEndpoint: URL;
  try {
    const normalizedBase = `${baseUrl.replace(/\/+$/, "")}/`;
    sendTextEndpoint = new URL("send/text", normalizedBase);
    sendMenuEndpoint = new URL("send/menu", normalizedBase);
  } catch {
    console.error("Invalid Uazapi base_url");
    return jsonResponse({ error: "configuration_read_failed" }, 500);
  }

  const sendInteractiveList = action === "menu" && isRecord(result) && result.linked === true;
  const quickButtons = sendInteractiveList ? null : quickReplyButtonsFor(action, responseText);
  const plainFallbackText = sendInteractiveList
    ? `${responseText}\n\n${TEXT_HELP_FALLBACK}`
    : responseText;

  for (let index = 0; index < replyTargets.length; index += 1) {
    const target = replyTargets[index];
    if (sendInteractiveList || quickButtons) {
      const menuPayload = sendInteractiveList
        ? {
          number: target,
          type: "list",
          text: responseText,
          listButton: "Opções de ponto",
          footerText: "GISP Dot · Ponto via WhatsApp",
          choices: PUNCH_LIST_CHOICES,
        }
        : {
          number: target,
          type: "button",
          text: responseText,
          footerText: "GISP Dot · Ponto via WhatsApp",
          choices: quickButtons,
        };
      try {
        const menuResponse = await fetch(sendMenuEndpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json", token: instanceToken },
          body: JSON.stringify(menuPayload),
        });
        if (menuResponse.ok) {
          return jsonResponse({ received: true });
        }
        await logUazapiFailure("Uazapi interactive menu failed, falling back to text", menuResponse);
        if (menuResponse.status === 401 || menuResponse.status === 403 || menuResponse.status === 429) {
          return jsonResponse({ error: "reply_delivery_failed" }, 502);
        }
      } catch {
        console.error("Could not send Uazapi interactive menu, falling back to text", "network_error");
      }
    }

    let sendResponse: Response;
    try {
      sendResponse = await fetch(sendTextEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", token: instanceToken },
        body: JSON.stringify({ number: target, text: plainFallbackText }),
      });
    } catch {
      console.error("Could not send Uazapi reply", "network_error");
      return jsonResponse({ error: "reply_delivery_failed" }, 502);
    }
    if (sendResponse.ok) {
      return jsonResponse({ received: true });
    }
    await logUazapiFailure("Uazapi reply failed", sendResponse);

    const canRetryAlternateTarget = index + 1 < replyTargets.length
      && (sendResponse.status === 400 || sendResponse.status === 404 || sendResponse.status === 422 || sendResponse.status >= 500);
    if (!canRetryAlternateTarget) {
      return jsonResponse({ error: "reply_delivery_failed" }, 502);
    }
  }
  return jsonResponse({ error: "reply_delivery_failed" }, 502);
});
