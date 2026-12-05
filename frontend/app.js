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
    const rows=demoRows[page]||[];
    if(!rows.length)return '<div class="empty-state"><strong>Nothing to show yet</strong><p>Connect the Fieldflow API to load your live records.</p></div>';
    const headers=page==="orders"?["ORDER ID","CUSTOMER","DATE","AMOUNT","STATUS"]:page==="customers"?["CUSTOMER ID","CUSTOMER","PHONE","LOCATION","STATUS"]:page==="products"?["SKU","PRODUCT","UNIT","SELLING PRICE","STATUS"]:page==="leads"?["LEAD ID","NAME","PHONE","AREA","STAGE"]:page==="delivery"?["RUN ID","CUSTOMER","DELIVERY","ASSIGNED TO","STATUS"]:["SUPPLIER ID","SUPPLIER","PHONE","LOCATION","STATUS"];
    return '<table><thead><tr>'+headers.map(h=>'<th>'+h+'</th>').join("")+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map((v,i)=>'<td>'+(i===0?'<b class="order-id">'+v+'</b>':i===row.length-1?'<span class="pill '+(String(v).toLowerCase().includes("deliver")||v==="Active"?"delivered":String(v).toLowerCase().includes("progress")||v==="Follow-up"?"in-progress":"pending")+'">'+v+'</span>':v)+'</td>').join("")+'</tr>').join("")+'</tbody></table>';
  }
  function escapeHtml(value){return String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));}
  async function loadModuleData(page){
    if(!config.apiBaseUrl||!sessionStorage.getItem("fieldflow_token")||!window.FieldflowAPI)return;
    const definitions={
      customers:{path:"/customers",headers:["CUSTOMER ID","CUSTOMER","PHONE","LOCATION","STATUS"],map:r=>[r.code,r.name,r.phone,r.addresses?.[0]?.area||r.addresses?.[0]?.city||"—",r.status]},
      products:{path:"/products",headers:["SKU","PRODUCT","UNIT","SELLING PRICE","STATUS"],map:r=>[r.sku,r.name,r.unit?.name||"—",r.selling_price==null?"—":"₹"+Number(r.selling_price).toLocaleString("en-IN"),r.status]},
      orders:{path:"/orders",headers:["ORDER ID","CUSTOMER","ORDERED AT","TOTAL","STATUS"],map:r=>[r.order_number,r.customer?.name||"—",r.ordered_at?new Date(r.ordered_at).toLocaleDateString("en-IN"):"—","₹"+Number(r.grand_total||0).toLocaleString("en-IN"),r.status]},
      suppliers:{path:"/suppliers",headers:["SUPPLIER ID","SUPPLIER","PHONE","LOCATION","STATUS"],map:r=>[r.code,r.name,r.phone||"—",r.address||"—",r.status]},
      inventory:{path:"/jars/balances",headers:["JAR TYPE","HOLDER","CONDITION","QUANTITY"],map:r=>[r.jar_type?.name||"Reusable jar",r.holder_type+(r.holder_id?" #"+r.holder_id:""),r.condition,r.quantity]}
    };
    const def=definitions[page];if(!def)return;
    const table=$("#moduleTable");if(!table)return;
    table.innerHTML='<div class="empty-state"><strong>Loading records…</strong><p>Fetching your authorised workspace data.</p></div>';
    try{
      const result=await window.FieldflowAPI.request(def.path);
      const rows=Array.isArray(result)?result:(result?.data||[]);
      if(!rows.length){table.innerHTML='<div class="empty-state"><strong>No records found</strong><p>Your live workspace has no records in this module yet.</p></div>';return;}
      table.innerHTML='<table><thead><tr>'+def.headers.map(h=>'<th>'+h+'</th>').join("")+'</tr></thead><tbody>'+rows.map(record=>'<tr>'+def.map(record).map((value,index)=>'<td>'+(index===0?'<b class="order-id">'+escapeHtml(value)+'</b>':index===def.headers.length-1?'<span class="pill '+(String(value).toLowerCase()==="active"||String(value).toLowerCase()==="confirmed"||String(value).toLowerCase()==="delivered"?"delivered":"pending")+'">'+escapeHtml(value)+'</span>':escapeHtml(value))+'</td>').join("")+'</tr>').join("")+'</tbody></table>';
    }catch(error){table.innerHTML='<div class="empty-state"><strong>Could not load records</strong><p>'+escapeHtml(error.message)+'</p></div>';}
  }
  function renderModule(page){
    const [title,description]=moduleInfo[page];
    const addLabel={orders:"New order",pos:"New sale",customers:"Add customer",leads:"Add lead",delivery:"Create delivery run",inventory:"Record movement",products:"Add product",suppliers:"Add supplier",accounts:"Record transaction",reports:"Export report",staff:"Invite staff",settings:"Save settings"}[page];
    content.innerHTML='<div class="page-heading"><div><div class="eyebrow">AQUANIC WORKSPACE / '+title.toUpperCase()+'</div><h1>'+title+'</h1><p>'+description+'</p></div><div class="heading-actions"><button class="button button-light" id="moduleRefresh">↻ &nbsp; Refresh</button><button class="button button-primary" id="moduleCreate">＋ &nbsp; '+addLabel+'</button></div></div><div class="panel" style="margin-bottom:15px"><div class="panel-heading"><div><h2>'+title+' overview</h2><p>Preview records · connect the API for live data and transactions</p></div><span class="pill pending">PREVIEW DATA</span></div></div><div class="module-toolbar"><input class="module-search" id="moduleSearch" placeholder="Search '+title.toLowerCase()+'..." type="search"><span class="eyebrow">'+(demoRows[page]?.length||0)+' SAMPLE RECORDS</span></div><div class="module-table" id="moduleTable">'+tableMarkup(page)+'</div><footer class="page-footer"><span>© 2026 Fieldflow · Aquanic</span><span>Preview environment</span></footer>';
    const createPermission={orders:"orders.create",pos:"orders.create",customers:"customers.create",leads:"leads.create",delivery:"delivery.assign",inventory:"inventory.receive",products:"products.create",suppliers:"purchases.create",accounts:"accounts.create_voucher",reports:"accounts.reports",staff:"staff.create",settings:"settings.update"}[page];
    const canCreate=!sessionStorage.getItem("fieldflow_token")||new Set(JSON.parse(sessionStorage.getItem("fieldflow_permissions")||"[]")).has(createPermission);
    $("#moduleCreate").hidden=!canCreate;
    $("#moduleCreate").addEventListener("click",()=>openCreate(page));
    loadModuleData(page);
    $("#moduleRefresh").addEventListener("click",()=>notify(config.apiBaseUrl?"Refresh requested.":"Connect the API to refresh live records."));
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
    $("#modalBody").innerHTML = '<form class="modal-form" id="createForm">' + schema.map(([name,label,type]) => '<div class="form-field"><label for="f-' + name + '">' + label + '</label><input id="f-' + name + '" name="' + name + '" type="' + (type === "select" ? "text" : type) + '" required></div>').join("") + '<div class="modal-actions"><button type="button" class="button button-light" id="cancelCreate">Cancel</button><button class="button button-primary" type="submit">Save preview record</button></div><p class="eyebrow">Preview only — this record will not be saved to your business database.</p></form>';
    modal.hidden=false;
    $("#closeModal").onclick=closeModal;
    $("#cancelCreate").onclick=closeModal;
    $("#createForm").onsubmit=async e=>{
      e.preventDefault();
      const values=Object.fromEntries(new FormData(e.currentTarget).entries());
      if(config.apiBaseUrl&&sessionStorage.getItem("fieldflow_token")&&(page==="customers"||page==="suppliers")){
        try{
          const payload=page==="customers"?{name:values.name,phone:values.phone,addresses:values.area?[{area:values.area,city:"Pune",state:"Maharashtra",is_default:true}]:[]}:{name:values.name,phone:values.phone,address:values.area||null};
          await window.FieldflowAPI.request(page==="customers"?"/customers":"/suppliers",{method:"POST",body:JSON.stringify(payload)});
          closeModal();notify(page==="customers"?"Customer saved successfully.":"Supplier saved successfully.");loadModuleData(page);
        }catch(error){notify(error.message);}
      }else{closeModal();notify("Preview only: connect the API and sign in to save this record.");}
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
    $(".nav-item[data-permission]").forEach(item=>{item.hidden=!allowed.has(item.dataset.permission);});
    if(user&&user.name){const name=$(".profile-meta b");if(name)name.textContent=user.name;}
    const active=$(".nav-item.active:not([hidden])");
    if(!active){const first=$(".nav-item:not([hidden])");if(first)first.click();}
  }
  const authScreen=$("#authScreen");
  $("#previewEntry").addEventListener("click",()=>{authScreen.classList.add("auth-hidden");notify("Preview workspace opened. Sample records are not saved.");});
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
    authScreen.classList.add("auth-hidden");
    notify("Connected securely to Aquanic workspace.");
    setPage("dashboard");
  }
  $("#loginForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const message=$("#loginMessage"),button=$(".auth-submit");
    if(!supabaseClient){message.textContent="Supabase could not be initialized. Check your connection and refresh.";return;}
    button.disabled=true;button.textContent="Signing in…";message.textContent="";
    try{
      const {data,error}=await supabaseClient.auth.signInWithPassword({email:$("#loginEmail").value.trim(),password:$("#loginPassword").value});
      if(error)throw error;
      await enterFieldflowWorkspace(data.user,data.session.access_token);
    }catch(error){message.textContent=error.message||"Unable to sign in.";}finally{button.disabled=false;button.textContent="Sign in securely →";}
  });
  $("#setupAdminToggle").addEventListener("click",()=>{
    const form=$("#setupAdminForm");form.hidden=!form.hidden;
    if(!form.hidden)$("#setupName").focus();
  });
  $("#setupAdminForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const message=$("#setupMessage"),button=e.currentTarget.querySelector("button[type=submit]");
    if(!supabaseClient){message.textContent="Supabase could not be initialized. Refresh and try again.";return;}
    button.disabled=true;button.textContent="Creating administrator…";message.textContent="";
    try{
      const {data,error}=await supabaseClient.auth.signUp({
        email:$("#setupEmail").value.trim(),
        password:$("#setupPassword").value,
        options:{data:{full_name:$("#setupName").value.trim(),setup_token:$("#setupToken").value.trim()}}
      });
      if(error)throw error;
      if(data.session){await enterFieldflowWorkspace(data.user,data.session.access_token);}
      else{message.textContent="Account created. Check your email to confirm it, then sign in. The one-time setup code can only be used once.";}
    }catch(error){message.textContent=error.message||"Administrator setup failed.";}finally{button.disabled=false;button.textContent="Create Aquanic administrator →";}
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
  $("#connectInfo").addEventListener("click",()=>notify("API setup: deploy Laravel, set apiBaseUrl in frontend/config.js, then disable previewMode."));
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