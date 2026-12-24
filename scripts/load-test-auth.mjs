// Authenticated API load test: mixed endpoints, configurable concurrency.
// Usage: node scripts/load-test-auth.mjs [concurrency] [totalRequests]
// Optional regression budgets (fail the process on breach, used by the nightly workflow):
//   BUDGET_P50_MS, BUDGET_P95_MS, BUDGET_P99_MS, MAX_ERROR_RATE (percent)
//   BUDGET_ENDPOINT_MS (JSON, per endpoint): {"analytics": 1500}
//     or {"analytics": {"p95": 1500, "p99": 2500, "errorRate": 0}} - a plain number means p95.
import { checkBudgets, parseEndpointBudgets, percentile, summarizeByEndpoint } from "./lib/load-budget.mjs";
const B=process.env.API||"http://localhost:4000/api/v1";
const CONC=parseInt(process.argv[2]||"25"); const TOTAL=parseInt(process.argv[3]||"200");
const budget=(v)=>v===undefined||v===""?null:Number(v);
const GLOBAL_BUDGETS={p50:budget(process.env.BUDGET_P50_MS),p95:budget(process.env.BUDGET_P95_MS),p99:budget(process.env.BUDGET_P99_MS),errorRate:budget(process.env.MAX_ERROR_RATE)};
const ENDPOINT_BUDGETS=parseEndpointBudgets(process.env.BUDGET_ENDPOINT_MS);
let cookie="";
async function login(){
  const r=await fetch(B+"/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:"admin@resolveiq.local",password:"Admin@12345"})});
  const c=(r.headers.get("set-cookie")||"").match(/[^,;]+=[^;,]+/g)?.filter(p=>p.includes("_token")).join("; ");
  if(!c){ console.error("login failed"); process.exit(1); }
  cookie=c;
}
await login();
// The access token lives 15 minutes, so a long soak would spend its second half unauthenticated.
// On 401 the client re-logs in once and retries; the login is single-flight so a burst of 401s
// triggers one login instead of hundreds.
let reauth=null; let reauths=0;
function relogin(){ if(!reauth) reauth=login().then(()=>{reauths++;}).finally(()=>{reauth=null;}); return reauth; }
const endpoints=[
  {name:"incidents", path:"/incidents?limit=20"},
  {name:"analytics", path:"/analytics/overview?days=30"},
  {name:"knowledge-base", path:"/knowledge-base?limit=20"},
  {name:"notifications", path:"/notifications?limit=20"},
];
let idx=0; const results=[];
async function worker(){ while(idx<TOTAL){ const i=idx++; const ep=endpoints[i%endpoints.length]; const t=Date.now();
  try{
    let r=await fetch(B+ep.path,{headers:{Cookie:cookie}}); await r.text();
    if(r.status===401){ await relogin(); r=await fetch(B+ep.path,{headers:{Cookie:cookie}}); await r.text(); }
    results.push({ms:Date.now()-t,ok:r.ok,status:r.status,name:ep.name});
  } catch{ results.push({ms:Date.now()-t,ok:false,status:0,name:ep.name}); } } }
const start=Date.now();
await Promise.all(Array.from({length:CONC},worker));
const wall=(Date.now()-start)/1000; const ok=results.filter(r=>r.ok).length;
const lat=results.map(r=>r.ms);
const byEndpoint=summarizeByEndpoint(results);
const summary={concurrency:CONC,requests:TOTAL,ok,errors:TOTAL-ok,errorRate:+(((TOTAL-ok)/TOTAL)*100).toFixed(2),reauths,wallSeconds:+wall.toFixed(2),throughputRps:+(TOTAL/wall).toFixed(1),p50ms:percentile(lat,.5),p95ms:percentile(lat,.95),p99ms:percentile(lat,.99),byEndpoint};
console.log(JSON.stringify(summary,null,2));

// Regression gate: only enforced when a budget is configured, so interactive use is unchanged.
const breaches=[...checkBudgets("global", summary, GLOBAL_BUDGETS)];
for(const [name,b] of Object.entries(ENDPOINT_BUDGETS)) breaches.push(...checkBudgets(name, byEndpoint[name], b));
if(breaches.length){ console.error(`BUDGET FAIL: ${breaches.join(", ")}`); process.exitCode = 1; }
else if(Object.values(GLOBAL_BUDGETS).some(v=>v!=null)||Object.keys(ENDPOINT_BUDGETS).length){
  console.error(`BUDGET PASS (p50 ${summary.p50ms}/p95 ${summary.p95ms}/p99 ${summary.p99ms}ms, errorRate ${summary.errorRate}%)`);
  for(const name of Object.keys(ENDPOINT_BUDGETS)) console.error(`BUDGET PASS ${name} p95 ${byEndpoint[name].p95ms}ms`);
}
