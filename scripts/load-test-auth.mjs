// Authenticated API load test: /incidents + /analytics/overview mixed, configurable concurrency.
// Usage: node scripts/load-test-auth.mjs [concurrency] [totalRequests]
// Optional regression budgets (fail the process on breach, used by the nightly workflow):
//   BUDGET_P50_MS, BUDGET_P95_MS, BUDGET_P99_MS, MAX_ERROR_RATE (percent, default checked only when set)
const B=process.env.API||"http://localhost:4000/api/v1";
const CONC=parseInt(process.argv[2]||"25"); const TOTAL=parseInt(process.argv[3]||"200");
const budget=(v)=>v===undefined||v===""?null:Number(v);
const BUDGETS={p50:budget(process.env.BUDGET_P50_MS),p95:budget(process.env.BUDGET_P95_MS),p99:budget(process.env.BUDGET_P99_MS),errorRate:budget(process.env.MAX_ERROR_RATE)};
const login=await fetch(B+"/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:"admin@resolveiq.local",password:"Admin@12345"})});
const cookie=(login.headers.get("set-cookie")||"").match(/[^,;]+=[^;,]+/g).filter(p=>p.includes("_token")).join("; ");
if(!cookie){ console.error("login failed"); process.exit(1); }
const paths=["/incidents?limit=20","/analytics/overview?days=30","/knowledge-base?limit=20","/notifications?limit=20"];
let idx=0; const results=[];
async function worker(){ while(idx<TOTAL){ const i=idx++; const p=paths[i%paths.length]; const t=Date.now();
  try{ const r=await fetch(B+p,{headers:{Cookie:cookie}}); await r.text(); results.push({ms:Date.now()-t,ok:r.ok,status:r.status,path:p}); }
  catch{ results.push({ms:Date.now()-t,ok:false,status:0,path:p}); } } }
const start=Date.now();
await Promise.all(Array.from({length:CONC},worker));
const wall=(Date.now()-start)/1000; const ok=results.filter(r=>r.ok).length;
const lat=results.map(r=>r.ms).sort((a,b)=>a-b); const p=q=>lat[Math.min(lat.length-1,Math.floor(lat.length*q))];
const byPath={}; for(const r of results){ byPath[r.path]=byPath[r.path]||{n:0,ok:0,ms:0}; const b=byPath[r.path]; b.n++; if(r.ok)b.ok++; b.ms+=r.ms; }
const summary={concurrency:CONC,requests:TOTAL,ok,errors:TOTAL-ok,errorRate:+(((TOTAL-ok)/TOTAL)*100).toFixed(2),wallSeconds:+wall.toFixed(2),throughputRps:+(TOTAL/wall).toFixed(1),p50ms:p(.5),p95ms:p(.95),p99ms:p(.99),byPath:Object.fromEntries(Object.entries(byPath).map(([k,v])=>[k,{n:v.n,ok:v.ok,avgMs:Math.round(v.ms/v.n)}]))};
console.log(JSON.stringify(summary,null,2));

// Regression gate: only enforced when a budget is configured, so interactive use is unchanged.
const breaches=[];
if(BUDGETS.p50!==null&&summary.p50ms>BUDGETS.p50) breaches.push(`p50 ${summary.p50ms}ms > ${BUDGETS.p50}ms`);
if(BUDGETS.p95!==null&&summary.p95ms>BUDGETS.p95) breaches.push(`p95 ${summary.p95ms}ms > ${BUDGETS.p95}ms`);
if(BUDGETS.p99!==null&&summary.p99ms>BUDGETS.p99) breaches.push(`p99 ${summary.p99ms}ms > ${BUDGETS.p99}ms`);
if(BUDGETS.errorRate!==null&&summary.errorRate>BUDGETS.errorRate) breaches.push(`errorRate ${summary.errorRate}% > ${BUDGETS.errorRate}%`);
if(breaches.length){ console.error(`BUDGET FAIL: ${breaches.join(", ")}`); process.exitCode = 1; }
if(Object.values(BUDGETS).some(v=>v!==null)) console.error(`BUDGET PASS (p50 ${summary.p50ms}/p95 ${summary.p95ms}/p99 ${summary.p99ms}ms, errorRate ${summary.errorRate}%)`);
