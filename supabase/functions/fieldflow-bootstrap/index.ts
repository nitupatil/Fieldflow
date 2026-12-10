import { createClient } from "npm:@supabase/supabase-js@2.95.3";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-bootstrap-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
const json = (body: unknown, status=200) => new Response(JSON.stringify(body), { status, headers: cors });
const secret = (name: string, key="default") => {
  const raw = Deno.env.get(name) || "";
  try { return JSON.parse(raw)[key] || raw; } catch { return raw; }
};
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const bootstrapToken = Deno.env.get("FIELDFLOW_BOOTSTRAP_TOKEN") || "";
  if (bootstrapToken.length < 32) return json({ error: "First-admin bootstrap is not configured. Set FIELDFLOW_BOOTSTRAP_TOKEN in Supabase Edge Function secrets." }, 503);
  const supplied = req.headers.get("x-bootstrap-token") || "";
  if (supplied.length !== bootstrapToken.length || supplied !== bootstrapToken) return json({ error: "Invalid bootstrap code." }, 401);
  const authorization = req.headers.get("Authorization") || "";
  const accessToken = authorization.replace(/^Bearer\s+/i, "");
  if (!accessToken) return json({ error: "Sign in with Supabase Auth first." }, 401);
  const url = Deno.env.get("SUPABASE_URL") || "";
  const publishable = secret("SUPABASE_PUBLISHABLE_KEYS") || Deno.env.get("SUPABASE_ANON_KEY") || "";
  const service = secret("SUPABASE_SECRET_KEYS") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !publishable || !service) return json({ error: "Supabase server configuration is incomplete." }, 500);
  try {
    const verifier = createClient(url, publishable, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await verifier.auth.getUser(accessToken);
    if (error || !data.user || data.user.is_anonymous) return json({ error: "Valid Supabase user session required." }, 401);
    const body = await req.json().catch(() => ({}));
    const fullName = String(body.full_name || data.user.user_metadata?.full_name || "").trim();
    if (fullName.length < 2 || fullName.length > 120) return json({ error: "Enter your full name (2–120 characters)." }, 400);
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: result, error: rpcError } = await admin.rpc("bootstrap_first_fieldflow_admin", {
      p_user_id: data.user.id,
      p_full_name: fullName
    });
    if (rpcError) {
      const already = /already been bootstrapped/i.test(rpcError.message);
      return json({ error: already ? "Fieldflow already has an administrator. Ask an existing admin to add your account." : "Could not provision the first administrator." }, already ? 409 : 400);
    }
    return json({ ok: true, member: result });
  } catch (error) {
    console.error("fieldflow-bootstrap failed", error);
    return json({ error: "First-admin setup failed. Check Supabase function logs." }, 500);
  }
});