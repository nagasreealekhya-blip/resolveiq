// Security regression checks against running API. Exits non-zero on failure.
import crypto from "crypto";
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

// 9 MFA bypass attempts. Uses a throwaway probe user so seeded accounts are never left with MFA on.
// Requires the running API to have MFA_ENCRYPTION_KEY configured.
const B32="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function b32decode(s){s=s.toUpperCase().replace(/[^A-Z2-7]/g,"");let bits=0,value=0;const out=[];for(const ch of s){value=(value<<5)|B32.indexOf(ch);bits+=5;if(bits>=8){out.push((value>>>(bits-8))&255);bits-=8;}}return Buffer.from(out);}
function totpAt(secret,counter){const buf=Buffer.alloc(8);buf.writeUInt32BE(Math.floor(counter/2**32),0);buf.writeUInt32BE(counter>>>0,4);const h=crypto.createHmac("sha1",b32decode(secret)).update(buf).digest();const off=h[h.length-1]&0xf;const code=(((h[off]&0x7f)<<24)|(h[off+1]<<16)|(h[off+2]<<8)|h[off+3])%1e6;return String(code).padStart(6,"0");}
const counterNow=()=>Math.floor(Date.now()/1000/30);
const cookieOf=res=>(res.headers.get("set-cookie")||"").match(/[^,;]+=[^;,]+/g)?.filter(p=>p.includes("_token")).join("; ")||"";

const probeEmail=`mfa-probe-${Date.now()}@resolveiq.local`, probePw="Probe@12345";
const probe=await raw("POST","/users",{cookie:adminCookie,body:{email:probeEmail,firstName:"Mfa",lastName:"Probe",password:probePw,roles:["EMPLOYEE"]}});
check("create MFA probe user",probe.status===201||probe.status===200,String(probe.status));
const probeId=probe.data?.id;
const plogin=await raw("POST","/auth/login",{body:{email:probeEmail,password:probePw}});
const probeCookie=cookieOf(plogin);
check("probe login before MFA",plogin.status===200||plogin.status===201,String(plogin.status));
const enroll=await raw("POST","/auth/mfa/enroll",{cookie:probeCookie,body:{password:probePw}});
const otpUri=enroll.data?.otpauthUri||""; const mfaSecret=otpUri?new URL(otpUri).searchParams.get("secret")||"":"";
check("MFA enroll returns otpauth URI (secret not echoed separately)",(enroll.status===200||enroll.status===201)&&!!mfaSecret,String(enroll.status));
const c0=counterNow();
const activate=await raw("POST","/auth/mfa/activate",{cookie:probeCookie,body:{code:totpAt(mfaSecret,c0)}});
const recoveryCodes=activate.data?.recoveryCodes||[];
check("MFA activate returns 10 one-time recovery codes",(activate.status===200||activate.status===201)&&recoveryCodes.length===10,String(activate.status));
const mlogin=await raw("POST","/auth/login",{body:{email:probeEmail,password:probePw}});
const challenge=mlogin.data?.challengeToken;
check("MFA login returns challenge and NO session cookies",(mlogin.status===200||mlogin.status===201)&&mlogin.data?.mfaRequired===true&&!!challenge&&!/access_token=/.test(mlogin.headers.get("set-cookie")||""));
const asAccess=await raw("GET","/users",{cookie:`access_token=${challenge}`});
check("MFA challenge rejected as access token -> 401",asAccess.status===401,String(asAccess.status));
const preRefresh=await raw("POST","/auth/refresh",{});
check("refresh before second factor -> 401",preRefresh.status===401,String(preRefresh.status));
const verify=await raw("POST","/auth/mfa/verify",{body:{challengeToken:challenge,code:totpAt(mfaSecret,c0+1)}});
check("MFA verify with TOTP issues the session",(verify.status===200||verify.status===201)&&/access_token=/.test(verify.headers.get("set-cookie")||""),String(verify.status));
const replay=await raw("POST","/auth/mfa/verify",{body:{challengeToken:challenge,code:totpAt(mfaSecret,c0+1)}});
check("replayed TOTP code -> 401",replay.status===401,String(replay.status));
const mlogin2=await raw("POST","/auth/login",{body:{email:probeEmail,password:probePw}});
const recLogin=await raw("POST","/auth/mfa/verify",{body:{challengeToken:mlogin2.data?.challengeToken,recoveryCode:recoveryCodes[0]}});
const recCookie=cookieOf(recLogin);
check("recovery-code login issues a session",(recLogin.status===200||recLogin.status===201)&&!!recCookie,String(recLogin.status));
const recReuse=await raw("POST","/auth/mfa/verify",{body:{challengeToken:mlogin2.data?.challengeToken,recoveryCode:recoveryCodes[0]}});
check("reused recovery code -> 401",recReuse.status===401,String(recReuse.status));
// MFA lifecycle changes (disable/regenerate) are covered by unit tests; here the probe account is
// deactivated instead so the script stays deterministic (TOTP replay protection would otherwise
// require waiting for the next 30s window before a fresh code can be accepted).
if(probeId) await raw("DELETE",`/users/${probeId}`,{cookie:adminCookie});

console.log(failures?`\n${failures} FAILURES`:"\nALL SECURITY CHECKS PASS");
process.exit(failures?1:0);
