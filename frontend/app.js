(() => {
  "use strict";
  const cfg = window.FIELDFLOW_CONFIG || {};
  const ORG_ID = "a43a7998-0649-4807-8b08-d62beb3e7a0a";
  const ROLE_LABELS = {
    admin:"Admin", manager:"Manager", sales:"Sales",
    delivery_manager:"Delivery Manager", delivery_staff:"Delivery Staff",
    inventory_manager:"Inventory Manager", accountant:"Accountant", viewer:"Viewer", accounts:"Accounts", delivery:"Delivery", order_manager:"Order Manager"
  };
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const authRoot=$("#authScreen"), workspace=$("#workspace"), denied=$("#accessDenied");
  const toastNode=$("#toast");
  let client=null, currentUser=null, currentProfile=null, currentMember=null, currentPermissions=[];
  let toastTimer=null, authSubscription=null, recoveryMode=false;

  function toast(message){
    toastNode.textContent=message;toastNode.classList.add("show");
    clearTimeout(toastTimer);toastTimer=setTimeout(()=>toastNode.classList.remove("show"),3200);
  }
  function showMessage(node,message,state="info"){
    node.textContent=message;node.dataset.state=state;node.classList.add("message-visible");
  }
  function roleLabel(role){return ROLE_LABELS[role]||String(role||"Member").replace(/_/g," ").replace(/\b\w/g,c=>c.toUpperCase());}
  function initials(name,email){
    const source=(name||email||"FF").trim();
    return source.split(/[\s@._-]+/).filter(Boolean).slice(0,2).map(x=>x[0].toUpperCase()).join("")||"FF";
  }
  function setAuthView(view){
    $("#loginView").hidden=view!=="login";
    $("#forgotView").hidden=view!=="forgot";
    $("#recoveryView").hidden=view!=="recovery";
  }
  function showLogin(message,state="info"){
    workspace.hidden=true;denied.hidden=true;authRoot.hidden=false;authRoot.classList.remove("auth-hidden");
    setAuthView("login");
    if(message)showMessage($("#loginMessage"),message,state);
  }
  function showDenied(message){
    authRoot.hidden=true;workspace.hidden=true;denied.hidden=false;
    $("#deniedMessage").textContent=message||"This account does not have active access to the Aquanic workspace.";
  }
  function showWorkspace(){
    authRoot.hidden=true;denied.hidden=true;workspace.hidden=false;
    $("#sideOrgName").textContent=cfg.workspaceName||"Aquanic";
    $("#overviewOrg").textContent=cfg.workspaceName||"Aquanic";
    $("#sideUserName").textContent=currentProfile.full_name||currentUser.email;
    $("#sideUserRole").textContent=roleLabel(currentMember.role);
    $("#sideAvatar").textContent=initials(currentProfile.full_name,currentUser.email);
    $("#overviewRole").textContent=roleLabel(currentMember.role);
    $("#overviewStatus").textContent="Active";
    $("#overviewPermissionCount").textContent=String(currentPermissions.length);
    $("#profileName").value=currentProfile.full_name||"";
    $("#profilePhone").value=currentProfile.phone||"";
    $("#profileEmail").value=currentUser.email||"";
    $("#profileRole").value=roleLabel(currentMember.role);
    $("#profileStatus").value="Active";
    $("#sessionStatus").innerHTML="<i></i> Session active";
  }
  async function loadWorkspaceContext(user){
    if(!user)throw new Error("Your session is no longer valid. Please sign in again.");
    const [orgResult,memberResult,profileResult,permissionsResult]=await Promise.all([
      client.from("organizations").select("id,name,slug").eq("id",ORG_ID).single(),
      client.from("organization_members").select("id,organization_id,user_id,role,active").eq("organization_id",ORG_ID).eq("user_id",user.id).maybeSingle(),
      client.from("profiles").select("id,full_name,phone,status").eq("id",user.id).maybeSingle(),
      client.rpc("fieldflow_permissions")
    ]);
    if(orgResult.error)throw orgResult.error;
    if(memberResult.error)throw memberResult.error;
    if(!memberResult.data||memberResult.data.active!==true)throw new Error("This account is not an active Aquanic team member. Ask an administrator to activate your membership.");
    if(profileResult.error)throw profileResult.error;
    if(profileResult.data?.status!=="active")throw new Error("Your staff profile is inactive. Contact the Aquanic administrator.");
    if(permissionsResult.error)throw permissionsResult.error;
    currentUser=user;
    currentMember=memberResult.data;
    currentProfile=profileResult.data||{id:user.id,full_name:user.email,phone:null,status:"active"};
    currentPermissions=(permissionsResult.data||[]).map(x=>x.permission_code);
    showWorkspace();
    const orgName=orgResult.data.name||"Aquanic";
    $("#sideOrgName").textContent=orgName;$("#overviewOrg").textContent=orgName;
    if(location.hash && location.hash!=="#foundation") location.hash="#foundation";
    setPanel("overview");
  }
  async function handleSession(session){
    if(!session){currentUser=null;currentMember=null;currentProfile=null;currentPermissions=[];showLogin();return;}
    try{
      await loadWorkspaceContext(session.user);
    }catch(error){
      await client.auth.signOut({scope:"local"});
      showDenied(error.message);
    }
  }
  function setPanel(name){
    const panels={overview:"#overviewPanel",profile:"#profilePanel",team:"#teamPanel"};
    if(!panels[name])name="overview";
    Object.entries(panels).forEach(([key,selector])=>$(selector).hidden=key!==name);
    $$(".foundation-nav").forEach(button=>button.classList.toggle("active",button.dataset.panel===name));
    $("#panelTitle").textContent={overview:"Workspace overview",profile:"My profile",team:"Team & access"}[name];
    if(name==="team")loadTeam();
  }
  function canManageTeam(){
    return currentMember?.role==="admin"||currentPermissions.includes("staff.permissions");
  }
  async function loadTeam(){
    const body=$("#teamRows"),matrix=$("#roleMatrix"),notice=$("#teamNotice");
    body.innerHTML='<tr><td colspan="5">Loading authorised team records…</td></tr>';
    notice.hidden=true;
    try{
      if(!canManageTeam()){
        body.innerHTML='<tr><td colspan="5">You do not have permission to manage team access.</td></tr>';
        matrix.textContent="Role permissions are restricted to authorised workspace administrators.";
        return;
      }
      const [membersResult,profilesResult,rolesResult,permissionCatalogResult]=await Promise.all([
        client.from("organization_members").select("id,organization_id,user_id,role,active,created_at").eq("organization_id",ORG_ID).order("created_at"),
        client.from("profiles").select("id,full_name,phone,status"),
        client.from("role_permissions").select("role,permission_code").order("role").order("permission_code"),
        client.from("permissions").select("code,module,action,description").order("module").order("action")
      ]);
      for(const result of [membersResult,profilesResult,rolesResult,permissionCatalogResult])if(result.error)throw result.error;
      const profiles=new Map((profilesResult.data||[]).map(p=>[p.id,p]));
      const roleMap={};
      (rolesResult.data||[]).forEach(row=>(roleMap[row.role]||(roleMap[row.role]=[])).push(row.permission_code));
      const roleOrder=["admin","manager","sales","delivery_manager","delivery_staff","inventory_manager","accountant","viewer","accounts","delivery","order_manager"];
      const availableRoles=roleOrder.filter(role=>Object.prototype.hasOwnProperty.call(roleMap,role));
      const members=membersResult.data||[];
      body.innerHTML=members.map(member=>{
        const profile=profiles.get(member.user_id)||{};
        const name=profile.full_name||"Team member";
        const active=member.active&&profile.status==="active";
        const roleOptions=availableRoles.map(role=>'<option value="'+role+'" '+(member.role===role?"selected":"")+'>'+roleLabel(role)+'</option>').join("");
        const self=member.user_id===currentUser.id;
        return '<tr><td><strong>'+escapeHtml(name)+'</strong><small>'+escapeHtml(profile.phone||"Phone not added")+'</small></td><td><select class="foundation-select" data-role="'+member.user_id+'" '+(self?"disabled":"")+'>'+roleOptions+'</select></td><td><span class="foundation-pill '+(active?"active":"inactive")+'">'+(active?"Active":"Inactive")+'</span></td><td>'+((roleMap[member.role]||[]).length)+' permissions</td><td>'+(self?'<span class="foundation-self">You</span>':'<button class="button button-light foundation-save" data-save="'+member.user_id+'">Save</button><button class="button button-light foundation-toggle" data-toggle="'+member.user_id+'" data-active="'+String(member.active)+'">'+(member.active?"Deactivate":"Activate")+'</button>')+'</td></tr>';
      }).join("")||'<tr><td colspan="5">No organization members found.</td></tr>';
      matrix.innerHTML=availableRoles.map(role=>'<article class="foundation-role"><h4>'+escapeHtml(roleLabel(role))+'</h4><p>'+((roleMap[role]||[]).length)+' permissions</p><div>'+((roleMap[role]||[]).map(code=>'<span>'+escapeHtml(code)+'</span>').join(""))+'</div></article>').join("");
      bindTeamActions();
    }catch(error){
      body.innerHTML='<tr><td colspan="5">Could not load team: '+escapeHtml(error.message)+'</td></tr>';
      notice.textContent=error.message;notice.hidden=false;
    }
  }
  function bindTeamActions(){
    $$("[data-save]").forEach(button=>button.addEventListener("click",async()=>{
      const userId=button.dataset.save,select=$('[data-role="'+userId+'"]'),role=select?.value;
      if(!role)return;
      button.disabled=true;button.textContent="Saving…";
      const {error}=await client.from("organization_members").update({role}).eq("organization_id",ORG_ID).eq("user_id",userId);
      if(error){toast("Role update blocked: "+error.message);button.disabled=false;button.textContent="Save";return;}
      toast("Role updated. The member's permissions will refresh on their next session refresh.");
      await loadTeam();
    }));
    $$("[data-toggle]").forEach(button=>button.addEventListener("click",async()=>{
      const userId=button.dataset.toggle,active=button.dataset.active!=="true";
      button.disabled=true;
      const {error}=await client.from("organization_members").update({active}).eq("organization_id",ORG_ID).eq("user_id",userId);
      if(error){toast("Status update blocked: "+error.message);button.disabled=false;return;}
      toast(active?"Membership activated.":"Membership deactivated.");
      await loadTeam();
    }));
  }
  function escapeHtml(value){
    return String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
  }
  async function signOut(){
    if(client)await client.auth.signOut();
    showLogin("You have been signed out.", "success");
  }

  async function init(){
    if(!window.supabase?.createClient||!cfg.supabaseUrl||!cfg.supabaseAnonKey){
      showLogin("The authentication service could not be initialized. Check the Supabase configuration and refresh.","error");return;
    }
    client=window.supabase.createClient(cfg.supabaseUrl,cfg.supabaseAnonKey,{
      auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:"pkce"}
    });
    window.FieldflowSupabase=client;
    const {data}=client.auth.onAuthStateChange((event,session)=>{
      if(event==="PASSWORD_RECOVERY"){recoveryMode=true;authRoot.hidden=false;workspace.hidden=true;denied.hidden=true;setAuthView("recovery");return;}
      if(event==="SIGNED_OUT"){if(!recoveryMode)showLogin("Your session has ended. Sign in again.");return;}
      if(event==="TOKEN_REFRESHED"||event==="SIGNED_IN"||event==="INITIAL_SESSION"){
        if(session)setTimeout(()=>handleSession(session),0);
      }
    });
    authSubscription=data.subscription;
    const {data:sessionData,error}=await client.auth.getSession();
    if(error){showLogin("Could not restore your session: "+error.message,"error");return;}
    if(sessionData.session)await handleSession(sessionData.session);
    else showLogin();
  }

  $("#loginForm").addEventListener("submit",async event=>{
    event.preventDefault();
    const button=$("#loginForm button[type=submit]"),message=$("#loginMessage");
    button.disabled=true;button.querySelector("span").textContent="Signing in…";
    try{
      const {data,error}=await client.auth.signInWithPassword({email:$("#loginEmail").value.trim(),password:$("#loginPassword").value});
      if(error)throw error;
      await handleSession(data.session);
    }catch(error){
      if(client)await client.auth.signOut({scope:"local"});
      showMessage(message,error.message||"Unable to sign in. Check your email and password.","error");
    }finally{button.disabled=false;button.querySelector("span").textContent="Sign in to Fieldflow";}
  });
  $("#togglePassword").addEventListener("click",()=>{
    const input=$("#loginPassword"),show=input.type==="password";input.type=show?"text":"password";$("#togglePassword").textContent=show?"Hide":"Show";
  });
  $("#showForgot").addEventListener("click",()=>{
    $("#forgotEmail").value=$("#loginEmail").value.trim();setAuthView("forgot");$("#forgotEmail").focus();
  });
  $("#backToLogin").addEventListener("click",()=>setAuthView("login"));
  $("#forgotForm").addEventListener("submit",async event=>{
    event.preventDefault();const button=$("#forgotForm button[type=submit]");button.disabled=true;
    try{
      const {error}=await client.auth.resetPasswordForEmail($("#forgotEmail").value.trim(),{redirectTo:window.location.origin+window.location.pathname});
      if(error)throw error;
      showMessage($("#forgotMessage"),"If this address is registered, a password reset link has been sent. Check your inbox and spam folder.","success");
    }catch(error){showMessage($("#forgotMessage"),error.message,"error");}
    finally{button.disabled=false;}
  });
  $("#recoveryForm").addEventListener("submit",async event=>{
    event.preventDefault();const password=$("#newPassword").value,confirm=$("#confirmPassword").value;
    if(password.length<8){showMessage($("#recoveryMessage"),"Use at least 8 characters.","error");return;}
    if(password!==confirm){showMessage($("#recoveryMessage"),"The passwords do not match.","error");return;}
    const button=$("#recoveryForm button[type=submit]");button.disabled=true;
    try{
      const {error}=await client.auth.updateUser({password});if(error)throw error;
      recoveryMode=false;showMessage($("#loginMessage"),"Password updated. Sign in with your new password.","success");await client.auth.signOut();
    }catch(error){showMessage($("#recoveryMessage"),error.message,"error");}
    finally{button.disabled=false;}
  });
  $("#profileForm").addEventListener("submit",async event=>{
    event.preventDefault();const button=$("#profileForm button[type=submit]");button.disabled=true;
    try{
      const {data,error}=await client.from("profiles").update({full_name:$("#profileName").value.trim(),phone:$("#profilePhone").value.trim()||null}).eq("id",currentUser.id).select("id,full_name,phone,status").single();
      if(error)throw error;currentProfile=data;showWorkspace();showMessage($("#profileMessage"),"Your profile has been updated.","success");
    }catch(error){showMessage($("#profileMessage"),"Could not update profile: "+error.message,"error");}
    finally{button.disabled=false;}
  });
  $$(".foundation-nav").forEach(button=>button.addEventListener("click",()=>setPanel(button.dataset.panel)));
  $("#refreshTeam").addEventListener("click",loadTeam);
  $("#logoutButton").addEventListener("click",signOut);
  $("#topLogout").addEventListener("click",signOut);
  $("#deniedSignOut").addEventListener("click",signOut);
  window.addEventListener("hashchange",()=>{
    if(!currentUser)return;
    if(location.hash!=="#foundation")location.hash="#foundation";
  });
  document.addEventListener("visibilitychange",async()=>{
    if(document.visibilityState!=="visible"||!client)return;
    const {data}=await client.auth.getSession();
    if(!data.session)showLogin("Your session expired. Please sign in again.","warning");
  });
  init();
})();