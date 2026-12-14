import { createClient } from "npm:@supabase/supabase-js@2.95.3";
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});
const secret=(name:string,key="default")=>{const raw=Deno.env.get(name)||"";try{return JSON.parse(raw)[key]||raw}catch{return raw}};
const csv=(rows:any[])=>{
 if(!rows.length)return "No records\\n";
 const keys=[...new Set(rows.flatMap(row=>Object.keys(row)))];
 const cell=(v:any)=>{const s=v===null||v===undefined?"":typeof v==="object"?JSON.stringify(v):String(v);return '"'+s.replaceAll('"','""')+'"';};
 return [keys.map(cell).join(","),...rows.map(row=>keys.map(k=>cell(row[k])).join(","))].join("\\n");
};
const b64=(value:string)=>{const bytes=new TextEncoder().encode(value);let binary="";for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(binary);};
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL")||"",service=secret("SUPABASE_SECRET_KEYS")||Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 const resendKey=Deno.env.get("RESEND_API_KEY")||"",from=Deno.env.get("BACKUP_FROM_EMAIL")||"";
 if(!url||!service)return json({error:"Supabase server secrets are missing"},503);
 if(!resendKey||!from)return json({error:"Email delivery is not configured. Add RESEND_API_KEY and BACKUP_FROM_EMAIL to Supabase Edge Function secrets."},503);
 const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 try{
  const supplied=req.headers.get("x-internal-secret")||"";
  const {data:expected,error:secretError}=await db.rpc("get_fieldflow_worker_secret");
  if(secretError||typeof expected!=="string"||expected.length<32||supplied.length!==expected.length||supplied!==expected)return json({error:"Not authorised"},401);
  const recipientsResult=await db.from("fieldflow_backup_recipients").select("email").eq("active",true).order("created_at");
  if(recipientsResult.error)throw recipientsResult.error;
  const recipients=(recipientsResult.data||[]).map((r:any)=>r.email).filter(Boolean);
  if(!recipients.length)return json({ok:true,skipped:true,reason:"No active backup recipients"});
  const localNow=new Date(new Date().toLocaleString("en-US",{timeZone:"Asia/Kolkata"}));
  const day=localNow.getFullYear()+"-"+String(localNow.getMonth()+1).padStart(2,"0")+"-"+String(localNow.getDate()).padStart(2,"0");
  const start=new Date(day+"T00:00:00+05:30").toISOString(),end=new Date().toISOString();
  const runLookup=await db.from("fieldflow_backup_runs").select("id,status").eq("report_date",day).maybeSingle();
  if(runLookup.error)throw runLookup.error;
  if(runLookup.data?.status==="sent")return json({ok:true,skipped:true,reason:"Daily report already sent",report_date:day});
  const run=await db.from("fieldflow_backup_runs").upsert({report_date:day,status:"running",recipients,started_at:new Date().toISOString(),error:null},{onConflict:"report_date"}).select("id").single();
  if(run.error)throw run.error;
  const load=async(table:string)=>{const result=await db.from(table).select("*").gte("created_at",start).lt("created_at",end).order("created_at").limit(10000);if(result.error)throw new Error(table+": "+result.error.message);return result.data||[];};
  const [orders,payments,customers,movements,inventoryLedger,journals]=await Promise.all([
   load("aquanic_orders"),load("fieldflow_payments"),load("aquanic_customers"),load("fieldflow_inventory_movements"),load("fieldflow_inventory_ledger"),load("fieldflow_journal_entries")
  ]);
  const orderIds=orders.map((r:any)=>r.id),journalIds=journals.map((r:any)=>r.id);
  const [itemsResult,linesResult]=await Promise.all([
   orderIds.length?db.from("aquanic_order_items").select("*").in("order_id",orderIds).limit(20000):Promise.resolve({data:[],error:null}),
   journalIds.length?db.from("fieldflow_journal_lines").select("*").in("journal_id",journalIds).limit(20000):Promise.resolve({data:[],error:null})
  ]);
  if(itemsResult.error)throw itemsResult.error;if(linesResult.error)throw linesResult.error;
  const datasets=[["orders.csv",orders],["order-items.csv",itemsResult.data||[]],["payments.csv",payments],["customers-created.csv",customers],["inventory-movements.csv",movements],["inventory-ledger.csv",inventoryLedger],["journal-entries.csv",journals],["journal-lines.csv",linesResult.data||[]]];
  const attachments=datasets.map(([filename,rows]:any)=>({filename,content:b64(csv(rows))}));
  const totalOrders=orders.reduce((n:number,r:any)=>n+Number(r.total_amount||0),0);
  const totalPayments=payments.filter((r:any)=>r.direction==="in").reduce((n:number,r:any)=>n+Number(r.amount||0),0);
  const html="<div style='font-family:Arial,sans-serif;color:#173446;max-width:680px;margin:auto'><h2>Aquanic — Daily operations report</h2><p>Report date: <b>"+day+"</b> (India Standard Time)</p><table style='border-collapse:collapse;width:100%'><tr><td style='padding:10px;border:1px solid #dce6eb'>Orders created</td><th style='padding:10px;border:1px solid #dce6eb'>"+orders.length+"</th></tr><tr><td style='padding:10px;border:1px solid #dce6eb'>Order value</td><th style='padding:10px;border:1px solid #dce6eb'>₹"+totalOrders.toFixed(2)+"</th></tr><tr><td style='padding:10px;border:1px solid #dce6eb'>Payments recorded</td><th style='padding:10px;border:1px solid #dce6eb'>"+payments.length+"</th></tr><tr><td style='padding:10px;border:1px solid #dce6eb'>Collections recorded</td><th style='padding:10px;border:1px solid #dce6eb'>₹"+totalPayments.toFixed(2)+"</th></tr><tr><td style='padding:10px;border:1px solid #dce6eb'>New customers</td><th style='padding:10px;border:1px solid #dce6eb'>"+customers.length+"</th></tr><tr><td style='padding:10px;border:1px solid #dce6eb'>Inventory movements</td><th style='padding:10px;border:1px solid #dce6eb'>"+movements.length+"</th></tr></table><p>CSV exports are attached for orders, items, payments, new customers, inventory movements and ledger entries.</p><p style='font-size:12px;color:#607786'>This is a daily business activity export, not a complete Supabase disaster-recovery database backup.</p></div>";
  const mail=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"Authorization":"Bearer "+resendKey,"Content-Type":"application/json"},body:JSON.stringify({from,to:recipients,subject:"Aquanic daily operations report — "+day,html,text:"Aquanic daily report "+day+". Orders: "+orders.length+". Order value: INR "+totalOrders.toFixed(2)+". Payments: "+payments.length+". Collections: INR "+totalPayments.toFixed(2)+". New customers: "+customers.length+". Inventory movements: "+movements.length+". CSV exports attached.",attachments})});
  const mailBody=await mail.json().catch(()=>({}));
  if(!mail.ok)throw new Error("Email provider "+mail.status+": "+String(mailBody?.message||mailBody?.error||"send failed"));
  const update=await db.from("fieldflow_backup_runs").update({status:"sent",sent_at:new Date().toISOString(),provider_message_id:mailBody?.id||null,record_counts:{orders:orders.length,order_items:(itemsResult.data||[]).length,payments:payments.length,customers:customers.length,inventory_movements:movements.length,inventory_ledger:inventoryLedger.length,journals:journals.length,journal_lines:(linesResult.data||[]).length},error:null}).eq("id",run.data.id);
  if(update.error)throw update.error;
  return json({ok:true,report_date:day,recipients:recipients.length,attachments:attachments.length,counts:{orders:orders.length,payments:payments.length,customers:customers.length,movements:movements.length}});
 }catch(error){
  console.error("fieldflow-daily-report:",error);
  return json({error:error instanceof Error?error.message:"Daily report failed"},500);
 }
});
