import { createClient } from "npm:@supabase/supabase-js@2.95.3";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-internal-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
const secret=(name:string,key="default")=>{const raw=Deno.env.get(name)||"";try{return JSON.parse(raw)[key]||raw}catch{return raw}};
function resolveTemplate(value:any,payload:Record<string,unknown>):any{
 if(typeof value==="string")return value.replace(/\{\{([a-z0-9_]+)\}\}/gi,(_m,k)=>String(payload[k]??""));
 if(Array.isArray(value))return value.map(v=>resolveTemplate(v,payload));
 if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,resolveTemplate(v,payload)]));
 return value;
}
function phone(value:string|null){return String(value||"").replace(/\D/g,"")}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const supplied=req.headers.get("x-internal-secret")||"";
 const url=Deno.env.get("SUPABASE_URL")||"";
 const service=secret("SUPABASE_SECRET_KEYS")||Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 const token=Deno.env.get("WHATSAPP_ACCESS_TOKEN")||"";
 const phoneId=Deno.env.get("WHATSAPP_PHONE_NUMBER_ID")||"";
 const version=Deno.env.get("WHATSAPP_GRAPH_VERSION")||"v26.0";
 if(!url||!service||!token||!phoneId)return json({error:"Supabase or WhatsApp server secrets are not configured"},503);
 const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 try{
  const {data:expected,error:secretError}=await db.rpc("get_fieldflow_worker_secret");
  if(secretError||typeof expected!=="string"||expected.length<32||supplied.length!==expected.length||supplied!==expected)return json({error:"Not authorised"},401);
  const {data:rows,error:claimError}=await db.rpc("claim_fieldflow_whatsapp_outbox",{p_limit:25});
  if(claimError)throw claimError;
  let sent=0,waiting=0,failed=0;
  for(const row of rows||[]){
   try{
    const {data:rule,error:ruleError}=await db.from("fieldflow_whatsapp_rules").select("template_name,language_code,components").eq("event_key",row.event_key).eq("active",true).maybeSingle();
    if(ruleError)throw ruleError;
    if(!rule){await db.from("fieldflow_whatsapp_outbox").update({status:"needs_template",locked_at:null,last_error:"No active approved WhatsApp template configured for event: "+row.event_key}).eq("id",row.id);waiting++;continue;}
    const to=phone(row.recipient_phone);
    if(!/^\d{8,15}$/.test(to)){await db.from("fieldflow_whatsapp_outbox").update({status:"needs_template",locked_at:null,last_error:"Customer WhatsApp number is missing or invalid"}).eq("id",row.id);waiting++;continue;}
    const template={name:rule.template_name,language:{code:rule.language_code},...(Array.isArray(rule.components)&&rule.components.length?{components:resolveTemplate(rule.components,row.payload||{})}:{})};
    const response=await fetch("https://graph.facebook.com/"+version+"/"+phoneId+"/messages",{
      method:"POST",
      headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
      body:JSON.stringify({messaging_product:"whatsapp",recipient_type:"individual",to,type:"template",template})
    });
    const result=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error("Meta "+response.status+": "+String(result?.error?.message||"Template send failed"));
    const messageId=result?.messages?.[0]?.id||null;
    await db.from("fieldflow_whatsapp_outbox").update({status:"sent",locked_at:null,meta_message_id:messageId,sent_at:new Date().toISOString(),last_error:null}).eq("id",row.id);
    if(messageId)await db.from("aquanic_messages").insert({meta_message_id:messageId,whatsapp_number:to,direction:"outbound",message_type:"template",message_text:"["+rule.template_name+"] "+row.event_key,payload:{outbox_id:row.id,event_key:row.event_key,meta:result},status:"accepted"});
    sent++;
   }catch(error){
    const message=error instanceof Error?error.message:"WhatsApp send failed";
    const attempts=Number(row.attempts||1);
    const terminal=attempts>=8;
    const delay=Math.min(60*Math.pow(2,Math.max(0,attempts-1)),21600);
    await db.from("fieldflow_whatsapp_outbox").update({
      status:terminal?"needs_template":"failed",locked_at:null,last_error:message.slice(0,1000),
      next_attempt_at:new Date(Date.now()+(terminal?86400000:delay*1000)).toISOString()
    }).eq("id",row.id);
    failed++;
   }
  }
  return json({ok:true,claimed:(rows||[]).length,sent,waiting,failed});
 }catch(error){
  console.error("process-whatsapp-outbox:",error);
  return json({error:"Could not process WhatsApp outbox"},500);
 }
});