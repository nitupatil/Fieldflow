import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const secret = (name: string, key = "default") => {
  const raw = Deno.env.get(name) || "";
  try { return JSON.parse(raw)[key] || raw; } catch { return raw; }
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL") || "";
  const serviceKey = secret("SUPABASE_SECRET_KEYS") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !serviceKey) return json({ error: "Storefront service is not configured." }, 500);

  try {
    const body = await req.json();
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

    if (body.action === "products") {
      const { data, error } = await admin.from("aquanic_products")
        .select("sku,name,size_ltr,ground_price,first_floor_price,extra_floor_fee,above_ground_lift_price,no_lift_above_first_floor_fee,image_url")
        .eq("active", true).order("sort_order");
      if (error) throw error;
      return json({ products: data || [] });
    }


    if (body.action === "validate-link") {
      const token=String(body.token||"");
      if(!/^[a-f0-9]{64}$/i.test(token)) return json({error:"Invalid WhatsApp link."},400);
      const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));
      const hash=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");
      const {data,error}=await admin.from("aquanic_form_tokens").select("whatsapp_number").eq("token_hash",hash).eq("purpose","storefront").gt("expires_at",new Date().toISOString()).is("used_at",null).maybeSingle();
      if(error) throw error;
      if(!data) return json({error:"This WhatsApp link has expired. Send HI to Aquanic on WhatsApp to get a new one."},401);
      return json({ok:true,whatsapp_number:data.whatsapp_number});
    }

    if (body.action === "create-order") {
      const payload = body.order || {};
      if (!Array.isArray(payload.items) || payload.items.length > 5) return json({ error: "Choose valid products." }, 400);
      const token=String(payload.link_token||"");
      let tokenRow:any=null;
      if(token){
        if(!/^[a-f0-9]{64}$/i.test(token)) return json({error:"Invalid WhatsApp link."},400);
        const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));
        const hash=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");
        const {data,error:tokenError}=await admin.from("aquanic_form_tokens").select("id,whatsapp_number").eq("token_hash",hash).eq("purpose","storefront").gt("expires_at",new Date().toISOString()).is("used_at",null).maybeSingle();
        if(tokenError) throw tokenError;
        if(!data) return json({error:"This WhatsApp link has expired. Send HI to Aquanic to get a new one."},401);
        tokenRow=data;
        payload.whatsapp_number=data.whatsapp_number;
        payload.source="whatsapp";
      }
      const { data, error } = await admin.rpc("create_aquanic_store_order", { payload });
      if (error) return json({ error: error.message || "Could not place your order." }, 400);
      if(tokenRow) await admin.from("aquanic_form_tokens").update({used_at:new Date().toISOString()}).eq("id",tokenRow.id);
      return json(data, 201);
    }

    return json({ error: "Unknown storefront action." }, 400);
  } catch (error) {
    console.error("aquanic-storefront:", error);
    return json({ error: error instanceof Error ? error.message : "Storefront request failed." }, 500);
  }
});