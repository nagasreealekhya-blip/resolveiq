// Authenticated API load test: /incidents + /analytics/overview mixed, configurable concurrency.
// Usage: node scripts/load-test-auth.mjs [concurrency] [totalRequests]
const B=process.env.API||"http://localhost:4000/api/v1";
const CONC=parseInt(process.argv[2]||"25"); const TOTAL=parseInt(process.argv[3]||"200");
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
console.log(JSON.stringify({concurrency:CONC,requests:TOTAL,ok,errors:TOTAL-ok,errorRate:+(((TOTAL-ok)/TOTAL)*100).toFixed(2),wallSeconds:+wall.toFixed(2),throughputRps:+(TOTAL/wall).toFixed(1),p50ms:p(.5),p95ms:p(.95),p99ms:p(.99),byPath:Object.fromEntries(Object.entries(byPath).map(([k,v])=>[k,{n:v.n,ok:v.ok,avgMs:Math.round(v.ms/v.n)}]))},null,2));
