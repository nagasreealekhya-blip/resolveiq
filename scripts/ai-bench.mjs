// Benchmark AI classify via API (provider chosen by OLLAMA_MODEL env on server) + direct Ollama tag latency.
const B=process.env.API||"http://localhost:4000/api/v1";
const login=await fetch(B+"/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:"admin@resolveiq.local",password:"Admin@12345"})});
const cookie=(login.headers.get("set-cookie")||"").match(/[^,;]+=[^;,]+/g).filter(p=>p.includes("_token")).join("; ");
const t0=Date.now(); const tags=await fetch((process.env.OLLAMA_URL||"http://localhost:11434")+"/api/tags").then(r=>r.json()).catch(e=>({error:String(e)}));
console.log("ollama tags ms:",Date.now()-t0,"models:",(tags.models||[]).map(m=>m.name));
for(const text of ["VPN network disconnects every few minutes","User cannot login, password locked out","Outlook crashes on startup with error"]){
  const s=Date.now();
  const r=await fetch(B+"/ai/classify",{method:"POST",headers:{"Content-Type":"application/json",Cookie:cookie},body:JSON.stringify({text})});
  const d=await r.json();
  console.log(`classify "${text.slice(0,30)}..." -> ${Date.now()-s}ms provider=${d.provider} category=${d.suggestion?.category} priority=${d.suggestion?.priority} confidence=${d.suggestion?.confidence}`);
}
