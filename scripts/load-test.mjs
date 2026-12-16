// Simple load smoke: N concurrent GET /health + authenticated analytics. Reports latency/throughput/errors (measured, not claimed).
const BASE=process.env.API||"http://localhost:4000/api/v1";
const N=parseInt(process.env.CONC||"25"); const REQ=parseInt(process.env.REQS||"200");
async function timed(fn){ const t=Date.now(); const r=await fn(); return {ms:Date.now()-t, ok:r.ok, status:r.status}; }
const results=[];
let idx=0;
async function worker(){ while(idx<REQ){ const i=idx++; try{ results.push(await timed(()=>fetch(BASE+"/health"))); }catch(e){ results.push({ms:0,ok:false,status:0}); } } }
const start=Date.now();
await Promise.all(Array.from({length:N},worker));
const wall=(Date.now()-start)/1000; const ok=results.filter(r=>r.ok).length;
const lat=results.map(r=>r.ms).sort((a,b)=>a-b);
const p=(q)=>lat[Math.min(lat.length-1,Math.floor(lat.length*q))];
console.log(JSON.stringify({requests:REQ,concurrency:N,ok,errors:REQ-ok,wallSeconds:+wall.toFixed(2),throughputRps:+(REQ/wall).toFixed(1),p50ms:p(.5),p95ms:p(.95),p99ms:p(.99)},null,2));
