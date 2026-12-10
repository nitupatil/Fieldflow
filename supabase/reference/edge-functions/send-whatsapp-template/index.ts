
import { createClient } from "npm:@supabase/supabase-js@2.95.3";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

function getPublishableKey(): string {
  const raw = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  if (raw) { try { return JSON.parse(raw).default || ""; } catch { /* legacy fallback */ } }
  return Deno.env.get("SUPABASE_ANON_KEY") || "";
}

async function requireAllowedUser(req: Request): Promise<{ id: string } | Response> {
  const auth = req.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Sign-in required." }, 401);

  const url = Deno.env.get("SUPABASE_URL") || "";
  const key = getPublishableKey();
  if (!url || !key) return json({ error: "Supabase Auth configuration is missing." }, 500);

  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user || data.user.is_anonymous) return json({ error: "Invalid or expired session." }, 401);

  const allowlist = (Deno.env.get("WHATSAPP_ALLOWED_USER_IDS") || "")
    .split(",").map((v) => v.trim()).filter(Boolean);
  if (!allowlist.length) return json({ error: "WhatsApp sending is disabled until WHATSAPP_ALLOWED_USER_IDS is configured." }, 503);
  if (!allowlist.includes(data.user.id)) return json({ error: "You are not authorized to send WhatsApp messages." }, 403);
  return { id: data.user.id };
}

function config() {
  const token = Deno.env.get("WHATSAPP_ACCESS_TOKEN") || "";
  const phoneId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") || "";
  const version = Deno.env.get("WHATSAPP_GRAPH_VERSION") || "v26.0";
  if (!token || token === "REPLACE_WITH_META_SYSTEM_USER_TOKEN" ||
      !phoneId || phoneId === "REPLACE_WITH_WHATSAPP_PHONE_NUMBER_ID") return null;
  if (!/^v\d+\.\d+$/.test(version)) return null;
  return { token, phoneId, version };
}

async function sendToMeta(payload: Record<string, unknown>) {
  const cfg = config();
  if (!cfg) return { response: json({ error: "WhatsApp is not configured. Add the required Edge Function secrets first." }, 503) };
  const response = await fetch(`https://graph.facebook.com/${cfg.version}/${cfg.phoneId}/messages`, {
    method: "POST",
    headers: { "Authorization": `Bearer ${cfg.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", ...payload }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error("WhatsApp Cloud API error", response.status, result?.error?.code || "unknown");
    return { response: json({ error: result?.error?.message || "WhatsApp API request failed.", code: result?.error?.code || null }, response.status >= 400 && response.status < 600 ? response.status : 502) };
  }
  return { response: json({ ok: true, message_id: result?.messages?.[0]?.id || null, status: "accepted_by_meta" }) };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  try {
    const user = await requireAllowedUser(req);
    if (user instanceof Response) return user;
    const body = await req.json();
    const to = String(body.to || "").replace(/[\s()+-]/g, "");
    const name = String(body.template_name || "").trim();
    const language = String(body.language || "en_US").trim();
    if (!/^\d{8,15}$/.test(to)) return json({ error: "Recipient must be an international phone number with country code, digits only." }, 400);
    if (!/^[a-z0-9_]{1,128}$/i.test(name)) return json({ error: "A valid approved template_name is required." }, 400);
    if (!/^[a-z]{2}_[A-Z]{2}$/.test(language)) return json({ error: "Language must use a locale such as en_US or mr_IN." }, 400);
    const template: Record<string, unknown> = { name, language: { code: language } };
    if (Array.isArray(body.components)) template.components = body.components;
    return (await sendToMeta({ to, type: "template", template })).response;
  } catch (error) {
    console.error("send-whatsapp-template failed", error);
    return json({ error: "Invalid request or template could not be sent." }, 400);
  }
});
