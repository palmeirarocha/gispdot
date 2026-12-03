import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

Deno.serve(async (request) => {
  if (request.method !== "POST") {
    return jsonResponse({ error: "method_not_allowed" }, 405);
  }
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    console.error("cleanup-punch-selfies is missing Supabase server configuration");
    return jsonResponse({ error: "server_not_configured" }, 500);
  }
  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: claimed, error: claimError } = await serviceClient.rpc("claim_punch_selfie_cleanup");
  if (claimError) {
    console.error("Could not claim selfie cleanup run", claimError.code);
    return jsonResponse({ error: "cleanup_claim_failed" }, 500);
  }
  if (claimed !== true) return jsonResponse({ cleaned: false });

  let deletedCount = 0;
  for (let batchNumber = 0; batchNumber < 50; batchNumber += 1) {
    const { data: rows, error: listError } = await serviceClient.from("punch_selfies")
      .select("id,object_name")
      .lte("expires_at", new Date().toISOString())
      .order("expires_at")
      .limit(1000);
    if (listError) {
      console.error("Could not list expired selfie records", listError.code);
      return jsonResponse({ error: "cleanup_list_failed" }, 500);
    }
    if (!rows?.length) return jsonResponse({ cleaned: true, deleted: deletedCount });

    const { error: removeError } = await serviceClient.storage.from("punch-selfies")
      .remove(rows.map((row) => row.object_name));
    if (removeError) {
      console.error("Could not remove expired selfie files", removeError.message);
      return jsonResponse({ error: "cleanup_delete_failed" }, 500);
    }
    const { error: metadataError } = await serviceClient.from("punch_selfies")
      .delete()
      .in("id", rows.map((row) => row.id));
    if (metadataError) {
      console.error("Could not remove expired selfie metadata", metadataError.code);
      return jsonResponse({ error: "cleanup_metadata_failed" }, 500);
    }
    deletedCount += rows.length;
    if (rows.length < 1000) return jsonResponse({ cleaned: true, deleted: deletedCount });
  }
  console.warn("Selfie cleanup reached the per-run batch limit", deletedCount);
  return jsonResponse({ cleaned: true, deleted: deletedCount, remaining: true });
});
