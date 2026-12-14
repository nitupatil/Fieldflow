import { createClient } from "npm:@supabase/supabase-js@2.95.3";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
const secret=(name:string,key="default")=>{const raw=Deno.env.get(name)||"";try{return JSON.parse(raw)[key]||raw}catch{return raw}};
const legacyRoles=["admin","manager","sales","delivery_manager","delivery_staff","partner","inventory_manager","accountant","viewer"];
const roles=["admin","delivery_staff"];
const roleAllows=(role:string,allowed:string[])=>role==="admin"||allowed.includes(role);
async function postPayment(db:any,payment:any,actorId:string){
 const staffCollection=["order_payment","jar_deposit"].includes(payment.purpose)&&payment.payment_mode==="cash"&&payment.collected_by;
 const cashCode=staffCollection?"STAFF_CASH_CUSTODY":payment.payment_mode==="cash"?"CASH":"BANK";
 const accountCodes=["CASH","BANK","ACCOUNTS_RECEIVABLE","STAFF_CASH_CUSTODY","JAR_DEPOSIT_LIABILITY","STAFF_PAYABLE","SUPPLIER_PAYABLE","OPERATING_EXPENSE"];
 const {data:accounts,error:accountError}=await db.from("fieldflow_accounts").select("id,code").in("code",accountCodes);
 if(accountError)throw accountError;
 const map=new Map((accounts||[]).map((x:any)=>[x.code,x.id]));
 const id=(code:string)=>{const v=map.get(code);if(!v)throw new Error("Missing chart-of-accounts code: "+code);return v};
 const amount=Number(payment.amount),staff=payment.staff_user_id||payment.collected_by||null,customer=payment.customer_id||null;
 let lines:any[]=[];
 switch(payment.purpose){
  case "order_payment":
   if(!customer)throw new Error("Customer is required for an order payment");
   lines=[{account_id:id(cashCode),debit:amount,credit:0,staff_user_id:cashCode==="STAFF_CASH_CUSTODY"?payment.collected_by:null,memo:"Customer payment received"},{account_id:id("ACCOUNTS_RECEIVABLE"),debit:0,credit:amount,customer_id:customer,memo:"Reduce customer receivable"}];break;
  case "jar_deposit":
   if(!customer)throw new Error("Customer is required for a jar deposit");
   lines=[{account_id:id(cashCode),debit:amount,credit:0,staff_user_id:cashCode==="STAFF_CASH_CUSTODY"?payment.collected_by:null,memo:"Jar deposit received"},{account_id:id("JAR_DEPOSIT_LIABILITY"),debit:0,credit:amount,customer_id:customer,memo:"Customer refundable jar deposit"}];break;
  case "staff_deposit":
   if(!staff)throw new Error("Delivery staff member is required for a staff deposit");
   lines=[{account_id:id(payment.payment_mode==="cash"?"CASH":"BANK"),debit:amount,credit:0,memo:"Staff collection deposited"},{account_id:id("STAFF_CASH_CUSTODY"),debit:0,credit:amount,staff_user_id:staff,memo:"Reduce staff cash held"}];break;
  case "supplier_payment":
   lines=[{account_id:id("SUPPLIER_PAYABLE"),debit:amount,credit:0,memo:"Supplier payable settled"},{account_id:id(cashCode),debit:0,credit:amount,memo:"Supplier payment"}];break;
  case "expense":
   lines=[{account_id:id("OPERATING_EXPENSE"),debit:amount,credit:0,memo:payment.description||"Operating expense"},{account_id:id(cashCode),debit:0,credit:amount,memo:"Expense paid"}];break;
  case "commission_accrual":
   if(!staff)throw new Error("Staff member is required for commission accrual");
   lines=[{account_id:id("OPERATING_EXPENSE"),debit:amount,credit:0,memo:"Delivery commission accrued"},{account_id:id("STAFF_PAYABLE"),debit:0,credit:amount,staff_user_id:staff,memo:"Commission payable to staff"}];break;
  case "commission_paid":
   if(!staff)throw new Error("Staff member is required for commission payment");
   lines=[{account_id:id("STAFF_PAYABLE"),debit:amount,credit:0,staff_user_id:staff,memo:"Staff commission settled"},{account_id:id(cashCode),debit:0,credit:amount,memo:"Commission payment"}];break;
  case "customer_refund":
   if(!customer)throw new Error("Customer is required for a refund");
   lines=[{account_id:id("JAR_DEPOSIT_LIABILITY"),debit:amount,credit:0,customer_id:customer,memo:"Refund customer deposit"},{account_id:id(cashCode),debit:0,credit:amount,memo:"Customer refund paid"}];break;
  default:throw new Error("Unsupported payment purpose");
 }
 const {data:journal,error:journalError}=await db.rpc("post_fieldflow_journal",{p_journal:{reference:"JV-"+payment.receipt_number,description:payment.description||payment.purpose,source_type:"payment",source_id:payment.id,created_by:actorId,lines}});
 if(journalError)throw journalError;
 const {error:updateError}=await db.from("fieldflow_payments").update({status:"posted",journal_id:journal.journal_id,verified_by:actorId,posted_at:new Date().toISOString()}).eq("id",payment.id);
 if(updateError)throw updateError;
 return journal;
}

Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL")||"";
 const pub=secret("SUPABASE_PUBLISHABLE_KEYS")||Deno.env.get("SUPABASE_ANON_KEY")||"";
 const srv=secret("SUPABASE_SECRET_KEYS")||Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 if(!url||!pub||!srv)return json({error:"Fieldflow server is not configured"},500);
 const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
 if(!token)return json({error:"Supabase sign-in required"},401);
 const verifier=createClient(url,pub,{auth:{persistSession:false,autoRefreshToken:false}});
 const db=createClient(url,srv,{auth:{persistSession:false,autoRefreshToken:false}});
 try{
  const {data:auth,error:authError}=await verifier.auth.getUser(token);
  if(authError||!auth.user||auth.user.is_anonymous)return json({error:"Your session is invalid or expired"},401);
  const actor=auth.user;
  const {data:member,error:memberError}=await db.from("fieldflow_members").select("role,active,full_name").eq("user_id",actor.id).maybeSingle();
  if(memberError)throw memberError;
  if(!member?.active||!roles.includes(member.role))return json({error:"An active Fieldflow role is required"},403);
  const role=member.role;
  const body=await req.json();
  const action=String(body.action||"");
  const deny=(allowed:string[])=>!roleAllows(role,allowed);

  if(action==="dashboard"){
   if(deny(["manager","sales","delivery_manager","delivery_staff","partner","inventory_manager","accountant","viewer"]))return json({error:"Not authorised"},403);
   const day=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata"}).format(new Date());
   const dayStart=new Date(day+"T00:00:00+05:30").toISOString();
   let ordersQ=db.from("aquanic_orders").select("id",{count:"exact",head:true});
   let pendingQ=db.from("aquanic_orders").select("id",{count:"exact",head:true}).in("status",["received","confirmed","preparing"]);
   let deliveryQ=db.from("aquanic_orders").select("id",{count:"exact",head:true}).eq("status","out_for_delivery");
   let paymentQ=db.from("fieldflow_payments").select("amount,collected_by,posted_at").eq("status","posted").eq("direction","in").gte("posted_at",dayStart);
   if(role==="delivery_staff"){ordersQ=ordersQ.eq("assigned_to",actor.id);pendingQ=pendingQ.eq("assigned_to",actor.id);deliveryQ=deliveryQ.eq("assigned_to",actor.id);paymentQ=paymentQ.eq("collected_by",actor.id);}
   const canSeeAccounts=["admin","manager","accountant","viewer"].includes(role);
   const [orders,customers,products,pending,deliveries,inventory,accounts,payments]=await Promise.all([
    ordersQ,db.from("aquanic_customers").select("id",{count:"exact",head:true}),
    db.from("aquanic_products").select("id",{count:"exact",head:true}).eq("active",true),
    pendingQ,deliveryQ,
    role==="delivery_staff"?Promise.resolve({data:[],error:null}):db.from("fieldflow_inventory_summary").select("*").order("name"),
    canSeeAccounts?db.from("fieldflow_account_balances").select("account_code,total_debit,total_credit,net_debit_balance"):Promise.resolve({data:[],error:null}),
    paymentQ
   ]);
   for(const r of [orders,customers,products,pending,deliveries,inventory,accounts,payments])if(r.error)throw r.error;
   const balances=accounts.data||[],balance=(code:string)=>balances.find((x:any)=>x.account_code===code);
   const stock=inventory.data||[];
   return json({stats:{
    orders:orders.count||0,customers:customers.count||0,products:products.count||0,pending:pending.count||0,
    deliveries:deliveries.count||0,collections_today:(payments.data||[]).reduce((s:any,p:any)=>s+Number(p.amount||0),0),
    sales:canSeeAccounts?Number(balance("SALES_REVENUE")?.total_credit||0)+Number(balance("DELIVERY_REVENUE")?.total_credit||0):0,
    receivables:canSeeAccounts?Number(balance("ACCOUNTS_RECEIVABLE")?.net_debit_balance||0):0,
    expenses:canSeeAccounts?Number(balance("OPERATING_EXPENSE")?.total_debit||0):0,
    empty_stock:stock.reduce((s:any,x:any)=>s+Number(x.depot_empty||0),0),
    filled_stock:stock.reduce((s:any,x:any)=>s+Number(x.depot_filled||0),0),
    customer_stock:stock.reduce((s:any,x:any)=>s+Number(x.with_customers||0),0)
   },inventory:stock});
  }

  if(action==="get-staff-settlement-summary"){
   if(role!=="admin")return json({error:"Only administrators can settle delivery staff"},403);
   const [staffResult,paymentsResult,balancesResult,itemsResult]=await Promise.all([
    db.from("fieldflow_members").select("user_id,full_name,phone").eq("role","delivery_staff").eq("active",true).order("full_name"),
    db.from("fieldflow_payments").select("staff_user_id,collected_by,purpose,payment_mode,amount,status").in("purpose",["order_payment","staff_deposit","commission_accrual","commission_paid"]).in("status",["pending","posted"]).limit(10000),
    db.from("fieldflow_inventory_balances").select("item_id,condition,location_type,location_id,quantity_on_hand").eq("location_type","staff"),
    db.from("fieldflow_inventory_items").select("id,name,sku,unit_label,is_returnable,active").eq("active",true).eq("is_returnable",true).order("name")
   ]);
   for(const r of [staffResult,paymentsResult,balancesResult,itemsResult])if(r.error)throw r.error;
   const payments=paymentsResult.data||[],balances=balancesResult.data||[];
   const staff=(staffResult.data||[]).map((person:any)=>{
    const p=payments.filter((x:any)=>x.staff_user_id===person.user_id||x.collected_by===person.user_id);
    const cashCollected=p.filter((x:any)=>x.purpose==="order_payment"&&x.payment_mode==="cash").reduce((n:number,x:any)=>n+Number(x.amount||0),0);
    const cashDeposited=p.filter((x:any)=>x.purpose==="staff_deposit"&&x.staff_user_id===person.user_id&&x.status==="posted").reduce((n:number,x:any)=>n+Number(x.amount||0),0);
    const walletAccrued=p.filter((x:any)=>x.purpose==="commission_accrual"&&x.staff_user_id===person.user_id&&x.status==="posted").reduce((n:number,x:any)=>n+Number(x.amount||0),0);
    const walletPaid=p.filter((x:any)=>x.purpose==="commission_paid"&&x.staff_user_id===person.user_id&&x.status==="posted").reduce((n:number,x:any)=>n+Number(x.amount||0),0);
    const own=balances.filter((x:any)=>x.location_id===person.user_id);
    return {...person,cash_expected:Math.max(0,cashCollected-cashDeposited),wallet_due:Math.max(0,walletAccrued-walletPaid),filled_with_staff:own.filter((x:any)=>x.condition==="filled").reduce((n:number,x:any)=>n+Number(x.quantity_on_hand||0),0),empty_with_staff:own.filter((x:any)=>x.condition==="empty").reduce((n:number,x:any)=>n+Number(x.quantity_on_hand||0),0)};
   });
   return json({staff,items:itemsResult.data||[]});
  }
  if(action==="list-staff-settlements"){
   if(role!=="admin")return json({error:"Only administrators can view staff settlements"},403);
   const {data,error}=await db.from("fieldflow_staff_settlements").select("*,staff:fieldflow_members!fieldflow_staff_settlements_staff_user_id_fkey(full_name)").order("created_at",{ascending:false}).limit(100);
   if(error)throw error;return json({settlements:data||[]});
  }
  if(action==="settle-staff-eod"){
   if(role!=="admin")return json({error:"Only administrators can settle delivery staff"},403);
   const staffId=String(body.staff_user_id||""),ref=String(body.settlement_ref||"").trim();
   const cashReceived=Number(body.cash_received||0),filledReturned=Number(body.filled_returned||0),emptyReturned=Number(body.empty_returned||0),walletPaid=Number(body.wallet_paid||0);
   const itemId=String(body.inventory_item_id||"").trim(),note=String(body.note||"").trim();
   if(!staffId||!/^EOD-[A-Z0-9-]{6,40}$/.test(ref)||![cashReceived,walletPaid].every(x=>Number.isFinite(x)&&x>=0)||![filledReturned,emptyReturned].every(x=>Number.isInteger(x)&&x>=0)||note.length>1000)return json({error:"Enter valid settlement details."},400);
   const {data:staff,error:staffError}=await db.from("fieldflow_members").select("user_id,full_name,role,active").eq("user_id",staffId).maybeSingle();
   if(staffError)throw staffError;if(!staff||!staff.active||staff.role!=="delivery_staff")return json({error:"Choose an active Delivery Boy account."},404);
   const existing=await db.from("fieldflow_staff_settlements").select("id,status").eq("settlement_ref",ref).maybeSingle();
   if(existing.error)throw existing.error;if(existing.data?.status==="settled")return json({ok:true,already_settled:true,settlement_ref:ref});
   if(existing.data?.status==="processing")return json({error:"This settlement is already being processed. Refresh the settlement history before retrying."},409);
   const [paymentsResult,balancesResult]=await Promise.all([
    db.from("fieldflow_payments").select("staff_user_id,collected_by,purpose,payment_mode,amount,status").in("purpose",["order_payment","staff_deposit","commission_accrual","commission_paid"]).in("status",["pending","posted"]).limit(10000),
    db.from("fieldflow_inventory_balances").select("item_id,condition,location_type,location_id,quantity_on_hand").eq("location_type","staff").eq("location_id",staffId)
   ]);
   if(paymentsResult.error)throw paymentsResult.error;if(balancesResult.error)throw balancesResult.error;
   const ps=paymentsResult.data||[];
   const own=ps.filter((x:any)=>x.staff_user_id===staffId||x.collected_by===staffId);
   const cashExpected=Math.max(0,own.filter((x:any)=>x.purpose==="order_payment"&&x.payment_mode==="cash").reduce((n:number,x:any)=>n+Number(x.amount||0),0)-own.filter((x:any)=>x.purpose==="staff_deposit"&&x.status==="posted").reduce((n:number,x:any)=>n+Number(x.amount||0),0));
   const walletDue=Math.max(0,own.filter((x:any)=>x.purpose==="commission_accrual"&&x.status==="posted").reduce((n:number,x:any)=>n+Number(x.amount||0),0)-own.filter((x:any)=>x.purpose==="commission_paid"&&x.status==="posted").reduce((n:number,x:any)=>n+Number(x.amount||0),0));
   if(cashReceived>cashExpected+0.01)return json({error:"Cash received cannot exceed the current cash-in-hand balance of ₹"+cashExpected.toFixed(2)},400);
   if(walletPaid>walletDue+0.01)return json({error:"Wallet payout cannot exceed the available incentive balance of ₹"+walletDue.toFixed(2)},400);
   const stockRows=balancesResult.data||[];
   const availableFilled=stockRows.filter((x:any)=>x.condition==="filled").reduce((n:number,x:any)=>n+Number(x.quantity_on_hand||0),0);
   const availableEmpty=stockRows.filter((x:any)=>x.condition==="empty").reduce((n:number,x:any)=>n+Number(x.quantity_on_hand||0),0);
   if(filledReturned>availableFilled||emptyReturned>availableEmpty)return json({error:"Returned jar quantity exceeds this delivery boy's current stock."},400);
   if((filledReturned>0||emptyReturned>0)&&!itemId)return json({error:"Choose the returnable jar inventory item for the stock return."},400);
   if(filledReturned>0||emptyReturned>0){
    const {data:item,error:itemError}=await db.from("fieldflow_inventory_items").select("id").eq("id",itemId).eq("active",true).eq("is_returnable",true).maybeSingle();
    if(itemError)throw itemError;if(!item)return json({error:"Choose a valid active returnable jar item."},400);
   }
   let settlementId=existing.data?.id||null;
   if(!settlementId){
    const {data:created,error}=await db.from("fieldflow_staff_settlements").insert({settlement_ref:ref,staff_user_id:staffId,cash_expected:cashExpected,cash_received:cashReceived,filled_returned:filledReturned,empty_returned:emptyReturned,wallet_due_before:walletDue,wallet_paid:walletPaid,note,status:"processing",settled_by:actor.id}).select("id").single();
    if(error)throw error;settlementId=created.id;
   }else{
    const {error}=await db.from("fieldflow_staff_settlements").update({cash_expected:cashExpected,cash_received:cashReceived,filled_returned:filledReturned,empty_returned:emptyReturned,wallet_due_before:walletDue,wallet_paid:walletPaid,note,status:"processing",settled_by:actor.id}).eq("id",settlementId);
    if(error)throw error;
   }
   try{
    if(filledReturned>0||emptyReturned>0){
     const movementRef="EOD-"+ref;
     const {data:oldMovement,error:oldError}=await db.from("fieldflow_inventory_movements").select("id,status,proposed_entries").eq("reference",movementRef).maybeSingle();
     if(oldError)throw oldError;
     if(!oldMovement){
      const entries:any[]=[];
      if(filledReturned>0){entries.push({item_id:itemId,condition:"filled",location_type:"staff",location_id:staffId,quantity_delta:-filledReturned},{item_id:itemId,condition:"filled",location_type:"depot",location_id:null,quantity_delta:filledReturned});}
      if(emptyReturned>0){entries.push({item_id:itemId,condition:"empty",location_type:"staff",location_id:staffId,quantity_delta:-emptyReturned},{item_id:itemId,condition:"empty",location_type:"depot",location_id:null,quantity_delta:emptyReturned});}
      const {data:movement,error}=await db.from("fieldflow_inventory_movements").insert({reference:movementRef,movement_type:"staff_transfer",status:"pending",staff_user_id:staffId,created_by:actor.id,note:"End-of-day jar return for "+staff.full_name,proposed_entries:entries,metadata:{settlement_ref:ref}}).select("id").single();
      if(error)throw error;
      const {error:postError}=await db.rpc("post_fieldflow_inventory_entries",{p_movement_id:movement.id,p_entries:entries});if(postError)throw postError;
      await db.from("fieldflow_inventory_movements").update({verified_by:actor.id}).eq("id",movement.id);
     }else if(oldMovement.status==="pending"){
      const {error:postError}=await db.rpc("post_fieldflow_inventory_entries",{p_movement_id:oldMovement.id,p_entries:oldMovement.proposed_entries});if(postError)throw postError;
     }
    }
    const recordPayment=async(purpose:string,amount:number,receipt:string,description:string)=>{
     if(amount<=0)return;
     let {data:payment,error}=await db.from("fieldflow_payments").select("*").eq("receipt_number",receipt).maybeSingle();
     if(error)throw error;
     if(!payment){const created=await db.from("fieldflow_payments").insert({receipt_number:receipt,purpose,party_type:"staff",staff_user_id:staffId,direction:purpose==="staff_deposit"?"in":"out",payment_mode:"cash",amount,description,collected_by:purpose==="staff_deposit"?actor.id:null,status:"pending"}).select("*").single();if(created.error)throw created.error;payment=created.data;}
     if(payment.status==="pending")await postPayment(db,payment,actor.id);
    };
    await recordPayment("staff_deposit",cashReceived,"EODC-"+ref,"End-of-day cash handover from "+staff.full_name+" · "+ref);
    await recordPayment("commission_paid",walletPaid,"EODW-"+ref,"Delivery incentive wallet payout to "+staff.full_name+" · "+ref);
    const {error:finishError}=await db.from("fieldflow_staff_settlements").update({status:"settled",settled_at:new Date().toISOString()}).eq("id",settlementId);
    if(finishError)throw finishError;
    return json({ok:true,settlement_ref:ref,cash_received:cashReceived,wallet_paid:walletPaid,filled_returned:filledReturned,empty_returned:emptyReturned});
   }catch(error){
    await db.from("fieldflow_staff_settlements").update({status:"failed",note:(note?note+" | ":"")+"Processing error: "+(error instanceof Error?error.message:"Unknown error").slice(0,700)}).eq("id",settlementId);
    throw error;
   }
  }
  if(action==="list-plant-batches"){
   if(role!=="admin")return json({error:"Only administrators can view plant batches"},403);
   const {data,error}=await db.from("fieldflow_plant_batches").select("id,batch_number,batch_date,quantity_filled,washed_filled,cap_sealed,label_applied,created_at,item:fieldflow_inventory_items(name,sku)").order("created_at",{ascending:false}).limit(100);
   if(error)throw error;return json({batches:data||[]});
  }
  if(action==="log-plant-batch"){
   if(role!=="admin")return json({error:"Only administrators can log plant fill batches"},403);
   const itemId=String(body.inventory_item_id||"").trim(),quantity=Number(body.quantity),batchDate=String(body.batch_date||"");
   if(!itemId||!Number.isInteger(quantity)||quantity<1||quantity>10000||!/^\\d{4}-\\d{2}-\\d{2}$/.test(batchDate))return json({error:"Choose a jar item, batch date and valid whole-number quantity."},400);
   if(body.washed_filled!==true||body.cap_sealed!==true||body.label_applied!==true)return json({error:"Complete all three quality checks before posting the batch."},400);
   const {data,error}=await db.rpc("log_fieldflow_plant_batch",{p_inventory_item_id:itemId,p_quantity:quantity,p_batch_date:batchDate,p_washed_filled:true,p_cap_sealed:true,p_label_applied:true,p_actor_id:actor.id});
   if(error)throw error;return json(data||{ok:true},201);
  }
  if(action==="get-settings"){
   if(deny(["manager"]))return json({error:"Not authorised"},403);
   const [area,products,incentive]=await Promise.all([
    db.from("aquanic_service_area").select("id,center_label,center_latitude,center_longitude,radius_km,updated_at").eq("id",1).maybeSingle(),
    db.from("aquanic_products").select("id,sku,name,size_ltr,ground_price,first_floor_price,above_ground_lift_price,extra_floor_fee,no_lift_above_first_floor_fee,active").order("sort_order"),
    db.from("aquanic_delivery_incentive_settings").select("amount_per_floor,effective_from,updated_at").eq("id",1).maybeSingle()
   ]);
   if(area.error)throw area.error;if(products.error)throw products.error;if(incentive.error)throw incentive.error;
   return json({service_area:area.data,products:products.data||[],delivery_incentive:incentive.data||{amount_per_floor:5,effective_from:null}});
  }
  if(action==="get-backup-recipients"){
   if(role!=="admin")return json({error:"Only an administrator can manage backup recipients"},403);
   const {data,error}=await db.from("fieldflow_backup_recipients").select("id,email,active,created_at").order("created_at");
   if(error)throw error;return json({recipients:data||[]});
  }
  if(action==="add-backup-recipient"){
   if(role!=="admin")return json({error:"Only an administrator can manage backup recipients"},403);
   const email=String(body.email||"").trim().toLowerCase();
   if(email.length>254||!/^[a-z0-9.!#$%&'*+\\/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(email))return json({error:"Enter a valid email address."},400);
   const {data:existing,error:lookupError}=await db.from("fieldflow_backup_recipients").select("id,active").eq("email",email).maybeSingle();
   if(lookupError)throw lookupError;
   if(existing?.active)return json({error:"This email address is already on the recipient list."},409);
   if(existing){
    const {error}=await db.from("fieldflow_backup_recipients").update({active:true,updated_at:new Date().toISOString()}).eq("id",existing.id);
    if(error)throw error;
   }else{
    const {error}=await db.from("fieldflow_backup_recipients").insert({email,created_by:actor.id});
    if(error)throw error;
   }
   const {data,error}=await db.from("fieldflow_backup_recipients").select("id,email,active,created_at").order("created_at");
   if(error)throw error;return json({recipients:data||[]});
  }
  if(action==="set-backup-recipient-status"){
   if(role!=="admin")return json({error:"Only an administrator can manage backup recipients"},403);
   const id=String(body.recipient_id||"");if(!id||typeof body.active!=="boolean")return json({error:"Choose a recipient and a valid status."},400);
   const {data,error}=await db.from("fieldflow_backup_recipients").update({active:body.active,updated_at:new Date().toISOString()}).eq("id",id).select("id").maybeSingle();
   if(error)throw error;if(!data)return json({error:"Recipient not found."},404);
   const {data:recipients,error:listError}=await db.from("fieldflow_backup_recipients").select("id,email,active,created_at").order("created_at");
   if(listError)throw listError;return json({recipients:recipients||[]});
  }
  if(action==="remove-backup-recipient"){
   if(role!=="admin")return json({error:"Only an administrator can manage backup recipients"},403);
   const id=String(body.recipient_id||"");if(!id)return json({error:"Select a recipient to remove."},400);
   const {data,error}=await db.from("fieldflow_backup_recipients").delete().eq("id",id).select("id").maybeSingle();
   if(error)throw error;if(!data)return json({error:"Recipient not found."},404);
   const {data:recipients,error:listError}=await db.from("fieldflow_backup_recipients").select("id,email,active,created_at").order("created_at");
   if(listError)throw listError;return json({recipients:recipients||[]});
  }
  if(action==="update-delivery-incentive"){
   if(role!=="admin")return json({error:"Only an administrator can change delivery incentives"},403);
   const rate=Number(body.amount_per_floor);
   if(!Number.isFinite(rate)||rate<0||rate>10000)return json({error:"Enter a valid per-floor incentive between ₹0 and ₹10,000"},400);
   const now=new Date().toISOString();
   const {data,error}=await db.from("aquanic_delivery_incentive_settings").upsert({id:1,amount_per_floor:rate,effective_from:now,updated_by:actor.id,updated_at:now},{onConflict:"id"}).select("amount_per_floor,effective_from,updated_at").single();
   if(error)throw error;
   return json({delivery_incentive:data});
  }

  if(action==="update-service-area"){
   if(deny(["manager"]))return json({error:"Not authorised"},403);
   const radius=Number(body.radius_km),lat=body.center_latitude===null||body.center_latitude===""?null:Number(body.center_latitude),lon=body.center_longitude===null||body.center_longitude===""?null:Number(body.center_longitude);
   if(!Number.isFinite(radius)||radius<0.5||radius>50||(lat!==null&&(!Number.isFinite(lat)||lat<-90||lat>90))||(lon!==null&&(!Number.isFinite(lon)||lon<-180||lon>180)))return json({error:"Enter a valid service radius and coordinates"},400);
   const {data,error}=await db.from("aquanic_service_area").update({center_label:String(body.center_label||"Model Colony Pune").slice(0,120),center_latitude:lat,center_longitude:lon,radius_km:radius,updated_at:new Date().toISOString()}).eq("id",1).select().single();
   if(error)throw error;return json({service_area:data});
  }

  if(action==="update-product-pricing"){
   if(deny(["manager"]))return json({error:"Not authorised"},403);
   const id=String(body.product_id||"");
   const fields=["ground_price","first_floor_price","above_ground_lift_price","extra_floor_fee","no_lift_above_first_floor_fee"];
   const updates:Record<string,number>={};
   for(const field of fields){const n=Number(body[field]);if(!Number.isFinite(n)||n<0||n>100000)return json({error:"Invalid price value for "+field},400);updates[field]=n;}
   const {data,error}=await db.from("aquanic_products").update({...updates,updated_at:new Date().toISOString()}).eq("id",id).select("id,sku,name,size_ltr,ground_price,first_floor_price,above_ground_lift_price,extra_floor_fee,no_lift_above_first_floor_fee").maybeSingle();
   if(error)throw error;if(!data)return json({error:"Product not found"},404);return json({product:data});
  }

  if(action==="list-products"){
   if(deny(["manager","sales","delivery_manager","delivery_staff","inventory_manager","accountant","viewer"]))return json({error:"Not authorised"},403);
   const {data,error}=await db.from("aquanic_products").select("id,sku,name,size_ltr,ground_price,first_floor_price,extra_floor_fee,above_ground_lift_price,no_lift_above_first_floor_fee,image_url,active").eq("active",true).order("sort_order");
   if(error)throw error;return json({products:data||[]});
  }

  if(action==="create-order"){
   if(deny(["manager","sales"]))return json({error:"Not authorised"},403);
   const payload=body.payload;
   if(!payload||typeof payload!=="object")return json({error:"Order details are required"},400);
   const {data,error}=await db.rpc("create_aquanic_store_order",{payload});
   if(error)return json({error:error.message},400);
   if(data?.order_id)await db.from("aquanic_orders").update({source:"pos"}).eq("id",data.order_id);
   return json(data||{ok:true},201);
  }

  if(action==="get-my-delivery-earnings"){
   if(role!=="delivery_staff")return json({error:"Not authorised"},403);
   const monthKey=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit"}).format(new Date());
   const monthStart=new Date(monthKey+"-01T00:00:00+05:30").toISOString();
   const [incentives,collections,deposits,accruals,settlements]=await Promise.all([
    db.from("aquanic_delivery_incentives").select("id,order_id,order_number,floor_number,lift_available,commissionable_floors,rate_per_floor,amount,created_at").eq("staff_user_id",actor.id).order("created_at",{ascending:false}).limit(500),
    db.from("fieldflow_payments").select("amount,created_at").eq("collected_by",actor.id).eq("purpose","order_payment").eq("payment_mode","cash").in("status",["pending","posted"]),
    db.from("fieldflow_payments").select("amount").eq("staff_user_id",actor.id).eq("purpose","staff_deposit").eq("status","posted"),
    db.from("fieldflow_payments").select("amount").eq("staff_user_id",actor.id).eq("purpose","commission_accrual").eq("status","posted"),
    db.from("fieldflow_payments").select("amount").eq("staff_user_id",actor.id).eq("purpose","commission_paid").eq("status","posted")
   ]);
   for(const r of [incentives,collections,deposits,accruals,settlements])if(r.error)throw r.error;
   const incentiveRows=incentives.data||[];
   const totalEarned=incentiveRows.reduce((s:any,x:any)=>s+Number(x.amount||0),0);
   const earnedThisMonth=incentiveRows.filter((x:any)=>x.created_at>=monthStart).reduce((s:any,x:any)=>s+Number(x.amount||0),0);
   const cashCollected=(collections.data||[]).reduce((s:any,x:any)=>s+Number(x.amount||0),0);
   const cashDeposited=(deposits.data||[]).reduce((s:any,x:any)=>s+Number(x.amount||0),0);
   const cashHeld=cashCollected-cashDeposited;
   const incentiveAccrued=(accruals.data||[]).reduce((s:any,x:any)=>s+Number(x.amount||0),0);
   const incentivePaid=(settlements.data||[]).reduce((s:any,x:any)=>s+Number(x.amount||0),0);
   const pendingIncentive=incentiveAccrued-incentivePaid;
   return json({total_earned:totalEarned,earned_this_month:earnedThisMonth,cash_collected:cashCollected,cash_deposited:cashDeposited,cash_held:cashHeld,pending_incentive:pendingIncentive,net_payable_to_aquanic:cashHeld-pendingIncentive,recent_incentives:incentiveRows.slice(0,8)});
  }

  if(action==="list-orders"){
   if(deny(["manager","sales","delivery_manager","delivery_staff","partner","viewer"]))return json({error:"Not authorised"},403);
   let q=db.from("aquanic_orders").select("id,order_number,status,source,subtotal,delivery_fee,total_amount,jar_deposit_amount,payment_method,delivery_date,delivery_time_preference,delivery_location_url,customer_note,customer_phone_snapshot,created_at,assigned_to,assigned_at,confirmed_at,customer:aquanic_customers!aquanic_orders_customer_id_fkey(id,whatsapp_number,full_name),address:aquanic_addresses!aquanic_orders_address_id_fkey(id,flat_number,floor_number,building_name,street_address,area,landmark,city,postal_code,latitude,longitude,lift_available,distance_km,delivery_instructions),items:aquanic_order_items(id,product_id,product_name_snapshot,size_ltr_snapshot,quantity,unit_price,line_total)").order("created_at",{ascending:false}).limit(200);
   if(role==="delivery_staff")q=q.eq("assigned_to",actor.id);
   const {data,error}=await q;if(error)throw error;
   return json({orders:data||[],role});
  }

  if(action==="get-delivery-summary"){
   if(deny(["manager","delivery_manager","delivery_staff","partner"]))return json({error:"Not authorised"},403);
   const orderId=String(body.order_id||"");
   if(!orderId)return json({error:"Order is required"},400);
   const {data:order,error}=await db.from("aquanic_orders").select("id,order_number,status,assigned_to,total_amount,jar_deposit_amount,delivery_jar_deposit,delivery_empty_jars_expected,delivery_empty_jars_collected").eq("id",orderId).maybeSingle();
   if(error)throw error;if(!order)return json({error:"Order not found"},404);
   if((role==="delivery_staff")&&order.assigned_to!==actor.id)return json({error:"This order is not assigned to your account"},403);
   const expected=Number(order.delivery_empty_jars_expected||0);
   const currentDeposit=Number(order.delivery_jar_deposit??order.jar_deposit_amount??0);
   const baseTotal=Math.max(0,Number(order.total_amount||0)-Number(order.jar_deposit_amount||0));
   return json({order_id:order.id,expected_empty_jars:expected,empty_jars_collected:Number(order.delivery_empty_jars_collected||0),current_delivery_deposit:currentDeposit,base_total_amount:baseTotal,total_amount:Number(order.total_amount||0)});
  }

  if(action==="complete-delivery"){
   if(deny(["manager","delivery_manager","delivery_staff","partner"]))return json({error:"Not authorised"},403);
   const orderId=String(body.order_id||"");
   if(!orderId)return json({error:"Order is required"},400);
   const {data:order,error:orderError}=await db.from("aquanic_orders").select("id,order_number,status,assigned_to,customer_id,total_amount,jar_deposit_amount,delivery_jar_deposit,delivery_empty_jars_expected,delivery_empty_jars_collected,items:aquanic_order_items(product_id,quantity),address:aquanic_addresses!aquanic_orders_address_id_fkey(floor_number,lift_available)").eq("id",orderId).maybeSingle();
   if(orderError)throw orderError;if(!order)return json({error:"Order not found"},404);
   if((role==="delivery_staff")&&order.assigned_to!==actor.id)return json({error:"This order is not assigned to your account"},403);
   if(!["confirmed","preparing","out_for_delivery","delivered"].includes(order.status))return json({error:"Order is not ready for delivery completion"},409);
   if((role==="delivery_staff")&&order.status!=="out_for_delivery")return json({error:"Start the assigned delivery before completing it"},409);
   if(!order.customer_id||!order.items?.length)return json({error:"Order is missing customer or item details"},409);
   const fieldAgent=role==="delivery_staff";
   const holderType=order.assigned_to?"staff":"depot",holderId=order.assigned_to||null;
   const productIds=order.items.map((i:any)=>i.product_id).filter(Boolean);
   const {data:inventoryItems,error:itemsError}=await db.from("fieldflow_inventory_items").select("id,source_product_id,unit_label,is_returnable,name").in("source_product_id",productIds);
   if(itemsError)throw itemsError;
   const itemMap=new Map((inventoryItems||[]).map((i:any)=>[i.source_product_id,i]));
   const entries:any[]=[];
   for(const line of order.items){
    const inventoryItem=itemMap.get(line.product_id) as any;
    if(!inventoryItem)throw new Error("Inventory item mapping is missing for one or more ordered products");
    const qty=Number(line.quantity);
    entries.push({item_id:inventoryItem.id,condition:"filled",location_type:holderType,location_id:holderId,quantity_delta:-qty});
    entries.push({item_id:inventoryItem.id,condition:"filled",location_type:"customer",location_id:order.customer_id,quantity_delta:qty});
   }
   const emptyCount=Number(body.empty_jars_collected||0);
   if(!Number.isInteger(emptyCount)||emptyCount<0)return json({error:"Empty jar quantity must be a non-negative whole number"},400);
   if(emptyCount>0){
    let jarItemId=String(body.empty_jar_item_id||"");
    if(!jarItemId){const {data:jar,error:jarError}=await db.from("fieldflow_inventory_items").select("id").eq("unit_label","jar").eq("is_returnable",true).limit(1).maybeSingle();if(jarError)throw jarError;jarItemId=jar?.id||""}
    if(!jarItemId)return json({error:"Create a returnable jar inventory item before recording empty jar returns"},409);
    entries.push({item_id:jarItemId,condition:"empty",location_type:"customer",location_id:order.customer_id,quantity_delta:-emptyCount});
    entries.push({item_id:jarItemId,condition:"empty",location_type:holderType,location_id:holderId,quantity_delta:emptyCount});
   }
   const movementRef="DEL-"+order.order_number;
   const {data:existingMovement,error:movementLookupError}=await db.from("fieldflow_inventory_movements").select("id,status,proposed_entries").eq("reference",movementRef).maybeSingle();
   if(movementLookupError)throw movementLookupError;
   let movementId=existingMovement?.id||null;
   if(!movementId){
    const {data:movement,error}=await db.from("fieldflow_inventory_movements").insert({reference:movementRef,movement_type:"delivery",status:"pending",order_id:order.id,customer_id:order.customer_id,staff_user_id:order.assigned_to||actor.id,created_by:actor.id,note:"Delivery completion: "+order.order_number,proposed_entries:entries}).select("id,status,proposed_entries").single();
    if(error)throw error;movementId=movement.id;
    if(!fieldAgent){
     const {error:postError}=await db.rpc("post_fieldflow_inventory_entries",{p_movement_id:movementId,p_entries:entries});
     if(postError)throw postError;
     await db.from("fieldflow_inventory_movements").update({verified_by:actor.id}).eq("id",movementId);
    }
   }else if(existingMovement.status==="pending"&&role!=="delivery_staff"){
    const {error:postError}=await db.rpc("post_fieldflow_inventory_entries",{p_movement_id:movementId,p_entries:existingMovement.proposed_entries});
    if(postError)throw postError;
    await db.from("fieldflow_inventory_movements").update({verified_by:actor.id}).eq("id",movementId);
   }
   const amount=Number(body.amount_collected||0),mode=String(body.payment_mode||"cash");
   const emptyExpected=Number(order.delivery_empty_jars_expected||0);
   const emptyCollected=Number(body.empty_jars_collected||0);
   const jarDepositAdjustment=Number(body.jar_deposit_adjustment??order.delivery_jar_deposit??order.jar_deposit_amount??0);
   const baseOrderTotal=Math.max(0,Number(order.total_amount||0)-Number(order.jar_deposit_amount||0));
   const payableTotal=baseOrderTotal+jarDepositAdjustment;
   let paymentId:string|null=null;
   if(!Number.isInteger(emptyCollected)||emptyCollected<0||emptyCollected>emptyExpected)return json({error:"Empty jar return quantity must be between zero and the expected jar count"},400);
   const maxJarDeposit=Math.max(Number(order.jar_deposit_amount||0),emptyExpected*150);
   if(!Number.isFinite(jarDepositAdjustment)||jarDepositAdjustment<0||jarDepositAdjustment>maxJarDeposit)return json({error:"Invalid refundable jar deposit adjustment"},400);
   if(!Number.isFinite(amount)||amount<0||amount>payableTotal+0.01||!["cash","upi","bank","card","other","credit"].includes(mode)||(mode==="credit"&&amount!==0))return json({error:"Invalid payment collection details. For credit orders, select On credit and collect ₹0."},400);
   if(amount>0){
    const receipt="RCT-"+order.order_number;
    const {data:existingPayment,error:paymentLookupError}=await db.from("fieldflow_payments").select("*").eq("receipt_number",receipt).maybeSingle();
    if(paymentLookupError)throw paymentLookupError;
    paymentId=existingPayment?.id||null;
    if(!paymentId){
     const {data:payment,error}=await db.from("fieldflow_payments").insert({receipt_number:receipt,purpose:"order_payment",party_type:"customer",customer_id:order.customer_id,staff_user_id:order.assigned_to||null,order_id:order.id,direction:"in",payment_mode:mode,amount,description:"Delivery collection for "+order.order_number,collected_by:order.assigned_to||null,status:"pending"}).select().single();
     if(error)throw error;paymentId=payment.id;
     if(role!=="delivery_staff")await postPayment(db,payment,actor.id);
    }else if(existingPayment.status==="pending"&&role!=="delivery_staff"){
     await postPayment(db,existingPayment,actor.id);
    }
   }
   const {data:updated,error:updateError}=await db.from("aquanic_orders").update({status:"delivered",delivery_note:String(body.delivery_note||"").slice(0,1000),delivery_empty_jars_collected:emptyCollected,delivery_jar_deposit:jarDepositAdjustment,payment_method:mode==="credit"?"credit":order.payment_method,updated_at:new Date().toISOString()}).eq("id",order.id).select("id,order_number,status").single();
   if(updateError)throw updateError;
   let incentiveRecord:any=null;
   const incentiveStaffId=order.assigned_to||null;
   if(incentiveStaffId){
    const {data:existingIncentive,error:incentiveLookupError}=await db.from("aquanic_delivery_incentives").select("*").eq("order_id",order.id).maybeSingle();
    if(incentiveLookupError)throw incentiveLookupError;
    if(existingIncentive){incentiveRecord=existingIncentive;}
    else{
     const floorNumber=Math.max(0,Math.floor(Number(order.address?.floor_number||0)));
     const liftAvailable=order.address?.lift_available===true;
     const {data:incentiveSetting,error:incentiveSettingError}=await db.from("aquanic_delivery_incentive_settings").select("amount_per_floor").eq("id",1).maybeSingle();
     if(incentiveSettingError)throw incentiveSettingError;
     const rate=Number(incentiveSetting?.amount_per_floor??5);
     const commissionableFloors=liftAvailable?0:Math.max(0,floorNumber-1);
     const incentiveAmount=Number((commissionableFloors*rate).toFixed(2));
     let incentivePaymentId:string|null=null;
     if(incentiveAmount>0){
      const receipt="INC-"+order.order_number;
      const {data:existingCommissionPayment,error:commissionLookupError}=await db.from("fieldflow_payments").select("*").eq("receipt_number",receipt).maybeSingle();
      if(commissionLookupError)throw commissionLookupError;
      let commissionPayment=existingCommissionPayment;
      if(!commissionPayment){
       const {data:createdPayment,error:commissionInsertError}=await db.from("fieldflow_payments").insert({receipt_number:receipt,purpose:"commission_accrual",party_type:"staff",staff_user_id:incentiveStaffId,order_id:order.id,direction:"out",payment_mode:"cash",amount:incentiveAmount,description:"Floor incentive for "+order.order_number+" ("+floorNumber+" floor, no lift)",status:"pending"}).select().single();
       if(commissionInsertError)throw commissionInsertError;
       commissionPayment=createdPayment;
      }
      if(commissionPayment.status==="pending")await postPayment(db,commissionPayment,actor.id);
      incentivePaymentId=commissionPayment.id;
     }
     const {data:createdIncentive,error:incentiveInsertError}=await db.from("aquanic_delivery_incentives").insert({order_id:order.id,order_number:order.order_number,staff_user_id:incentiveStaffId,floor_number:floorNumber,lift_available:liftAvailable,commissionable_floors:commissionableFloors,rate_per_floor:rate,amount:incentiveAmount,payment_id:incentivePaymentId}).select().single();
     if(incentiveInsertError)throw incentiveInsertError;
     incentiveRecord=createdIncentive;
    }
   }
   return json({ok:true,order:updated,movement_id:movementId,payment_id:paymentId,incentive:incentiveRecord,payment_status:mode==="credit"?"credit":amount+0.01>=payableTotal?"paid":"partial",verification_required:role==="delivery_staff"});
  }

  if(action==="update-order"){
   const id=String(body.order_id||""),status=String(body.status||"");
   if(!id||!["received","confirmed","preparing","out_for_delivery","cancelled"].includes(status))return json({error:"Invalid order update. Use the delivery completion workflow to mark an order delivered."},400);
   if((role==="delivery_staff")&&status!=="out_for_delivery")return json({error:"Delivery staff can only start an assigned delivery; use Complete Delivery to close it"},403);
   if(deny(["manager","delivery_manager","delivery_staff","partner"]))return json({error:"Not authorised"},403);
   let q=db.from("aquanic_orders").update({status,updated_at:new Date().toISOString(),...(status==="confirmed"?{confirmed_at:new Date().toISOString()}:{}),...(body.delivery_note?{delivery_note:String(body.delivery_note).slice(0,1000)}:{})}).eq("id",id);
   if(role==="delivery_staff")q=q.eq("assigned_to",actor.id);
   const {data,error}=await q.select("id,order_number,status,assigned_to").maybeSingle();
   if(error)throw error;if(!data)return json({error:"Order not found or not assigned to your account"},404);
   return json({ok:true,order:data});
  }

  if(action==="assign-order"){
   if(deny(["manager","delivery_manager"]))return json({error:"Only managers can assign deliveries"},403);
   const orderId=String(body.order_id||""),userId=String(body.user_id||"");
   if(!orderId||!userId)return json({error:"Order and delivery staff are required"},400);
   const {data:target,error:targetError}=await db.from("fieldflow_members").select("user_id,full_name,role").eq("user_id",userId).eq("role","delivery_staff").eq("active",true).maybeSingle();
   if(targetError)throw targetError;if(!target)return json({error:"Choose an active delivery staff or partner account"},400);
   const {data,error}=await db.from("aquanic_orders").update({assigned_to:userId,assigned_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",orderId).select("id,order_number,assigned_to,assigned_at").maybeSingle();
   if(error)throw error;if(!data)return json({error:"Order not found"},404);
   return json({ok:true,order:data,delivery_staff:target});
  }

  if(action==="list-delivery-team"){
   if(deny(["manager","delivery_manager"]))return json({error:"Not authorised"},403);
   const {data,error}=await db.from("fieldflow_members").select("user_id,full_name,phone,role").eq("role","delivery_staff").eq("active",true).order("full_name");
   if(error)throw error;return json({users:data||[]});
  }

  if(action==="record-payment"){
   if(deny(["manager","accountant"]))return json({error:"Not authorised"},403);
   const purpose=String(body.purpose||"order_payment"),amount=Number(body.amount),mode=String(body.payment_mode||"cash");
   const allowedPurposes=["order_payment","jar_deposit","staff_deposit","supplier_payment","expense","commission_accrual","commission_paid","customer_refund"];
   if(!allowedPurposes.includes(purpose)||!Number.isFinite(amount)||amount<=0||!["cash","upi","bank","card","other"].includes(mode))return json({error:"Invalid payment details"},400);
   if(["order_payment","jar_deposit","customer_refund"].includes(purpose)&&!body.customer_id)return json({error:"Select a customer"},400);
   if(["staff_deposit","commission_accrual","commission_paid"].includes(purpose)&&!body.staff_user_id&&role!=="delivery_staff")return json({error:"Select a staff member"},400);
   const collectedBy=role==="delivery_staff"?actor.id:(body.collected_by||null);
   const staffUser=role==="delivery_staff"?actor.id:(body.staff_user_id||collectedBy||null);
   const partyType=["order_payment","jar_deposit","customer_refund"].includes(purpose)?"customer":["staff_deposit","commission_accrual","commission_paid"].includes(purpose)?"staff":purpose==="supplier_payment"?"supplier":"other";
   const direction=["order_payment","jar_deposit","staff_deposit"].includes(purpose)?"in":"out";
   const receipt=String(body.receipt_number||("RCT-"+Date.now().toString(36).toUpperCase()));
   const {data:payment,error}=await db.from("fieldflow_payments").insert({receipt_number:receipt,purpose,party_type:partyType,customer_id:body.customer_id||null,staff_user_id:staffUser,order_id:body.order_id||null,direction,payment_mode:mode,amount,reference:body.reference||null,description:String(body.description||purpose).slice(0,500),collected_by:collectedBy,status:"pending"}).select().single();
   if(error)throw error;
   if(role!=="delivery_staff"){
    await postPayment(db,payment,actor.id);
    const {data:posted}=await db.from("fieldflow_payments").select("*").eq("id",payment.id).single();
    return json({ok:true,payment:posted},201);
   }
   return json({ok:true,payment,status:"pending_verification"},201);
  }

  if(action==="verify-payment"){
   if(deny(["manager","accountant"]))return json({error:"Not authorised"},403);
   const id=String(body.payment_id||"");
   const {data:payment,error}=await db.from("fieldflow_payments").select("*").eq("id",id).eq("status","pending").maybeSingle();
   if(error)throw error;if(!payment)return json({error:"Pending payment not found"},404);
   const journal=await postPayment(db,payment,actor.id);
   return json({ok:true,journal_id:journal.journal_id,payment_id:id});
  }

  if(action==="list-leads"){
   if(deny(["manager","sales","viewer"]))return json({error:"Not authorised"},403);
   const {data,error}=await db.from("aquanic_leads").select("id,lead_status,wants_daily_delivery,daily_20l_quantity,daily_5l_quantity,preferred_delivery_time,preferred_start_date,notes,created_at,customer:aquanic_customers(id,full_name,whatsapp_number),address:aquanic_addresses(id,area,building_name,street_address,city)").order("created_at",{ascending:false}).limit(500);
   if(error)throw error;return json({leads:data||[]});
  }

  if(action==="create-lead"){
   if(deny(["manager","sales"]))return json({error:"Not authorised"},403);
   const name=String(body.full_name||"").trim(),phone=String(body.whatsapp_number||"").replace(/\D/g,"");
   if(name.length<2||!/^\d{8,15}$/.test(phone))return json({error:"Enter a valid name and WhatsApp number"},400);
   const {data:customer,error:customerError}=await db.from("aquanic_customers").upsert({full_name:name,whatsapp_number:phone},{onConflict:"whatsapp_number"}).select("id").single();
   if(customerError)throw customerError;
   const {data:lead,error}=await db.from("aquanic_leads").insert({customer_id:customer.id,lead_status:"new",wants_daily_delivery:body.wants_daily_delivery===true,daily_20l_quantity:Math.max(0,Number(body.daily_20l_quantity||0)),daily_5l_quantity:Math.max(0,Number(body.daily_5l_quantity||0)),preferred_delivery_time:body.preferred_delivery_time||null,preferred_start_date:body.preferred_start_date||null,notes:String(body.notes||"").slice(0,2000)}).select().single();
   if(error)throw error;return json({lead},201);
  }

  if(action==="update-lead-status"){
   if(deny(["manager","sales"]))return json({error:"Not authorised"},403);
   const id=String(body.lead_id||""),status=String(body.lead_status||"");
   if(!id||!["new","contacted","converted","inactive"].includes(status))return json({error:"Invalid lead status"},400);
   const {data,error}=await db.from("aquanic_leads").update({lead_status:status,updated_at:new Date().toISOString()}).eq("id",id).select("id,lead_status").maybeSingle();
   if(error)throw error;if(!data)return json({error:"Lead not found"},404);return json({lead:data});
  }

  if(action==="list-customers"){
   if(deny(["manager","sales","delivery_manager","accountant","viewer"]))return json({error:"Not authorised"},403);
   const {data,error}=await db.from("aquanic_customers").select("id,whatsapp_number,full_name,created_at,addresses:aquanic_addresses(id,label,flat_number,floor_number,building_name,street_address,area,landmark,city,postal_code,latitude,longitude,lift_available,is_default)").order("created_at",{ascending:false}).limit(500);
   if(error)throw error;return json({customers:data||[]});
  }

  if(action==="create-customer"){
   if(deny(["manager","sales"]))return json({error:"Not authorised"},403);
   const phone=String(body.whatsapp_number||"").replace(/\D/g,""),name=String(body.full_name||"").trim();
   if(!/^\d{8,15}$/.test(phone)||name.length<2)return json({error:"Enter a valid name and WhatsApp number"},400);
   const {data,error}=await db.from("aquanic_customers").upsert({whatsapp_number:phone,full_name:name},{onConflict:"whatsapp_number"}).select().single();
   if(error)throw error;return json({customer:data});
  }

  if(action==="create-inventory-item"){
   if(deny(["inventory_manager","manager"]))return json({error:"Only inventory managers can add items"},403);
   const sku=String(body.sku||"").trim().toUpperCase(),name=String(body.name||"").trim(),unit=String(body.unit_label||"piece").trim();
   if(!/^[A-Z0-9_-]{2,40}$/.test(sku)||name.length<2||unit.length<2)return json({error:"Enter a valid SKU, item name and unit"},400);
   const {data,error}=await db.from("fieldflow_inventory_items").insert({sku,name,category:String(body.category||"container"),unit_label:unit,is_returnable:body.is_returnable!==false,tracks_condition:body.tracks_condition!==false,reorder_level:Math.max(0,Number(body.reorder_level||0))}).select().single();
   if(error)throw error;return json({item:data},201);
  }

  if(action==="list-inventory"){
   if(deny(["manager","delivery_manager","delivery_staff","inventory_manager","accountant","viewer"]))return json({error:"Not authorised"},403);
   const [items,balances,movements]=await Promise.all([
    db.from("fieldflow_inventory_items").select("*").eq("active",true).order("name"),
    db.from("fieldflow_inventory_balances").select("*"),
    db.from("fieldflow_inventory_movements").select("id,reference,movement_type,status,staff_user_id,customer_id,note,created_at,posted_at,proposed_entries").order("created_at",{ascending:false}).limit(100)
   ]);
   for(const r of [items,balances,movements])if(r.error)throw r.error;
   let visibleBalances=balances.data||[],visibleMovements=movements.data||[];
   if(role==="delivery_staff"){visibleBalances=visibleBalances.filter(x=>x.location_type==="staff"&&x.location_id===actor.id);visibleMovements=visibleMovements.filter(x=>x.staff_user_id===actor.id)}
   return json({items:items.data||[],balances:visibleBalances,movements:visibleMovements});
  }

  if(action==="create-inventory-movement"){
   if(deny(["manager","delivery_manager","delivery_staff","partner","inventory_manager"]))return json({error:"Not authorised"},403);
   const movementType=String(body.movement_type||"");
   const entries=body.entries;
   if(!["opening","purchase","refill","delivery","customer_return","staff_transfer","adjustment","damage","write_off","stock_take"].includes(movementType)||!Array.isArray(entries)||entries.length<1||entries.length>100)return json({error:"Invalid inventory movement"},400);
   const fieldAgent=role==="delivery_staff";
    const staffId=fieldAgent?actor.id:String(body.staff_user_id||"")||null;
   if(role==="delivery_staff"){
    if(movementType!=="staff_transfer"||entries.length!==2||body.customer_id||body.order_id)return json({error:"Delivery staff can only submit a filled-stock handover from depot to their own stock"},403);
    const from=entries.find((e:any)=>e.location_type==="depot"&&e.condition==="filled"&&Number(e.quantity_delta)<0);
    const to=entries.find((e:any)=>e.location_type==="staff"&&e.location_id===actor.id&&e.condition==="filled"&&Number(e.quantity_delta)>0);
    if(!from||!to||from.item_id!==to.item_id||Math.abs(Number(from.quantity_delta))!==Number(to.quantity_delta)||!Number.isInteger(Number(to.quantity_delta)))return json({error:"Invalid depot-to-staff filled-stock transfer"},400);
    if(body.staff_user_id&&body.staff_user_id!==actor.id)return json({error:"You can only submit your own stock movement"},403);
   }
   const ref=String(body.reference||("INV-"+Date.now().toString(36).toUpperCase()));
   const {data:movement,error}=await db.from("fieldflow_inventory_movements").insert({reference:ref,movement_type:movementType,status:"pending",order_id:body.order_id||null,customer_id:body.customer_id||null,staff_user_id:staffId,created_by:actor.id,note:String(body.note||"").slice(0,1000),proposed_entries:entries,metadata:body.metadata||{}}).select().single();
   if(error)throw error;
   if(role!=="delivery_staff"){
    const {error:postError}=await db.rpc("post_fieldflow_inventory_entries",{p_movement_id:movement.id,p_entries:entries});
    if(postError){await db.from("fieldflow_inventory_movements").update({status:"rejected",note:"Posting failed: "+postError.message.slice(0,500)}).eq("id",movement.id);throw postError;}
    await db.from("fieldflow_inventory_movements").update({verified_by:actor.id}).eq("id",movement.id);
   }
   return json({ok:true,movement_id:movement.id,status:fieldAgent?"pending":"posted"},201);
  }

  if(action==="verify-inventory-movement"){
   if(deny(["manager","inventory_manager"]))return json({error:"Not authorised"},403);
   const id=String(body.movement_id||"").trim();
   if(!id)return json({error:"Select a movement to verify, then try again."},400);
   const {data:movement,error}=await db.from("fieldflow_inventory_movements").select("id,reference,status,proposed_entries").eq("id",id).maybeSingle();
   if(error)throw error;
   if(!movement)return json({error:"This movement no longer exists. Refresh the register and select it again."},404);
   if(movement.status==="posted")return json({ok:true,already_posted:true,movement:{id,reference:movement.reference,status:"posted"}});
   if(movement.status!=="pending")return json({error:"Only pending movements can be verified. Refresh the register to see its current status."},409);
   if(!Array.isArray(movement.proposed_entries)||movement.proposed_entries.length===0)return json({error:"This movement has no stock entries. It cannot be posted; contact the administrator."},422);

   // Check every source location before posting so a missing/insufficient balance is explained clearly.
   const grouped=new Map<string,{item_id:string;condition:string;location_type:string;location_id:string|null;delta:number}>();
   for(const entry of movement.proposed_entries){
    const itemId=String(entry?.item_id||""),condition=String(entry?.condition||""),locationType=String(entry?.location_type||""),locationId=entry?.location_id?String(entry.location_id):null,delta=Number(entry?.quantity_delta);
    if(!itemId||!["empty","filled","damaged","unclassified"].includes(condition)||!["depot","customer","staff","refill"].includes(locationType)||!Number.isInteger(delta)||delta===0)return json({error:"This movement contains an invalid stock line. Refresh the register and contact the administrator."},422);
    const key=[itemId,condition,locationType,locationId||"depot"].join("|");
    const current=grouped.get(key)||{item_id:itemId,condition,location_type:locationType,location_id:locationId,delta:0};
    current.delta+=delta;grouped.set(key,current);
   }
   for(const line of grouped.values()){
    if(line.delta>=0)continue;
    let balanceQuery=db.from("fieldflow_inventory_balances").select("quantity_on_hand").eq("item_id",line.item_id).eq("condition",line.condition).eq("location_type",line.location_type);
    balanceQuery=line.location_id?balanceQuery.eq("location_id",line.location_id):balanceQuery.is("location_id",null);
    const {data:balance,error:balanceError}=await balanceQuery.maybeSingle();
    if(balanceError)throw balanceError;
    const available=Number(balance?.quantity_on_hand||0),required=Math.abs(line.delta);
    if(available<required){
     const {data:item}=await db.from("fieldflow_inventory_items").select("name").eq("id",line.item_id).maybeSingle();
     const place=line.location_type==="depot"?"the depot":line.location_type==="staff"?"the delivery staff stock":line.location_type==="customer"?"the customer stock":"the refill area";
     return json({error:"Cannot verify "+movement.reference+". "+(item?.name||"Item")+" has only "+available+" "+line.condition+" units at "+place+", but this movement needs "+required+". Record the actual opening stock or verify the incoming stock transfer first, then retry."},409);
    }
   }
   const {data,error:postError}=await db.rpc("post_fieldflow_inventory_entries",{p_movement_id:id,p_entries:movement.proposed_entries});
   if(postError)throw postError;
   const {error:verifyError}=await db.from("fieldflow_inventory_movements").update({verified_by:actor.id}).eq("id",id);
   if(verifyError)throw verifyError;
   return json({ok:true,movement:data});
  }

  if(action==="list-ledger"){
   if(deny(["manager","accountant","viewer","delivery_staff","partner"]))return json({error:"Not authorised"},403);
   const kind=String(body.kind||"customer"),id=String(body.party_id||"");
   if(!id)return json({error:"Party ID is required"},400);
   if(kind==="customer"){
    if(role==="delivery_staff")return json({error:"Delivery staff can only view their own statement"},403);
    const {data,error}=await db.from("fieldflow_customer_ledger").select("*").eq("customer_id",id).order("entry_date",{ascending:true});
    if(error)throw error;return json({entries:data||[]});
   }
   if(kind==="staff"){
    if((role==="delivery_staff")&&id!==actor.id)return json({error:"You can only view your own staff statement"},403);
    const {data,error}=await db.from("fieldflow_staff_ledger").select("*").eq("staff_user_id",id).order("entry_date",{ascending:true});
    if(error)throw error;return json({entries:data||[]});
   }
   return json({error:"Unknown ledger type"},400);
  }

  if(action==="list-account-staff"){
   if(deny(["manager","accountant"]))return json({error:"Not authorised"},403);
   const {data,error}=await db.from("fieldflow_members").select("user_id,full_name,role,phone").eq("active",true).order("full_name");
   if(error)throw error;return json({staff:data||[]});
  }
   if(action==="get-profit-loss-summary"){
    if(deny(["manager","accountant"]))return json({error:"Not authorised"},403);
    const fromDate=body.from_date?String(body.from_date):null;
    const toDate=body.to_date?String(body.to_date):null;
    if((fromDate&&!/^\d{4}-\d{2}-\d{2}$/.test(fromDate))||(toDate&&!/^\d{4}-\d{2}-\d{2}$/.test(toDate))||(fromDate&&toDate&&fromDate>toDate))return json({error:"Invalid profit and loss date range"},400);
    const {data,error}=await db.rpc("fieldflow_profit_loss_summary",{p_from_date:fromDate,p_to_date:toDate});
    if(error)throw error;
    const row=Array.isArray(data)?data[0]:data;
    return json({total_income:Number(row?.total_income||0),total_expenses:Number(row?.total_expenses||0),net_profit:Number(row?.net_profit||0),from_date:fromDate,to_date:toDate});
   }


  if(action==="list-payments"){
   if(deny(["manager","delivery_manager","delivery_staff","accountant","viewer"]))return json({error:"Not authorised"},403);
   let q=db.from("fieldflow_payments").select("*,customer:aquanic_customers(id,full_name,whatsapp_number)").order("created_at",{ascending:false}).limit(200);
   if(role==="delivery_staff")q=q.eq("collected_by",actor.id);
   const {data,error}=await q;if(error)throw error;return json({payments:data||[]});
  }

  if(action==="list-whatsapp-rules"||action==="list-whatsapp-outbox"){
   if(deny(["manager"]))return json({error:"Not authorised"},403);
   if(action==="list-whatsapp-rules"){
    const {data,error}=await db.from("fieldflow_whatsapp_rules").select("*").order("event_key");
    if(error)throw error;return json({rules:data||[]});
   }
   const {data,error}=await db.from("fieldflow_whatsapp_outbox").select("*").order("created_at",{ascending:false}).limit(200);
   if(error)throw error;return json({events:data||[]});
  }

  if(action==="save-whatsapp-rule"){
   if(deny(["manager"]))return json({error:"Not authorised"},403);
   const eventKey=String(body.event_key||""),templateName=String(body.template_name||"").trim(),language=String(body.language_code||"en_US");
   if(!/^[a-z0-9_]{2,80}$/.test(eventKey)||!/^[a-z0-9_]{1,128}$/i.test(templateName)||!/^[a-z]{2}_[A-Z]{2}$/.test(language))return json({error:"Enter a valid event key, approved template name and locale (e.g. en_US)"},400);
   const components=Array.isArray(body.components)?body.components:[];
   const {data,error}=await db.from("fieldflow_whatsapp_rules").upsert({event_key:eventKey,template_name:templateName,language_code:language,components,active:body.active!==false,updated_by:actor.id,updated_at:new Date().toISOString()},{onConflict:"event_key"}).select().single();
   if(error)throw error;await db.from("fieldflow_whatsapp_outbox").update({status:"pending",next_attempt_at:new Date().toISOString(),locked_at:null,last_error:null}).eq("event_key",eventKey).eq("status","needs_template");return json({rule:data});
  }

  if(action==="retry-whatsapp-event"){
   if(deny(["manager"]))return json({error:"Not authorised"},403);
   const id=String(body.event_id||"");
   const {data,error}=await db.from("fieldflow_whatsapp_outbox").update({status:"pending",next_attempt_at:new Date().toISOString(),locked_at:null,last_error:null}).eq("id",id).in("status",["failed","needs_template"]).select("id,status").maybeSingle();
   if(error)throw error;if(!data)return json({error:"Event not found or not retryable"},404);return json({ok:true,event:data});
  }


  if(action==="partner-summary"){
   if(role!=="admin")return json({error:"Not authorised"},403);
   const partnerId=role==="delivery_staff"?actor.id:String(body.user_id||actor.id);
   const {data:share,error:shareError}=await db.from("fieldflow_partner_shares").select("share_percent").eq("user_id",partnerId).maybeSingle();
   if(shareError)throw shareError;
   const {data:monthly,error:monthlyError}=await db.from("fieldflow_monthly_profit_summary").select("*").order("month_start",{ascending:false}).limit(12);
   if(monthlyError)throw monthlyError;
   const {data:settlements,error:settlementError}=await db.from("fieldflow_partner_settlements").select("*").eq("partner_user_id",partnerId).order("settlement_date",{ascending:false}).limit(100);
   if(settlementError)throw settlementError;
   const percent=Number(share?.share_percent||0);
   const rows=(monthly||[]).map((m:any)=>({...m,share_percent:percent,estimated_share:Math.max(0,Number(m.net_profit||0))*percent/100}));
   return json({share_percent:percent,monthly:rows,settlements:settlements||[]});
  }


  if(action==="list-team"){
   if(deny(["manager"]))return json({error:"Not authorised"},403);
   const {data,error}=await db.from("fieldflow_members").select("user_id,full_name,phone,role,active,created_at").order("created_at");
   if(error)throw error;
   const team=await Promise.all((data||[]).map(async m=>{const {data:u}=await db.auth.admin.getUserById(m.user_id);return {...m,role:m.role==="admin"?"admin":"delivery_staff",email:u?.user?.email||""}}));
   return json({members:team});
  }

  if(action==="invite-member"){
   if(role!=="admin")return json({error:"Only the administrator can invite team members"},403);
   const name=String(body.full_name||"").trim(),email=String(body.email||"").trim().toLowerCase(),newRole=String(body.role||"");
   if(name.length<2||!/^\S+@\S+\.\S+$/.test(email)||!roles.includes(newRole))return json({error:"Enter a valid name, email and role"},400);

    
    const {data:invited,error:inviteError}=await db.auth.admin.inviteUserByEmail(email,{data:{full_name:name}});
   if(inviteError)throw inviteError;if(!invited.user)return json({error:"Invitation was not created"},500);
   const {error:memberInsertError}=await db.from("fieldflow_members").insert({user_id:invited.user.id,full_name:name,role:newRole,active:true,created_by:actor.id});
   if(memberInsertError){await db.auth.admin.deleteUser(invited.user.id);throw memberInsertError;}

   return json({ok:true,member:{user_id:invited.user.id,email,full_name:name,role:newRole}},201);
  }

  if(action==="update-member"){
   if(role!=="admin")return json({error:"Only the administrator can update team roles"},403);
   const id=String(body.user_id||"");
   if(!id||id===actor.id)return json({error:"You cannot change your own membership"},400);
   const {data:target,error:targetError}=await db.from("fieldflow_members").select("user_id,role,active").eq("user_id",id).maybeSingle();
   if(targetError)throw targetError;if(!target)return json({error:"Team member not found"},404);
   const updates:Record<string,unknown>={};
   if(typeof body.active==="boolean")updates.active=body.active;
   if(body.role!==undefined){const nextRole=String(body.role);if(!roles.includes(nextRole))return json({error:"Choose Admin or Delivery Boy"},400);updates.role=nextRole;}
   if(body.full_name!==undefined)updates.full_name=String(body.full_name).trim();
   if(!Object.keys(updates).length)return json({error:"No changes provided"},400);
   const removingAdmin=target.role==="admin"&&(updates.active===false||(typeof updates.role==="string"&&updates.role!=="admin"));
   if(removingAdmin){
    const {count,error:countError}=await db.from("fieldflow_members").select("user_id",{count:"exact",head:true}).eq("role","admin").eq("active",true).neq("user_id",id);
    if(countError)throw countError;
    if((count||0)<1)return json({error:"At least one other active administrator must remain before this account can be deactivated or changed."},409);
   }
   if(Object.keys(updates).length){
    const {data,error}=await db.from("fieldflow_members").update({...updates,updated_at:new Date().toISOString()}).eq("user_id",id).select().maybeSingle();
    if(error)throw error;if(!data)return json({error:"Team member not found"},404);return json({member:data});
   }
   return json({ok:true});
  }

  if(action==="resolve-map-link"){
   if(deny(["manager","sales"]))return json({error:"Not authorised"},403);
   const raw=String(body.url||"").trim();
   let input:URL;
   try{input=new URL(raw)}catch{return json({error:"Enter a valid secure map link"},400)}
   const mapHosts=["google.com","maps.google.com","maps.app.goo.gl","goo.gl","apple.com","maps.apple.com","openstreetmap.org","www.openstreetmap.org","osm.org","bing.com","maps.bing.com","waze.com","www.waze.com","yandex.com","maps.yandex.com","here.com","wego.here.com"];
   const isMapHost=(host:string)=>mapHosts.some(domain=>host===domain||host.endsWith("."+domain));
   if(input.protocol!=="https:"||!input.hostname||input.username||input.password||!isMapHost(input.hostname))return json({error:"Use a secure Google Maps, Apple Maps, OpenStreetMap, Bing Maps, Waze, Yandex Maps or HERE Maps link"},400);
   const extract=(value:string)=>{
    const patterns=[/@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,/[?&](?:q|query|ll|destination|center|mlat)=(-?\d{1,2}\.\d+)(?:%2C|,|%252C|%3B|;|%20|\+|\/)+(-?\d{1,3}\.\d+)/i,/[?&](?:lat|latitude)=(-?\d{1,2}\.\d+)[^#&]*(?:lon|lng|longitude)=(-?\d{1,3}\.\d+)/i,/[?&]cp=(-?\d{1,2}\.\d+)~(-?\d{1,3}\.\d+)/i,/#map=\d+(?:\.\d+)?\/(-?\d{1,2}\.\d+)\/(-?\d{1,3}\.\d+)/i];
    for(const pattern of patterns){const match=value.match(pattern);if(match){const latitude=Number(match[1]),longitude=Number(match[2]);if(Number.isFinite(latitude)&&Number.isFinite(longitude)&&latitude>=-90&&latitude<=90&&longitude>=-180&&longitude<=180)return {latitude,longitude}}}
    return null;
   };
   let resolved=input.toString();
   let coordinates=extract(raw);
   if(!coordinates){
    try{const response=await fetch(resolved,{redirect:"follow",headers:{"User-Agent":"Mozilla/5.0 Fieldflow map resolver"}});resolved=response.url||resolved;}catch{return json({error:"Could not open this map link. Paste a full share link or enter the location coordinates."},400)}
    let finalUrl:URL;try{finalUrl=new URL(resolved)}catch{return json({error:"The map provider returned an invalid link"},400)}
    if(finalUrl.protocol!=="https:"||!isMapHost(finalUrl.hostname))return json({error:"The link did not resolve to a supported secure map provider"},400);
    coordinates=extract(resolved+" "+finalUrl.hash);
   }
   if(!coordinates)return json({error:"Could not extract coordinates from this map link. Use a full location share link or enter latitude and longitude manually."},400);
   return json({...coordinates,resolved_url:resolved});
  }
  return json({error:"Unknown Fieldflow action"},400);
 }catch(error){
  console.error("fieldflow-api:",error);
  return json({error:error instanceof Error?error.message:"Fieldflow request failed"},500);
 }
});