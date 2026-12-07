(() => {
  const config = window.FIELDFLOW_CONFIG || {supabaseUrl:"",supabaseAnonKey:"",previewMode:true};
  const supabaseClient = window.supabase?.createClient && config.supabaseUrl && config.supabaseAnonKey
    ? window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, {auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}})
    : null;
  window.FieldflowSupabase = supabaseClient;
  const $ = (s,root=document) => root.querySelector(s);
  const $$ = (s,root=document) => [...root.querySelectorAll(s)];
  const content = $("#pageContent");
  const dashboardMarkup = content.innerHTML;
  const toast = $("#toast");
  const modal = $("#modalBackdrop");
  let activePage = "dashboard";
  let toastTimer;
  const moduleInfo = {
    orders:["Orders","Manage incoming orders, confirmations, fulfilment and cancellations."],
    pos:["Point of sale","Create counter sales, build a bill and record customer orders."],
    customers:["Customers","Customer directory, contact details, delivery addresses and account history."],
    leads:["Leads","Capture enquiries, follow up and convert prospects into customers."],
    delivery:["Delivery","Plan delivery runs, assign staff and track completion and collections."],
    inventory:["Inventory & jars","Warehouse stock, reusable jar custody, movements and reconciliation."],
    products:["Products & pricing","Manage your product catalogue, units, taxes and customer-specific pricing."],
    suppliers:["Suppliers & purchases","Supplier directory, purchase orders, approvals and goods receipts."],
    accounts:["Accounts","Payments, receipts, expenses, vouchers, ledgers and reconciliation."],
    reports:["Reports","Operational, sales, inventory and financial performance reports."],
    staff:["Staff & permissions","Manage team members, roles and module-level permissions."],
    settings:["Settings","Workspace profile, financial year, preferences and integrations."]
  };
  const demoRows = {
    orders:[["AQ-2612-00128","Rahul Kulkarni","08 Dec 2026","₹450","Delivered"],["AQ-2612-00127","Shweta Patil","08 Dec 2026","₹300","Out for delivery"],["AQ-2612-00126","Akash More","08 Dec 2026","₹600","Pending"],["AQ-2612-00125","Priya Joshi","07 Dec 2026","₹150","Delivered"]],
    customers:[["CUS-000846","Rahul Kulkarni","98765 43210","Kothrud, Pune","Active"],["CUS-000845","Shweta Patil","98220 12345","Bavdhan, Pune","Active"],["CUS-000844","Akash More","98900 11223","Baner, Pune","Active"],["CUS-000843","Priya Joshi","97654 32109","Aundh, Pune","Active"]],
    products:[["AQ-W20","Aquanic Water Jar 20L","Jar","₹50","Active"],["AQ-J20","Reusable Jar Deposit","Piece","₹150","Active"],["AQ-W05","Aquanic Water 5L","Bottle","₹35","Active"]],
    leads:[["LD-00128","Meera Deshmukh","98901 23456","Pashan","New"],["LD-00127","Sai Residency","98220 99887","Bavdhan","Follow-up"],["LD-00126","Om Enterprises","97654 45678","Baner","Qualified"]],
    delivery:[["RUN-0261","Rahul Kulkarni","Kothrud · 3 jars","Ramesh","Out for delivery"],["RUN-0260","Shweta Patil","Bavdhan · 2 jars","Sagar","Assigned"],["RUN-0259","Priya Joshi","Aundh · 1 jar","Ramesh","Completed"]],
    suppliers:[["SUP-00012","ClearDrop Water Supply","98220 11111","Pune","Active"],["SUP-00011","Aqua Packaging Co.","98220 22222","Pimpri","Active"]]
  };
  function notify(message){toast.textContent=message;toast.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.classList.remove("show"),2800)}
  function setDatabaseStatus(label,ok){const button=$("#connectInfo");if(button){button.textContent=label;button.dataset.state=ok===true?"connected":ok===false?"error":"checking";}}
  function titleCase(s){return s.replace(/\b\w/g,c=>c.toUpperCase())}
  function setPage(page){
    if(page!=="dashboard"&&!moduleInfo[page])return;
    activePage=page;
    $$(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.page===page));
    $("#crumbTitle").textContent=page==="dashboard"?"Dashboard":moduleInfo[page][0];
    if(page==="dashboard"){location.hash="";renderDashboard();return}
    location.hash=page;
    renderModule(page);
    $("#sidebar").classList.remove("open");
    $(".mobile-overlay")?.classList.remove("show");
  }
  function renderDashboard(){
    if(!$("#statsGrid")){content.innerHTML=dashboardMarkup;bindDashboardActions();}
  }
  function tableMarkup(page){
    const rows=sessionStorage.getItem("fieldflow_token")?[]:(demoRows[page]||[]);
    if(!rows.length)return '<div class="empty-state"><strong>Nothing to show yet</strong><p>Your live records will appear here when available.</p></div>';
    const headers=page==="orders"?["ORDER ID","CUSTOMER","DATE","AMOUNT","STATUS"]:page==="customers"?["CUSTOMER ID","CUSTOMER","PHONE","LOCATION","STATUS"]:page==="products"?["SKU","PRODUCT","UNIT","SELLING PRICE","STATUS"]:page==="leads"?["LEAD ID","NAME","PHONE","AREA","STAGE"]:page==="delivery"?["RUN ID","CUSTOMER","DELIVERY","ASSIGNED TO","STATUS"]:["SUPPLIER ID","SUPPLIER","PHONE","LOCATION","STATUS"];
    return '<table><thead><tr>'+headers.map(h=>'<th>'+h+'</th>').join("")+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map((v,i)=>'<td>'+(i===0?'<b class="order-id">'+v+'</b>':i===row.length-1?'<span class="pill '+(String(v).toLowerCase().includes("deliver")||v==="Active"?"delivered":String(v).toLowerCase().includes("progress")||v==="Follow-up"?"in-progress":"pending")+'">'+v+'</span>':v)+'</td>').join("")+'</tr>').join("")+'</tbody></table>';
  }
  function escapeHtml(value){return String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));}
  async function loadModuleData(page){
    if(!supabaseClient||!sessionStorage.getItem("fieldflow_token"))return;
    const definitions={
      customers:{query:()=>supabaseClient.from("customers").select("id,code,name,phone,status,customer_addresses(area,city)").order("created_at",{ascending:false}).limit(50),headers:["CUSTOMER ID","CUSTOMER","PHONE","LOCATION","STATUS"],map:r=>[r.code,r.name,r.phone,r.customer_addresses?.[0]?.area||r.customer_addresses?.[0]?.city||"—",r.status]},
      products:{query:()=>supabaseClient.from("products").select("sku,name,status,unit:units(name),prices:product_prices(price,valid_from,valid_until)").order("name").limit(50),headers:["SKU","PRODUCT","UNIT","SELLING PRICE","STATUS"],map:r=>{const p=(r.prices||[]).filter(x=>x.valid_from<=new Date().toISOString().slice(0,10)&&(!x.valid_until||x.valid_until>=new Date().toISOString().slice(0,10))).sort((a,b)=>b.valid_from.localeCompare(a.valid_from))[0];return [r.sku,r.name,r.unit?.name||"—",p?"₹"+Number(p.price).toLocaleString("en-IN"):"—",r.status]}},
      orders:{query:()=>supabaseClient.from("orders").select("order_number,customer:customers(name),ordered_at,grand_total,status").order("ordered_at",{ascending:false}).limit(50),headers:["ORDER ID","CUSTOMER","ORDERED AT","TOTAL","STATUS"],map:r=>[r.order_number,r.customer?.name||"—",r.ordered_at?new Date(r.ordered_at).toLocaleDateString("en-IN"):"—","₹"+Number(r.grand_total||0).toLocaleString("en-IN"),r.status]},
      suppliers:{query:()=>supabaseClient.from("suppliers").select("code,name,phone,address,status").order("created_at",{ascending:false}).limit(50),headers:["SUPPLIER ID","SUPPLIER","PHONE","LOCATION","STATUS"],map:r=>[r.code,r.name,r.phone||"—",r.address||"—",r.status]},
      inventory:{query:()=>supabaseClient.from("jar_balances").select("holder_type,holder_id,condition,quantity,jar_type:jar_types(name)").order("holder_type").limit(100),headers:["JAR TYPE","HOLDER","CONDITION","QUANTITY"],map:r=>[r.jar_type?.name||"Reusable jar",r.holder_type+(r.holder_id?" #"+r.holder_id:""),r.condition,r.quantity]},
      leads:{query:()=>supabaseClient.from("leads").select("lead_number,name,phone,area,status").order("created_at",{ascending:false}).limit(50),headers:["LEAD ID","NAME","PHONE","AREA","STAGE"],map:r=>[r.lead_number,r.name,r.phone||"—",r.area||"—",r.status]},
      accounts:{query:()=>supabaseClient.from("expenses").select("expense_number,category,amount,expense_date,notes").order("expense_date",{ascending:false}).limit(50),headers:["EXPENSE ID","CATEGORY","AMOUNT","DATE","NOTES"],map:r=>[r.expense_number,r.category,"₹"+Number(r.amount).toLocaleString("en-IN"),r.expense_date,r.notes||"—"]}
    };
    const def=definitions[page];
    const table=$("#moduleTable");if(!table)return;
    if(!def){const status=$("#moduleConnectionStatus");if(status)status.textContent=supabaseClient?"Database online · module setup pending":"Database unavailable";return;}
    table.innerHTML='<div class="empty-state"><strong>Loading records…</strong><p>Fetching your authorised workspace data.</p></div>';
    try{
      const {data:rows,error}=await def.query();
      if(error)throw error;
      const status=$("#moduleConnectionStatus");if(status)status.textContent="Database connected · live data";
      if(!rows.length){table.innerHTML='<div class="empty-state"><strong>No records found</strong><p>Your live workspace has no records in this module yet.</p></div>';return;}
      table.innerHTML='<table><thead><tr>'+def.headers.map(h=>'<th>'+h+'</th>').join("")+'</tr></thead><tbody>'+rows.map(record=>'<tr>'+def.map(record).map((value,index)=>'<td>'+(index===0?'<b class="order-id">'+escapeHtml(value)+'</b>':index===def.headers.length-1&&["STATUS","STAGE"].includes(def.headers[index])?'<span class="pill '+(String(value).toLowerCase()==="active"||String(value).toLowerCase()==="confirmed"||String(value).toLowerCase()==="delivered"?"delivered":"pending")+'">'+escapeHtml(value)+'</span>':escapeHtml(value))+'</td>').join("")+'</tr>').join("")+'</tbody></table>';
    }catch(error){const status=$("#moduleConnectionStatus");if(status)status.textContent="Database query failed";table.innerHTML='<div class="empty-state"><strong>Could not load records</strong><p>'+escapeHtml(error.message)+'</p></div>';}
  }
  async function loadStaffData(){
    const table=$("#moduleTable"),status=$("#moduleConnectionStatus");
    if(!table||!supabaseClient||!sessionStorage.getItem("fieldflow_token"))return;
    table.innerHTML='<div class="empty-state"><strong>Loading team…</strong><p>Fetching Aquanic team members and role permissions.</p></div>';
    try{
      const [membersResult,profilesResult,rolesResult]=await Promise.all([
        supabaseClient.from("organization_members").select("user_id,role,active").order("created_at",{ascending:true}),
        supabaseClient.from("profiles").select("id,full_name,phone,status"),
        supabaseClient.from("role_permissions").select("role,permission_code").order("role").order("permission_code")
      ]);
      if(membersResult.error)throw membersResult.error;
      if(profilesResult.error)throw profilesResult.error;
      if(rolesResult.error)throw rolesResult.error;
      const profiles=new Map((profilesResult.data||[]).map(p=>[p.id,p]));
      const roleMap={};
      (rolesResult.data||[]).forEach(x=>(roleMap[x.role]||(roleMap[x.role]=[])).push(x.permission_code));
      const roles=Object.keys(roleMap).sort((a,b)=>a.localeCompare(b));
      const members=membersResult.data||[];
      const rows=members.map(m=>{
        const p=profiles.get(m.user_id)||{};
        const name=p.full_name||("Team member "+m.user_id.slice(0,8));
        return '<tr><td><b>'+escapeHtml(name)+'</b><div class="eyebrow">'+escapeHtml(p.phone||"No phone added")+'</div></td><td><select class="module-search" data-staff-role="'+escapeHtml(m.user_id)+'" style="min-width:150px">'+roles.map(r=>'<option value="'+escapeHtml(r)+'" '+(r===m.role?'selected':'')+'>'+escapeHtml(titleCase(r.replace(/_/g," ")))+'</option>').join("")+'</select></td><td><span class="pill '+(m.active&&p.status!=="inactive"?"delivered":"pending")+'">'+(m.active&&p.status!=="inactive"?"Active":"Inactive")+'</span></td><td>'+((roleMap[m.role]||[]).length)+' permissions</td><td><button class="button button-light" data-save-staff="'+escapeHtml(m.user_id)+'">Save role</button></td></tr>';
      }).join("");
      const roleCards=roles.map(r=>'<details class="panel" style="padding:12px;margin:8px 0"><summary style="cursor:pointer;font-weight:600">'+escapeHtml(titleCase(r.replace(/_/g," ")))+' · '+roleMap[r].length+' permissions</summary><p style="margin-top:10px;line-height:1.8">'+roleMap[r].map(escapeHtml).join(" · ")+'</p></details>').join("");
      table.innerHTML='<div class="panel" style="padding:14px;margin-bottom:14px"><div class="panel-heading"><div><h3>Team members</h3><p>Assign an existing team member to a predefined role. Changes are checked by database permissions.</p></div><span class="pill delivered">'+members.length+' members</span></div><div style="overflow-x:auto"><table><thead><tr><th>TEAM MEMBER</th><th>ROLE</th><th>STATUS</th><th>ACCESS</th><th>ACTION</th></tr></thead><tbody>'+(rows||'<tr><td colspan="5">No team members found.</td></tr>')+'</tbody></table></div></div><div class="panel" style="padding:14px"><h3>Role permission matrix</h3><p>These are the permissions currently configured for each role.</p>'+roleCards+'</div>';
      if(status)status.textContent="Database connected · staff and permissions";
      $("[data-save-staff]").forEach(button=>button.addEventListener("click",async()=>{
        const id=button.dataset.saveStaff,select=$('[data-staff-role="'+id+'"]'),role=select?.value;
        if(!role)return;
        button.disabled=true;button.textContent="Saving…";
        const {error}=await supabaseClient.from("organization_members").update({role}).eq("organization_id","a43a7998-0649-4807-8b08-d62beb3e7a0a").eq("user_id",id);
        button.disabled=false;button.textContent="Save role";
        if(error){notify("Could not update role: "+error.message);return;}
        notify("Team member role updated. Their permissions refresh on next sign-in.");
        await loadStaffData();
      }));
    }catch(error){
      if(status)status.textContent="Staff data query failed";
      table.innerHTML='<div class="empty-state"><strong>Could not load staff and permissions</strong><p>'+escapeHtml(error.message)+'</p></div>';
    }
  }
  function renderModule(page){
    const [title,description]=moduleInfo[page];
    const addLabel={orders:"New order",pos:"New sale",customers:"Add customer",leads:"Add lead",delivery:"Create delivery run",inventory:"Record movement",products:"Add product",suppliers:"Add supplier",accounts:"Record transaction",reports:"Export report",staff:"Invite staff",settings:"Save settings"}[page];
    content.innerHTML='<div class="page-heading"><div><div class="eyebrow">AQUANIC WORKSPACE / '+title.toUpperCase()+'</div><h1>'+title+'</h1><p>'+description+'</p></div><div class="heading-actions"><button class="button button-light" id="moduleRefresh">↻ &nbsp; Refresh</button><button class="button button-primary" id="moduleCreate">＋ &nbsp; '+addLabel+'</button></div></div><div class="panel" style="margin-bottom:15px"><div class="panel-heading"><div><h2>'+title+' overview</h2><p>Live workspace records · secured by Supabase access policies</p></div><span class="pill pending" id="moduleConnectionStatus">Checking database…</span></div></div><div class="module-toolbar"><input class="module-search" id="moduleSearch" placeholder="Search '+title.toLowerCase()+'..." type="search"><span class="eyebrow">'+(demoRows[page]?.length||0)+' SAMPLE RECORDS</span></div><div class="module-table" id="moduleTable">'+tableMarkup(page)+'</div><footer class="page-footer"><span>© 2026 Fieldflow · Aquanic</span><span>Supabase connected · Asia/Kolkata</span></footer>';
    const createPermission={orders:"orders.create",pos:"orders.create",customers:"customers.create",leads:"leads.create",delivery:"delivery.assign",inventory:"inventory.receive",products:"products.create",suppliers:"purchases.create",accounts:"accounts.create_voucher",reports:"accounts.reports",staff:"staff.create",settings:"settings.update"}[page];
    const canCreate=!sessionStorage.getItem("fieldflow_token")||new Set(JSON.parse(sessionStorage.getItem("fieldflow_permissions")||"[]")).has(createPermission);
    $("#moduleCreate").hidden=page==="staff"||!canCreate;
    $("#moduleCreate").addEventListener("click",()=>openCreate(page));
    if(page==="staff")loadStaffData();else loadModuleData(page);
    $("#moduleRefresh").addEventListener("click",()=>loadModuleData(page));
    $("#moduleSearch").addEventListener("input",e=>{$$("#moduleTable tbody tr").forEach(tr=>tr.hidden=!tr.textContent.toLowerCase().includes(e.target.value.toLowerCase()))});
  }
  function openCreate(page){
    const fields={
      customers:[["name","Customer name","text"],["phone","Mobile number","tel"],["area","Area / locality","text"]],
      leads:[["name","Contact / business name","text"],["phone","Mobile number","tel"],["area","Area / locality","text"]],
      orders:[["customer","Customer name","text"],["quantity","20L jars quantity","number"],["delivery","Delivery date","date"]],
      products:[["name","Product name","text"],["sku","SKU / product code","text"],["price","Selling price (₹)","number"]],
      suppliers:[["name","Supplier name","text"],["phone","Contact number","tel"],["area","Location","text"]],
      delivery:[["driver","Delivery staff name","text"],["route","Route / area","text"],["stops","Number of stops","number"]],
      accounts:[["type","Transaction type","select"],["amount","Amount (₹)","number"],["reference","Reference / note","text"]],
      staff:[["name","Staff member name","text"],["email","Work email","email"],["role","Assigned role","select"]]
    };
    if(page==="pos"){notify("POS billing screen is in the next implementation milestone.");return}
    if(page==="inventory"||page==="reports"||page==="settings"){notify("This workflow will be enabled with its backend module.");return}
    const schema=fields[page]||fields.customers;
    $("#modalTitle").textContent=({customers:"Add customer",leads:"Add lead",orders:"Create order",products:"Add product",suppliers:"Add supplier",delivery:"Create delivery run",accounts:"Record transaction",staff:"Invite staff"})[page]||"Create record";
    const liveCreate=Boolean(supabaseClient&&sessionStorage.getItem("fieldflow_token")&&["customers","leads","suppliers","products","accounts"].includes(page));
    $("#modalBody").innerHTML = '<form class="modal-form" id="createForm">' + schema.map(([name,label,type]) => '<div class="form-field"><label for="f-' + name + '">' + label + '</label><input id="f-' + name + '" name="' + name + '" type="' + (type === "select" ? "text" : type) + '" required></div>').join("") + '<div class="modal-actions"><button type="button" class="button button-light" id="cancelCreate">Cancel</button><button class="button button-primary" type="submit">'+(liveCreate?"Save to workspace":"Save preview record")+'</button></div>' + (liveCreate?'':'<p class="eyebrow">Preview only — this workflow is not yet connected to live records.</p>') + '</form>';
    modal.hidden=false;
    $("#closeModal").onclick=closeModal;
    $("#cancelCreate").onclick=closeModal;
    $("#createForm").onsubmit=async e=>{
      e.preventDefault();
      const values=Object.fromEntries(new FormData(e.currentTarget).entries());
      if(supabaseClient&&sessionStorage.getItem("fieldflow_token")&&["customers","leads","suppliers","products","accounts"].includes(page)){
        try{
          const user=(await supabaseClient.auth.getUser()).data.user;
          const org="a43a7998-0649-4807-8b08-d62beb3e7a0a";
          if(page==="customers"){
            const payload={organization_id:org,code:"CUS-"+Date.now(),name:values.name,phone:values.phone,created_by:user.id};
            const {data:customer,error}=await supabaseClient.from("customers").insert(payload).select("id").single();
            if(error)throw error;
            if(values.area){const {error:addressError}=await supabaseClient.from("customer_addresses").insert({customer_id:customer.id,address_line1:values.area,area:values.area,city:"Pune",state:"Maharashtra",is_default:true});if(addressError)throw addressError;}
          }else if(page==="leads"){
            const {error}=await supabaseClient.from("leads").insert({organization_id:org,lead_number:"LD-"+Date.now(),name:values.name,phone:values.phone,area:values.area,status:"new",created_by:user.id});if(error)throw error;
          }else if(page==="suppliers"){
            const {error}=await supabaseClient.from("suppliers").insert({organization_id:org,code:"SUP-"+Date.now(),name:values.name,phone:values.phone,address:values.area||null});if(error)throw error;
          }else if(page==="products"){
            const {data:unit,error:unitError}=await supabaseClient.from("units").select("id").limit(1).single();if(unitError)throw unitError;
            const {data:product,error}=await supabaseClient.from("products").insert({organization_id:org,sku:values.sku,name:values.name,unit_id:unit.id,product_type:"water"}).select("id").single();if(error)throw error;
            if(Number(values.price)>0){const {error:priceError}=await supabaseClient.from("product_prices").insert({product_id:product.id,price:Number(values.price),valid_from:new Date().toISOString().slice(0,10)});if(priceError)throw priceError;}
          }else if(page==="accounts"){
            const {error}=await supabaseClient.from("expenses").insert({organization_id:org,expense_number:"EXP-"+Date.now(),category:values.type||"General",amount:Number(values.amount),expense_date:new Date().toISOString().slice(0,10),notes:values.reference||null,created_by:user.id});if(error)throw error;
          }
          closeModal();notify("Record saved to the Aquanic workspace.");loadModuleData(page);
        }catch(error){notify(error.message||"Could not save this record.");}
      }else{closeModal();notify("This workflow is not connected to live records yet; nothing was saved.");}
    };
  }
  function bindDashboardActions(){
    const quick=$("#quickCreate");
    if(quick)quick.onclick=()=>{
      $("#modalTitle").textContent="Create new";
      $("#modalBody").innerHTML='<div class="modal-form">' + [["New order","orders"],["Add customer","customers"],["Add a lead","leads"],["Record a sale","pos"],["Record an expense","accounts"]].map(([label,page])=>'<button class="button button-light" style="text-align:left" data-quick="' + page + '">＋ &nbsp; ' + label + '</button>').join("") + '</div>';
      modal.hidden=false;
      $$("[data-quick]").forEach(b=>b.onclick=()=>{closeModal();openCreate(b.dataset.quick)});
    };
    const range=$("#dateRange");
    if(range)range.onclick=()=>notify("Date filters will use live reporting data after API connection.");
  }
  function closeModal(){modal.hidden=true}
  function applyPermissions(codes,user){
    const allowed=new Set(codes||[]);
    $$(".nav-item[data-permission]").forEach(item=>{item.hidden=!allowed.has(item.dataset.permission);});
    if(user&&user.name){const name=$(".profile-meta b");if(name)name.textContent=user.name;}
    const active=$(".nav-item.active:not([hidden])");
    if(!active){const first=$(".nav-item:not([hidden])");if(first)first.click();}
  }
  const authScreen=$("#authScreen");
  // The preview-entry control was removed from the login UI; do not bind to a missing element.
  async function loadDashboardData(){
    if(!supabaseClient)return;
    const {data,error}=await supabaseClient.rpc("fieldflow_dashboard_summary");
    if(error){setDatabaseStatus("Database connection issue",false);notify("Dashboard data could not be loaded: "+error.message);return;}
    setDatabaseStatus("Database connected ✓",true);
    const stats=$("#statsGrid .stat-value");
    if(stats[0])stats[0].textContent="₹"+Number(data.total_sales||0).toLocaleString("en-IN",{maximumFractionDigits:2});
    if(stats[1])stats[1].textContent=Number(data.orders_count||0).toLocaleString("en-IN");
    if(stats[2])stats[2].textContent=Number(data.active_customers||0).toLocaleString("en-IN");
    if(stats[3])stats[3].textContent=Number(data.pending_deliveries||0).toLocaleString("en-IN");
    const salesSummary=$(".chart-summary strong");if(salesSummary)salesSummary.textContent="₹"+Number(data.total_sales||0).toLocaleString("en-IN",{maximumFractionDigits:2});
    const orderDonut=$(".donut strong");if(orderDonut)orderDonut.textContent=Number(data.orders_count||0).toLocaleString("en-IN");
    const tbody=$("#recentOrders");
    if(tbody){
      const orders=data.recent_orders||[];
      tbody.innerHTML=orders.length?orders.map(o=>'<tr><td><b class="order-id">'+escapeHtml(o.order_number)+'</b></td><td>'+escapeHtml(o.customer_name)+'</td><td>'+new Date(o.ordered_at).toLocaleString("en-IN",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"})+'</td><td><b>₹'+Number(o.grand_total||0).toLocaleString("en-IN")+'</b></td><td><span class="pill '+(o.status==="delivered"?"delivered":o.status==="dispatched"?"in-progress":"pending")+'">'+escapeHtml(titleCase(o.status))+'</span></td></tr>').join(""):'<tr><td colspan="5">No live orders yet</td></tr>';
    }
  }
  async function enterFieldflowWorkspace(user, accessToken){
    if(!supabaseClient) throw new Error("Supabase client could not load. Refresh the page and try again.");
    const {data:member,error:memberError}=await supabaseClient.from("organization_members").select("role,active").eq("user_id",user.id).eq("active",true).maybeSingle();
    if(memberError) throw memberError;
    if(!member) throw new Error("This account is not an active Aquanic team member. Ask the administrator to add your staff profile.");
    const [{data:profile,error:profileError},{data:permissionRows,error:permissionError}]=await Promise.all([
      supabaseClient.from("profiles").select("full_name,status").eq("id",user.id).maybeSingle(),
      supabaseClient.rpc("fieldflow_permissions")
    ]);
    if(profileError) throw profileError;
    if(permissionError) throw permissionError;
    if(profile?.status && profile.status!=="active") throw new Error("This staff account is inactive. Contact the administrator.");
    const permissions=(permissionRows||[]).map(row=>row.permission_code);
    sessionStorage.setItem("fieldflow_token",accessToken||"supabase-session");
    sessionStorage.setItem("fieldflow_user",JSON.stringify({id:user.id,name:profile?.full_name||user.email, email:user.email,role:member.role}));
    sessionStorage.setItem("fieldflow_permissions",JSON.stringify(permissions));
    applyPermissions(permissions,{name:profile?.full_name||user.email});
    const roleText=member.role==="admin"?"Administrator · full access":titleCase(member.role.replace(/_/g," "));
    const roleNode=$(".profile-meta small");if(roleNode)roleNode.textContent=roleText;
    const initials=(profile?.full_name||user.email||"FF").split(/[\s@._-]+/).filter(Boolean).slice(0,2).map(part=>part[0].toUpperCase()).join("");
    const avatar=$(".profile-avatar"),topAvatar=$(".top-avatar");if(avatar)avatar.textContent=initials;if(topAvatar)topAvatar.textContent=initials;
    authScreen.classList.add("auth-hidden");
    notify("Connected securely to Aquanic workspace.");
    setPage("dashboard");
    await loadDashboardData();
  }
  $("#loginForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const message=$("#loginMessage"),button=$("#loginForm .auth-submit");
    if(!supabaseClient){message.textContent="Supabase could not be initialized. Check your connection and refresh.";return;}
    button.disabled=true;button.querySelector("span").textContent="Signing in…";message.textContent="";message.classList.remove("message-visible");message.removeAttribute("data-state");
    try{
      const {data,error}=await supabaseClient.auth.signInWithPassword({email:$("#loginEmail").value.trim(),password:$("#loginPassword").value});
      if(error)throw error;
      await enterFieldflowWorkspace(data.user,data.session.access_token);
    }catch(error){await supabaseClient.auth.signOut();message.textContent=error.message||"Unable to sign in.";message.dataset.state="error";message.classList.add("message-visible");}finally{button.disabled=false;button.querySelector("span").textContent="Sign in to Fieldflow";}
  });
  $("#togglePassword").addEventListener("click",()=>{
    const field=$("#loginPassword"),show=field.type==="password";
    field.type=show?"text":"password";
    $("#togglePassword").textContent=show?"Hide":"Show";
    $("#togglePassword").setAttribute("aria-label",show?"Hide password":"Show password");
    $("#togglePassword").setAttribute("aria-pressed",String(show));
  });
  $("#forgotPassword").addEventListener("click",async()=>{
    const email=$("#loginEmail").value.trim().toLowerCase(),message=$("#loginMessage"),button=$("#forgotPassword");
    if(!email){message.textContent="Enter your email address first.";message.dataset.state="error";message.classList.add("message-visible");$("#loginEmail").focus();return;}
    if(!supabaseClient){message.textContent="Authentication is unavailable. Refresh and try again.";message.dataset.state="error";message.classList.add("message-visible");return;}
    button.disabled=true;button.textContent="Sending…";
    try{
      const {error}=await supabaseClient.auth.resetPasswordForEmail(email,{redirectTo:window.location.origin+window.location.pathname});
      if(error)throw error;
      message.textContent="If this email is registered, a password reset link has been sent. Check your inbox and spam folder.";
      message.dataset.state="success";
    }catch(error){message.textContent=error.message||"Could not send a reset link.";message.dataset.state="error";}
    finally{message.classList.add("message-visible");button.disabled=false;button.textContent="Forgot password?";}
  });
  if(supabaseClient){
    supabaseClient.auth.getSession().then(async({data,error})=>{
      if(error||!data.session)return;
      try{await enterFieldflowWorkspace(data.session.user,data.session.access_token);}
      catch(authError){await supabaseClient.auth.signOut();sessionStorage.removeItem("fieldflow_token");$("#loginMessage").textContent=authError.message;}
    });
  }
  
  $("#closeModal").addEventListener("click",closeModal);
  modal.addEventListener("click",e=>{if(e.target===modal)closeModal()});
  $$(".nav-item").forEach(b=>b.addEventListener("click",()=>setPage(b.dataset.page)));
  $$("[data-page-link]").forEach(b=>b.addEventListener("click",()=>setPage(b.dataset.pageLink)));
  bindDashboardActions();
  $("#connectInfo").addEventListener("click",async()=>{if(!supabaseClient){setDatabaseStatus("Database unavailable",false);notify("Supabase client is not configured.");return;}setDatabaseStatus("Checking database…",null);try{const {error}=await supabaseClient.rpc("fieldflow_dashboard_summary");if(error)throw error;setDatabaseStatus("Database connected ✓",true);notify("Connected to the Aquanic database successfully.");}catch(error){setDatabaseStatus("Database connection issue",false);notify("Database check failed: "+error.message);}});
  $("#mobileMenu").addEventListener("click",()=>{$("#sidebar").classList.toggle("open");$(".mobile-overlay")?.classList.toggle("show")});
  $("#globalSearch").addEventListener("keydown",e=>{if(e.key==="Enter"){const q=e.target.value.toLowerCase();const match=Object.keys(moduleInfo).find(k=>moduleInfo[k][0].toLowerCase().includes(q)||k.includes(q));if(match)setPage(match);else notify("No matching module. Try customers, orders or delivery.")}});
  document.addEventListener("keydown",e=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="k"){e.preventDefault();$("#globalSearch").focus()}if(e.key==="Escape")closeModal()});
  const now=new Date();$("#todayLabel").textContent=now.toLocaleDateString("en-IN",{weekday:"long",day:"2-digit",month:"long",year:"numeric"}).toUpperCase();
  const initial=location.hash.slice(1);if(initial&&moduleInfo[initial])setPage(initial);
  // Supabase Auth is the session authority. The old Laravel API client is retained only
  // as a compatibility shim while the remaining modules are migrated to Supabase queries.
  window.FieldflowAPI={
    get configured(){return Boolean(supabaseClient)},
    async request(){throw new Error("This module is being connected to the Supabase workspace API.")}
  };
  if(!supabaseClient) notify("Supabase client unavailable. Check the network connection.");
})();