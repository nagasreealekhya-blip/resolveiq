// Security regression checks against running API. Exits non-zero on failure.
const B=process.env.API||"http://localhost:4000/api/v1";
let failures=0; const check=(name,ok,detail="")=>{ console.log(`${ok?"PASS":"FAIL"} ${name} ${detail}`); if(!ok) failures++; };
async function raw(method,path,{body,cookie,origin}={}){ const r=await fetch(B+path,{method,headers:{"Content-Type":"application/json",...(cookie?{Cookie:cookie}:{}),...(origin?{Origin:origin}:{})},body:body?JSON.stringify(body):undefined}); const d=await r.json().catch(()=>({})); return {status:r.status,data:d,headers:r.headers}; }
const login=await raw("POST","/auth/login",{body:{email:"admin@resolveiq.local",password:"Admin@12345"}});
const adminCookie=(login.headers.get("set-cookie")||"").match(/[^,;]+=[^;,]+/g).filter(p=>p.includes("_token")).join("; ");
check("admin login",login.status===201||login.status===200);
// 1 unauthenticated
const unauth=await raw("GET","/users"); check("unauth /users -> 401",unauth.status===401,String(unauth.status));
const unauthHealth=await raw("GET","/health"); check("public /health -> 200",unauthHealth.status===200);
// 2 employee cannot list users (RBAC)
const emp=await raw("POST","/auth/login",{body:{email:"employee@resolveiq.local",password:"Employee@123"}});
const empCookie=(emp.headers.get("set-cookie")||"").match(/[^,;]+=[^;,]+/g).filter(p=>p.includes("_token")).join("; ");
const empUsers=await raw("GET","/users",{cookie:empCookie}); check("employee /users -> 403",empUsers.status===403,String(empUsers.status));
// 3 employee trying to read another user's incident (IDOR): create incident as admin, employee tries read
const inc=await raw("POST","/incidents",{cookie:adminCookie,body:{title:"Security IDOR probe",description:"probe",priority:"LOW"}});
const idor=await raw("GET",`/incidents/${inc.data.id}`,{cookie:empCookie});
check("employee IDOR read other's incident -> 403",idor.status===403,String(idor.status));
// 4 bad transition
const bad=await raw("PATCH",`/incidents/${inc.data.id}/status`,{cookie:adminCookie,body:{status:"RESOLVED"}});
check("invalid OPEN->RESOLVED -> 400",bad.status===400,String(bad.status));
// 5 CSRF origin check
const csrf=await raw("POST","/incidents",{cookie:adminCookie,origin:"http://evil.example",body:{title:"csrf probe",description:"x"}});
check("cross-origin mutating cookie request -> 403",csrf.status===403,String(csrf.status));
// 6 refresh rotation: reuse old refresh after rotation must fail
const l2=await raw("POST","/auth/login",{body:{email:"employee@resolveiq.local",password:"Employee@123"}});
const c1=(l2.headers.get("set-cookie")||"");
const refresh1=c1.match(/refresh_token=[^;,]+/)?.[0];
const r1=await raw("POST","/auth/refresh",{cookie:refresh1});
const c2=(r1.headers.get("set-cookie")||""); const refresh2=c2.match(/refresh_token=[^;,]+/)?.[0];
const reuse=await raw("POST","/auth/refresh",{cookie:refresh1});
check("refresh rotation issues new token",(r1.status===200||r1.status===201)&&refresh2&&refresh2!==refresh1, String(r1.status));
check("reused old refresh token -> 401",reuse.status===401,String(reuse.status));
// 7 wrong password + lockout-ish handling (no 500)
const wrong=await raw("POST","/auth/login",{body:{email:"admin@resolveiq.local",password:"wrong-password"}});
check("wrong password -> 401 not 500",wrong.status===401,String(wrong.status));
// 8 SQLi probe in search returns safely (400/200, not 500)
const sqli=await raw("GET",`/incidents?search=${encodeURIComponent("' OR 1=1 --")}`,{cookie:adminCookie});
check("SQLi probe handled safely",sqli.status===200,String(sqli.status));
console.log(failures?`\n${failures} FAILURES`:"\nALL SECURITY CHECKS PASS");
process.exit(failures?1:0);
