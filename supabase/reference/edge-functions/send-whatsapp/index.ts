const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-test-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

function config() {
  const token = Deno.env.get("WHATSAPP_ACCESS_TOKEN") || "";
  const phoneId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") || "1453366927864565";
  const version = Deno.env.get("WHATSAPP_GRAPH_VERSION") || "v26.0";
  const testKey = Deno.env.get("WHATSAPP_TEST_KEY") || "";
  const allowedRecipient = (Deno.env.get("WHATSAPP_TEST_RECIPIENT") || "+919067505161").replace(/\D/g, "");
  if (!token || token === "REPLACE_WITH_META_SYSTEM_USER_TOKEN" || !phoneId || !testKey || !allowedRecipient) return null;
  if (!/^v\d+\.\d+$/.test(version)) return null;
  return { token, phoneId, version, testKey, allowedRecipient };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  try {
    const cfg = config();
    if (!cfg) return json({ error: "Supabase WhatsApp secrets are incomplete. Configure WHATSAPP_ACCESS_TOKEN and WHATSAPP_TEST_KEY in Edge Function Secrets." }, 503);
    const suppliedKey = req.headers.get("x-test-key") || "";
    if (suppliedKey.length < 20 || suppliedKey !== cfg.testKey) return json({ error: "Invalid test access key." }, 401);
    const body = await req.json();
    const to = String(body.to || "").replace(/[\s()+-]/g, "");
    const message = String(body.message || "").trim();
    if (!/^\d{8,15}$/.test(to)) return json({ error: "Enter a valid international mobile number with country code." }, 400);
    if (to !== cfg.allowedRecipient) return json({ error: "For this no-login test, only the approved test recipient is allowed." }, 403);
    if (!message || message.length > 4096) return json({ error: "Message must contain 1–4096 characters." }, 400);
    const response = await fetch(`https://graph.facebook.com/${cfg.version}/${cfg.phoneId}/messages`, {
      method: "POST",
      headers: { "Authorization": `Bearer ${cfg.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to, type: "text", text: { preview_url: false, body: message } }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error("WhatsApp Cloud API error", response.status, data?.error?.code || "unknown");
      return json({ error: data?.error?.message || "WhatsApp API request failed.", code: data?.error?.code || null }, response.status);
    }
    return json({ ok: true, message_id: data?.messages?.[0]?.id || null, status: "accepted_by_meta" });
  } catch (error) {
    console.error("send-whatsapp failed", error);
    return json({ error: "Invalid request or message could not be sent." }, 400);
  }
});