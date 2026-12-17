// Integration smoke: login(admin) -> create incident -> assign -> status -> comment -> AI classify -> analytics
const B=process.env.API||"http://localhost:4000/api/v1";
let cookie="";
async function call(method,path,body){
  const r=await fetch(B+path,{method,headers:{"Content-Type":"application/json",...(cookie?{Cookie:cookie}:{})},body:body?JSON.stringify(body):undefined});
  const sc=r.headers.get("set-cookie"); if(sc) cookie=sc.split(";")[0]+"; "+ (sc.split(",")[1]?.split(";")[0]||cookie.split(";")[1]||"").trim();
  // simpler: collect both cookies from combined header
  if(sc){ const parts=sc.match(/[^,;]+=[^;,]+/g)||[]; cookie=parts.filter(p=>p.includes("_token")).join("; "); }
  const data=await r.json().catch(()=>({}));
  if(!r.ok) throw new Error(method+" "+path+" -> "+r.status+" "+JSON.stringify(data));
  return data;
}
const login=await call("POST","/auth/login",{email:"admin@resolveiq.local",password:"Admin@12345"});
console.log("login ok:",login.user.email,login.user.roles);
const me=await call("GET","/auth/me"); console.log("me ok:",me.email);
const inc=await call("POST","/incidents",{title:"Smoke VPN failure",description:"VPN network disconnects",priority:"HIGH"});
console.log("incident:",inc.id,inc.status);
const agents=await call("GET","/users?limit=100");
const agent=(agents.data||agents).find(u=>u.userRoles?.some(r=>r.role.name==="AGENT"));
if(agent) console.log("assign:",(await call("PATCH",`/incidents/${inc.id}/assign`,{assigneeId:agent.id})).status);
await call("PATCH",`/incidents/${inc.id}/status`,{status:"IN_PROGRESS"});
await call("POST",`/incidents/${inc.id}/comments`,{body:"Investigating VPN gateway",isInternal:true});
console.log("status+comment ok");
const ai=await call("POST","/ai/classify",{text:"VPN network disconnects every 5 minutes",incidentId:inc.id});
console.log("ai classify:",ai.suggestion,ai.provider);
const rec=await call("POST","/ai/recommendations",{text:"VPN disconnects",incidentId:inc.id});
console.log("ai rec steps:",rec.steps?.length);
const kb=await call("GET","/knowledge-base?search=VPN");
console.log("kb:",(kb.data||[]).length);
const dash=await call("GET","/analytics/overview?days=30");
console.log("dashboard total:",dash.total,"sla:",dash.slaCompliance);
const sc=await call("GET","/service-scorecards?days=30");
console.log("scorecards:",sc.cards?.length);
console.log("SMOKE PASS");
