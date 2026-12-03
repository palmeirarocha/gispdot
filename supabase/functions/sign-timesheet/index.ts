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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

Deno.serve(async (request) => {
  const allowedOrigins = new Set<string>();
  const appUrl = Deno.env.get("GISP_DOT_APP_URL");
  if (appUrl) {
    try {
      allowedOrigins.add(new URL(appUrl).origin);
    } catch {
      console.error("GISP_DOT_APP_URL is invalid");
    }
  }
  for (const value of (Deno.env.get("GISP_DOT_ALLOWED_ORIGINS") ?? "").split(",")) {
    try {
      if (value.trim()) allowedOrigins.add(new URL(value.trim()).origin);
    } catch {
      if (value.trim()) console.error("Ignoring an invalid GISP_DOT_ALLOWED_ORIGINS entry");
    }
  }

  const requestOrigin = request.headers.get("Origin");
  const corsOrigin = requestOrigin && allowedOrigins.has(requestOrigin)
    ? requestOrigin
    : [...allowedOrigins][0] ?? "null";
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
    return jsonResponse({ error: "method_not_allowed" }, 405, corsOrigin);
  }
  if (requestOrigin && !allowedOrigins.has(requestOrigin)) {
    return jsonResponse({ error: "origin_not_allowed" }, 403, corsOrigin);
  }

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return jsonResponse({ error: "authentication_required" }, 401, corsOrigin);
  }
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    console.error("sign-timesheet is missing required Supabase configuration");
    return jsonResponse({ error: "server_not_configured" }, 500, corsOrigin);
  }

  const accessToken = authorization.slice("Bearer ".length);
  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await authClient.auth.getUser(accessToken);
  if (userError || !userData.user) {
    return jsonResponse({ error: "invalid_session" }, 401, corsOrigin);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "invalid_json" }, 400, corsOrigin);
  }
  if (!isRecord(body)
    || typeof body.member_id !== "string"
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.member_id)
    || typeof body.month_start !== "string"
    || !/^\d{4}-\d{2}-01$/.test(body.month_start)
    || typeof body.expected_fingerprint !== "string"
    || !/^[0-9a-f]{64}$/.test(body.expected_fingerprint)) {
    return jsonResponse({ error: "invalid_signature_request" }, 400, corsOrigin);
  }

  const locationStatus = body.location_status;
  const validLocationStatuses = ["captured", "denied", "unavailable", "not_requested"];
  const latitude = body.latitude;
  const longitude = body.longitude;
  const accuracy = body.accuracy_meters;
  if (!validLocationStatuses.includes(String(locationStatus))
    || (locationStatus === "captured"
      && (typeof latitude !== "number" || !Number.isFinite(latitude) || latitude < -90 || latitude > 90
        || typeof longitude !== "number" || !Number.isFinite(longitude) || longitude < -180 || longitude > 180
        || typeof accuracy !== "number" || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 100000))
    || (locationStatus !== "captured" && (latitude !== null || longitude !== null || accuracy !== null))) {
    return jsonResponse({ error: "invalid_location_evidence" }, 400, corsOrigin);
  }

  const forwardedIp = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || request.headers.get("x-real-ip")?.trim()
    || null;
  const userAgent = (request.headers.get("user-agent") ?? "").slice(0, 512) || null;
  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: signatureId, error: signatureError } = await serviceClient.rpc(
    "acknowledge_monthly_timesheet_with_evidence",
    {
      p_member_id: body.member_id,
      p_month_start: body.month_start,
      p_expected_fingerprint: body.expected_fingerprint,
      p_signed_by: userData.user.id,
      p_capture_ip: forwardedIp,
      p_user_agent: userAgent,
      p_location_status: locationStatus,
      p_latitude: locationStatus === "captured" ? latitude : null,
      p_longitude: locationStatus === "captured" ? longitude : null,
      p_accuracy_meters: locationStatus === "captured" ? accuracy : null,
    },
  );
  if (signatureError) {
    console.error("Could not record monthly timesheet signature", signatureError.code);
    const message = signatureError.message.includes("timesheet_month_not_closed")
      ? "O aceite só fica disponível após o encerramento do mês."
      : signatureError.message.includes("timesheet_has_pending")
        ? "Resolva as propostas pendentes antes de assinar o espelho."
        : signatureError.message.includes("timesheet_changed_refresh")
          ? "O espelho mudou. Atualize a página e revise a versão atual antes de assinar."
          : signatureError.message.includes("only_the_employee_can_sign")
            ? "Somente o próprio colaborador pode assinar o espelho."
            : "Não foi possível registrar a assinatura. Atualize o espelho e tente novamente.";
    return jsonResponse({
      error: "signature_record_failed",
      message,
    }, 400, corsOrigin);
  }
  return jsonResponse({ signature_id: signatureId }, 200, corsOrigin);
});
