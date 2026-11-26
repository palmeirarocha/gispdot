import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (request.method !== "POST") {
    return jsonResponse({ error: "method_not_allowed" }, 405);
  }

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return jsonResponse({ error: "authentication_required" }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const appBaseUrl = Deno.env.get("GISP_DOT_APP_URL");
  if (!supabaseUrl || !anonKey || !serviceRoleKey || !appBaseUrl) {
    console.error("invite-member is missing required server configuration");
    return jsonResponse({ error: "server_not_configured" }, 500);
  }

  const token = authorization.slice("Bearer ".length);
  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await callerClient.auth.getUser(token);
  if (userError || !userData.user) {
    return jsonResponse({ error: "invalid_session" }, 401);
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
    return jsonResponse({ error: "invalid_json" }, 400);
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
    return jsonResponse({ error: "invalid_invitation_details" }, 400);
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
    return jsonResponse({ error: "permission_check_failed" }, 500);
  }
  if (!adminMembership) {
    return jsonResponse({ error: "admin_membership_required" }, 403);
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
    return jsonResponse({ error: "schedule_check_failed" }, 500);
  }
  if (scheduleId && !schedule) {
    return jsonResponse({ error: "schedule_not_found" }, 400);
  }

  const { data: invitation, error: inviteError } = await adminClient.auth.admin.inviteUserByEmail(
    email,
    { data: { full_name: fullName, gisp_password_setup: true }, redirectTo: appBaseUrl },
  );
  if (inviteError) {
    console.error("Could not send employee invitation", inviteError);
    return jsonResponse({ error: "invitation_failed", message: inviteError.message }, 400);
  }

  const { error: insertError } = await adminClient.from("company_members").insert({
    company_id: companyId,
    user_id: invitation.user.id,
    full_name: fullName,
    email,
    role: "employee",
    status: "invited",
    schedule_id: scheduleId,
  });
  if (insertError) {
    console.error("Invitation sent but company membership could not be created", insertError);
    return jsonResponse({ error: "membership_creation_failed" }, 500);
  }

  return jsonResponse({ invited: true });
});
