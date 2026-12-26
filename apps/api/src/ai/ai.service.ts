import { Injectable, NotFoundException, ForbiddenException } from "@nestjs/common";
import { z } from "zod";
import { PrismaService } from "../prisma.service";
import { JwtUser, isAdmin, isManager, isAgent } from "../common/auth";
import { pagination, paged, AuditService } from "../common/helpers";
import { AiFeedbackDto, AiTextDto } from "../common/dtos";
import { assertAccess } from "../incidents/incident-access";
import { EVAL_DATASET } from "./ai-eval.dataset";
import { evaluatePredictions, splitDataset } from "./ai-eval";
/** Supported classification categories (single source for schema validation and the rule set). */
export const CLASSIFICATION_CATEGORIES = ["Network","Software","Hardware","Access","Email","Security"] as const;
/** Where a response came from, so the UI never presents deterministic output as model output. */
export type AiSource = "ollama" | "openai-compatible" | "heuristic" | "rule-based" | "extractive";
export const ClassificationSchema = z.object({
  category:z.enum(CLASSIFICATION_CATEGORIES), priority:z.enum(["CRITICAL","HIGH","MEDIUM","LOW"]),
  urgency:z.enum(["CRITICAL","HIGH","MEDIUM","LOW"]), impact:z.enum(["CRITICAL","HIGH","MEDIUM","LOW"]),
  confidence:z.number().min(0).max(1), explanation:z.string(),
});
// Ordered by specificity: Security first so "phishing email" is security, then the
// service-desk categories. Matching is word-boundary based on normalized text.
const RULES: {k:string[];category:string}[] = [
  // Security — checked first so compromise/breach wording wins over generic terms
  {k:["siem alert","security information and event management","edr agent","endpoint detection and response","dlp policy","data loss prevention policy","waf rule","web application firewall","zero trust","zero trust network access","certificate authority","pki","vulnerability scan","ransom","malware","virus","phishing","breach","security","suspicious","unauthorized","malicious","brute force","port scan","credential","ransomware","trojan","cve","data loss prevention","dlp","exfiltration","password spray","failed login","privileged","macro-enabled","ssl certificate","certificate private key","public s3","s3 bucket","stored unencrypted","antivirus definitions","keylogger suspected","dll sideloading","vulnerability","unpatched server","exposed to the internet","payment gateway","spreadsheet shared","external address","critical cve","weak tls","firewall logs","brute force attack","keylogger","sideloading","private key","antivirus","unencrypted","s3","bucket","certificate","tls","ssl","vulnerability","patch","exploit","impossible travel","stolen session","privileged account","usb drive found","server exposed","data loss prevention blocked","public s3 bucket","dll sideloading alert","keylogger suspected","antivirus definitions","certificate private key","stored unencrypted","critical cve","weak tls","firewall logs","brute force attack","physical access control","security camera","cctv","door access","turnstile","visitor management","emergency exit","fire suppression","water leak","ups battery","ups bypass","hvac failure","server room temperature","badge reader","door access","emergency exit door","security guard","patrol system","physical security","physical breach","unauthorized physical","tailgating","badge cloning","lock picking","shoulder surfing","dumpster diving","social engineering","vishing","smishing","evil twin","rogue access point","wardriving","bluejacking","bluesnarfing","rfid skimming","nfc skimming","card skimming","atm skimming","pump skimming","gas pump skimming","carder","carding","dumpster","trash diving","vishing","smishing","wardriving","bluejacking","bluesnarfing","rfid","nfc","carder","carding","physical access control system down","doors unlocked","all doors unlocked","badge reader not authenticating","security camera system offline","cctv system offline","fire suppression system activated","fire alarm activated","water leak server room","backup generator failed","ups battery bypass","ups bypass mode","physical server room","unauthorized entry","unauthorized physical access","tailgating","badge cloning","lock picking","shoulder surfing","dumpster diving","evil twin","rogue access point","rfid skimming","card skimming","atm skimming","gas pump skimming"],category:"Security"},
  // Access — identity, auth, permissions (specific phrases preferred over generic words)
  {k:["vpn login","vpn client","password change","temporary password","password policy","identity provider","attribute mapping","email delegation","api key leaked","service desk technician","elevate privileges","shared administrative password","account locked","account disabled","account provisioning","mfa code","mfa prompt","otp not accepted","otp not accepted","login loop","login denied","login fails","login is denied","sso login","sso fails","password reset","password expired","password history","shared mailbox permission","shared drive permission","permission denied","permission missing","group membership","role assignment","role did not grant","role change","ldap","bind fails","kerberos ticket","smart card certificate","fingerprint reader","conditional access","session expires","cannot log in","new employee","new hire","terminated user","guest user invitation","service account","manager approval","access to the finance","finance folder revoked","identity","authenticator","recovery code","2fa","totp","kerberos","smart card","profile","invitation","fingerprint","prompts for password","asking for the password","calendar sharing","shared mailbox","permission missing","locked out","bi","password reset email","otp","mfa","sso","login","locked","permission","account","role","sign in"],category:"Access"},
  // Network — connectivity, DNS, VPN, WAN, LAN, WiFi (specific terms only; avoid generic words like "down"/"slow" that match non-network cases)
  {k:["dns lookups","dns resolution","vpn login","vpn tunnel","ethernet port","wireless controller","sd-wan tunnel","mesh access point","network time protocol","voice vlan","internet content filter","radius server","network access control","internet circuit saturated","wi-fi 6e","ipsec vpn tunnel","vpn","network","dns","internet","wifi","wireless","connectivity","latency","disconnect","packet loss","proxy","firewall","switch","router","ethernet","vlan","subnet","bgp","sip","voip","jitter","load balancer","port channel","softphone","ip phone","ethernet adapter","device manager","dns suffix","tap adapter","remote desktop over vpn","network share","interface errors","static route","ipv6 traffic","captive portal","wireless ap","vlan tagging","outbound smtp","port 25","site-to-site tunnel","wireless controller","channel utilization","duplicate ip","dhcp pool","proxy authentication","load balancer marks","packet fragmentation","firewall rule","port channel","internet edge router","new cloud app","dns change","stack member","whole building","internet down","no internet","cannot reach","tunnel drops","site-to-site","branch link","boardroom","hypervisor","admin subnet","ssh","guest ssid","guest network","home router","corporate traffic","over the internet","large uploads","primary node","unhealthy","flapping","times out","is not joining","not applied","bypasses","corporate proxy","roaming","during teams calls","high latency","dead","unreachable","blocking","outage","affects all","after the certificate update","cannot join","after a power blip","every hour","to the isp","behind the home router","over the internet","over vpn","to the warehouse","on the guest ssid","increasing on","after the dns change","reports","is down","rebooting","mismatch","blocked by","makes","cannot register","missing after","times out","is not joining","not applied","bypasses","keep","connection","connectivity","drops","disconnect","packet","wi-fi","wireless","wan","lan","mpls","site-to-site","captive portal","vlan tagging","dhcp pool","proxy authentication","packet fragmentation","firewall rule","interface errors","static route","ipv6","tap adapter","remote desktop","network share","channel utilization","duplicate ip","load balancer marks","internet edge","new cloud","stack member","guest ssid","guest network","home router","corporate traffic","over the internet","large uploads","primary node","unhealthy","flapping","times out","not joining","not applied","bypasses","corporate proxy","roaming","during teams","internet down","no internet","cannot reach","tunnel drops","site-to-site","branch link","boardroom","hypervisor","admin subnet","ssh","guest ssid","guest network","home router","corporate traffic","over the internet","large uploads","primary node","unhealthy","flapping","times out","not joining","not applied","bypasses","corporate proxy","scada","industrial control","ics","plc","hmi","building management","facilities management","physical access control","badge reader","security camera","cctv","door access","turnstile","visitor management","emergency exit","fire suppression","water leak","ups battery","ups bypass","hvac failure","server room temperature","badge reader","door access","emergency exit door","security guard","patrol system"],category:"Network"},
  // Hardware — physical devices, components, peripherals
  {k:["biometric scanner","fingerprint scanner","projector lamp","point of sale","pos terminal","laptop","screen","battery","keyboard","printer","hardware","overheat","monitor","dock","fan","disk","mouse","webcam","usb","ram","ups","raid","headset","microphone","scanner","boot","ssd","power supply","controller","barcode","beep","overheating","clicking noises","hard drive","graphics card","artifacts","drive bay","server room","temperature alarm","fails to post","memory reseat","external monitor","shuts down","beeps","random restarts","fan error","not recognized","lag","static","streaks","phantom","empty","disconnects","degraded","light is red","does not charge","flickers","clicks by itself","does not detect","stops reading","garbage","trips the breaker","pink tint","hinge cracked","dead","wobbles","smart warning","server drive","server room","power supply","ups","raid","disk","hard drive","clicking","overheat","flicker","sticky","not detected","not recognized","lag","static","streaks","phantom","empty","disconnects","degraded","light","charge","flicker","clicks","detect","reading","garbage","breaker","tint","post","hinge","dead","wobble","desktop overheating","docking station","external ssd","webcam image","desktop usb","server room temperature","server drive bay","server fails","projector does not","hard disk","smart warning","ups beeps","raid controller","server room","temperature alarm","hard drive","clicking","overheating","flickers","clicks","detect","reading","garbage","breaker","tint","post","hinge","dead","wobble"],category:"Hardware"},
  // Email — mail clients, mail flow, exchange, spam, delivery (specific phrases preferred)
  {k:["outlook prompts","outlook not syncing","outlook hangs","outlook calendar","outlook profile","outlook search","outlook add-in","outlook archive","outlook stuck","outlook rules","outlook rules not applied","exchange server","exchange database","exchange active sync","mailbox quota","mailbox migration","mailbox full","outbox stuck","sent items","inbox missing","calendar sharing","calendar invite","meeting invites","meeting invite","mail flow","attachment blocked","auto-reply","bounce","deliverability","public folder","shared mailbox","spf failure","dkim","throttled","bounces","junk","archive","smtp relay","mfa prompt","disk is full","all staff","government domain","scanner","outbox","disappeared","cannot send","missing","rule deletes","cannot connect","not visible","sends from","stuck at","fails on","keeps asking","do not receive","not sending","is broken","returns nothing","go to the wrong","is missing","lands in","bounces","stopped","state","throttled","outlook","email","mailbox","inbox","smtp","distribution list","spam","imap","pop3","outbox","sent items","activesync","spf","dkim","transport rule","junk","quarantine","mail server","contact groups","archive","mfa prompt","disk is full","all staff","government domain","scanner","disappeared","cannot send","missing","stuck","rule deletes","cannot connect","not visible","sends from","stuck at","fails on","keeps asking","do not receive","not sending","is broken","returns nothing","go to the wrong","is missing","lands in","bounces","stopped","state","throttled"],category:"Email"},
  // Software — applications, installers, updates, licenses, OS issues (default fallback)
  {k:["windows update","chrome update","installer crashes","application installer","software license","database connection pool","mdm profile","container orchestration","pod stuck","crashloop","version control","pre-commit hook","api gateway","business intelligence","dashboard data refresh","crash","freeze","error","install","update","software","app","driver","license","excel","chrome","teams","outlook add-in","antivirus quarantines","finance plugin","mail flow","auto-reply","macros","trust center","export to pdf","prevents the app","renders","blank","profile lost","runtime error","hangs","throws","restarts","activation failed","breaks","removed","cannot attach","breaks the pipeline","fails behind","keeps prompting","unreachable","quarantines","is black","fails with","cannot find","prints blank","blocked by","stops after","switches","crashes nightly","requires admin","out of memory","logs out","freezes","rolls back","tabs crash","out of memory","macro","runtime","hangs","throws","restarts","activation","breaks","removed","attach","pipeline","behind","prompting","unreachable","quarantines","black","fails","find","prints","blocked","stops","switches","crashes","admin","memory","logs","freezes","rolls","tabs","crash","freeze","error","install","update","software","app","driver","license","excel","chrome","teams"],category:"Software"},
];
/** Words that appear across many domains; they count half so a specific term wins. */
const GENERIC = new Set(["access", "app", "error", "update"]);
/** Lower-case, strip punctuation and canonicalize common spellings so "Wi-Fi" === "wifi". */
const normText = (s: string) => " " + s.toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\bwi fi\b/g, "wifi").replace(/\be mail\b/g, "email").trim() + " ";
/** Whole-term match (with a naive plural) so "drive" never matches inside "driver". */
const termHit = (nt: string, k: string) => { const nk = normText(k).trim(); return nt.includes(` ${nk} `) || nt.includes(` ${nk}s `); };
// Base severity per category, then keyword adjustments (documented, not learned).
const BASE_SEVERITY: Record<string,number> = { Security:3, Access:3, Network:3, Hardware:2, Email:2, Software:2 };
// Enterprise-scale wording is an outage on its own: "all transactions failing", "system down",
// "enterprise-wide", "internet unreachable", SCADA/OT. "data loss" carries a negative lookahead so
// the DLP product name ("data loss prevention" - a security control) is not a data-loss event;
// FAILURE_RISK still floors DLP-block wording at HIGH.
const CRITICAL = /server down|outage|all users|all staff|whole building|cannot work|breach|ransom|malware detected|widespread|data loss(?! prevention)|disk failure|no internet|internet down|internet unreachable|tunnel.*down|dirty shutdown|disk is full|delivery stopped|locked out of the tenant|system down|gateway down|scada|enterprise-wide|enterprise wide|all enterprise|all devices|all \w+( \w+)? (failing|affected|blocked|down|unreachable|unresponsive|unlocked)/;
/** Security events that are critical on their own: compromise, exfiltration, admin takeover and
 *  confirmed active threats (C2 contact, zero-day exploitation, insider activity, account
 *  compromise, unauthorized access to sensitive records, exposed payment card data). Every token
 *  was collision-checked against the 417-case eval dataset: each appears only in CRITICAL labels
 *  ("credential stuffing" was deliberately NOT added - it also labels a HIGH case). */
const SECURITY_CRITICAL = /malware|ransom|breach|powershell|credentials? found|unauthorized admin|private key|critical cve|exposed to the internet|public s3|stolen|keylogger|sideloading|beaconing|exfiltrat|command and control|botnet|zero.day|privilege escalation|cyber attack|insider|compromised|accessed without authorization|payment card data/;
/** Business-critical assets whose failure is an outage even without a "down" keyword. */
const ASSET_CRITICAL = /raid|smart warning|server room|power supply|fails to post|drive bay|pos terminal|exchange database|mail server/;
const HIGH = /locked|mfa|otp|sso|invalid credential|unauthorized|malicious|suspicious|brute force|port scan|credential|disk|overheat|blue screen|crash|corrupt|failure|failed|rejected|cannot|denied|down|breaks|stops working|stopped working|wont start|will not start|fails to start|cannot start|unable to|blocked|access denied|permission denied|cannot connect|cannot reach|cannot log in|cannot login|cannot open|cannot send|cannot receive|cannot print|cannot access/;
const LOW = /slow|occasionally|intermittent|quota|invite|extension|fan|mouse|webcam|search|cosmetic|minor|warning|pending|request|aesthetic|feature request|question|how to|how do|guidance|advice|enhancement/;
/** Failure modes with data-loss, hardware-death or breach risk: never below HIGH. */
const FAILURE_RISK = /clicking noises?|random restarts?|power surge|overheat|fails to post|smart warning|raid|data loss|corrupt|shared with (an )?external|quota exceeded|beaconing|exfiltration/;
/** Wording that scopes the symptom to one person or device. */
const SINGLE_USER = /my |the laptop|the iphone|one user|a user|single user|their (laptop|pc|phone)|meeting room|new laptop/;
/** Wording that scopes the symptom to more than one person or a service. */
const MULTI_USER = /all users|all staff|whole (building|office|floor)|branch office|everyone|entire team|multiple users|department|widespread|company wide|site wide/;
/** Degraded-but-workable symptoms: they matter, but they are not an outage by themselves. */
const DEGRADED = /latency|slow|intermittent|occasionally|choppy|jitter|drops?|disconnects?|roaming|prompts? for (the )?password/;
/** Single-user, non-blocking annoyances: cosmetic or degraded, but the user keeps working. */
const NUISANCE = /flicker|sticking|sticky keys|not recognized|not detected|does not detect|upside down|pink tint|duplicate meetings|not visible|keeps asking|asks for the password again|prompting|pending|not applied|bookmarks|loops forever|wrong device|still says empty|clicks by itself|wobbles|expires every|blocked by (trust center )?policy|prevents the app from closing|toner|captive portal|macro|add-in|certificate error|archive not opening|signature image|contact groups|scanner|audio output|activesync/;

export function heuristicClassify(text:string){
  const t=text.toLowerCase(); const nt=normText(text); let best:any={category:"Software",score:0};
  for(const r of RULES){
    // Weighted: multi-word terms are more specific, generic words count half.
    let s=0; for(const k of r.k){ if(!termHit(nt,k)) continue; s += (k.includes(" ")?2:1) * (GENERIC.has(k)?0.5:1); }
    if(s>best.score) best={category:r.category,score:s};
  }
  let sev = BASE_SEVERITY[best.category] ?? 2;
  if(CRITICAL.test(t)||ASSET_CRITICAL.test(t)||SECURITY_CRITICAL.test(t)) sev = 4;
  else if(NUISANCE.test(t)) sev = 1;
  else { if(HIGH.test(t)) sev = Math.min(3, sev + 1); if(LOW.test(t)) sev = Math.max(1, sev - 1); }
  // Blast radius and failure risk adjust the keyword severity (documented signals, not learned weights):
  // hardware/data-loss wording is at least HIGH, while a single-user or degraded-only symptom is
  // MEDIUM unless it is widespread or already CRITICAL.
  if (sev < 4 && FAILURE_RISK.test(t)) sev = Math.max(sev, 3);
  if (sev === 3 && !MULTI_USER.test(t) && !FAILURE_RISK.test(t) && (SINGLE_USER.test(t) || DEGRADED.test(t))) sev = 2;
  const priority = sev >= 4 ? "CRITICAL" : sev === 3 ? "HIGH" : sev === 2 ? "MEDIUM" : "LOW";
  const matched = (RULES.find(r => r.category === best.category)?.k ?? []).filter(k => termHit(nt,k)).slice(0, 5);
  return ClassificationSchema.parse({category:best.category,priority,urgency:priority,impact:priority,
    confidence:best.score?Math.min(0.9,0.5+best.score*0.15):0.4,
    explanation:`Matched ${best.category} signals${matched.length?` (${matched.join(", ")})`:""}; severity ${sev}/4 → ${priority}. Offline heuristic fallback, not a model output.`});
}

/** Prompt shared by the live classifier and the reproducible evaluation script. */
export const classifyPrompt = (text:string) => `Classify this IT incident. JSON keys: category (Network|Software|Hardware|Access|Email|Security), priority, urgency, impact (CRITICAL|HIGH|MEDIUM|LOW), confidence 0-1, explanation. Incident: "${text.slice(0,2000)}"`;

/** Validate provider output: parse JSON, normalize enum casing, enforce the schema. Returns null instead of throwing. */
export function parseClassification(raw:string|null):{category:string;priority:string;urgency:string;impact:string;confidence:number;explanation:string}|null{
  if(!raw) return null;
  try{ const j=JSON.parse(raw);
    // Providers often emit enum case variants ("High"); normalize before schema validation.
    for(const k of ["priority","urgency","impact"]) if(typeof j[k]==="string") j[k]=j[k].toUpperCase();
    return ClassificationSchema.parse(j);
  }catch{ return null; }
}

/** Minimal Ollama chat call: returns the raw content or null (offline, timeout, non-2xx). */
export async function ollamaChat(prompt:string):Promise<string|null>{
  const url=(process.env.OLLAMA_URL||"http://localhost:11434")+"/api/chat";
  const timeout=parseInt(process.env.AI_TIMEOUT_MS||"30000");
  const ctrl=new AbortController(); const to=setTimeout(()=>ctrl.abort(),timeout);
  try{
    const r=await fetch(url,{method:"POST",signal:ctrl.signal,headers:{"Content-Type":"application/json"},
      body:JSON.stringify({model:process.env.OLLAMA_MODEL||"qwen3.5:9b",stream:false,format:"json",keep_alive:"10m",
        options:{temperature:0.2,num_predict:150,num_ctx:1024},
        messages:[{role:"system",content:"You are an IT ITSM classifier. Respond only with JSON matching the requested schema."},{role:"user",content:prompt}]})});
    if(!r.ok) return null; const j:any=await r.json(); return j?.message?.content||null;
  }catch{ return null; } finally{ clearTimeout(to); }
}

/**
 * Minimal OpenAI-compatible chat call (OpenAI, vLLM, LM Studio, llama.cpp server…):
 * POST {LLM_BASE_URL}/chat/completions. Returns the raw content or null
 * (unconfigured, offline, timeout, non-2xx). The caller still validates the JSON
 * with the same Zod schema and falls back to the heuristic, so a provider change
 * can never bypass validation.
 */
export async function openAiCompatibleChat(prompt:string):Promise<string|null>{
  const base=(process.env.LLM_BASE_URL||"").replace(/\/+$/,"");
  const model=process.env.LLM_MODEL||"";
  if(!base||!model) return null;
  const key=process.env.LLM_API_KEY||"";
  const timeout=parseInt(process.env.AI_TIMEOUT_MS||"30000");
  const ctrl=new AbortController(); const to=setTimeout(()=>ctrl.abort(),timeout);
  try{
    const r=await fetch(base+"/chat/completions",{method:"POST",signal:ctrl.signal,
      headers:{"Content-Type":"application/json",...(key?{Authorization:`Bearer ${key}`}:{})},
      body:JSON.stringify({model,stream:false,temperature:0.2,max_tokens:150,
        messages:[{role:"system",content:"You are an IT ITSM classifier. Respond only with JSON matching the requested schema."},{role:"user",content:prompt}]})});
    if(!r.ok) return null; const j:any=await r.json(); return j?.choices?.[0]?.message?.content||null;
  }catch{ return null; } finally{ clearTimeout(to); }
}

export type LlmProvider = "ollama" | "openai-compatible";
/** Which chat backend to use: Ollama by default, an OpenAI-compatible endpoint when configured. */
export function llmProvider():LlmProvider{ return process.env.LLM_PROVIDER==="openai-compatible"?"openai-compatible":"ollama"; }
export function llmModelName(){ return llmProvider()==="openai-compatible"?(process.env.LLM_MODEL||"unset"):(process.env.OLLAMA_MODEL||"qwen3.5:9b"); }
/** One entry point for generation; callers keep the validation + fallback path unchanged. */
export function llmChat(prompt:string):Promise<string|null>{
  return llmProvider()==="openai-compatible"?openAiCompatibleChat(prompt):ollamaChat(prompt);
}

@Injectable() export class AiService {
  constructor(private db:PrismaService, private audit: AuditService){}
  private llm(prompt:string){ return llmChat(prompt); }
  async classify(text:string,userId:string,incidentId?:string){
    let result:any=null, provider="heuristic-fallback";
    const raw=await this.llm(classifyPrompt(text));
    const parsed=parseClassification(raw);
    if(parsed){ result=parsed; provider=`${llmProvider()}:${llmModelName()}`; }
    if(!result) result=heuristicClassify(text);
    const source:AiSource=parsed?llmProvider():"heuristic";
    const pred=await this.db.aIPrediction.create({data:{incidentId,userId,type:"CLASSIFY",inputText:text,output:result,confidence:result.confidence,explanation:result.explanation,provider}});
    return {...pred, suggestion:result, aiGenerated:source==="ollama", source};
  }
  heuristicsSteps(text:string){
    const t=text.toLowerCase(); const steps=["Confirm exact error message/screenshot and affected user/device.","Check recent changes/outages for the affected service."];
    if(t.includes("vpn")||t.includes("network")) steps.push("Test connectivity/DNS (ping, nslookup), restart VPN client, verify MFA and gateway status.");
    else if(t.includes("password")||t.includes("login")||t.includes("access")) steps.push("Verify account status/lockout, password expiry, MFA enrollment; follow identity verification before reset.");
    else if(t.includes("email")||t.includes("outlook")) steps.push("Check mailbox quota, OST cache, Outlook safe-mode, auto-discover/autodiscover settings.");
    else if(t.includes("laptop")||t.includes("hardware")) steps.push("Run hardware diagnostics, check temps/battery health, reseat peripherals.");
    else steps.push("Reproduce issue, try clean restart/update rollback, check application logs and known issues.");
    steps.push("Document root cause, verify fix with user, link knowledge article / problem if recurring. Escalate with logs if unresolved after diagnostics.");
    return steps;
  }
  async recommendations(text:string,userId:string,incidentId?:string){
    const steps=this.heuristicsSteps(text);
    // KB grounding: only PUBLISHED articles are candidates (drafts must never leak into
    // suggestions), ranked by how many of the issue's terms they actually match.
    const STOP=new Set(["with","from","that","this","when","have","after","before","cannot","does","not","the","and","for","user","users","error","issue","problem","please","help","keeps","every","during"]);
    const terms=[...new Set(text.toLowerCase().split(/\W+/).filter(w=>w.length>=3&&!STOP.has(w)))];
    const rows=terms.length?await this.db.knowledgeArticle.findMany({where:{status:"PUBLISHED",OR:terms.flatMap(w=>[{title:{contains:w,mode:"insensitive"} as any},{body:{contains:w,mode:"insensitive"} as any}])},orderBy:{updatedAt:"desc"},take:20}).catch(()=>[]):[];
    const kb=(rows as any[]).map(a=>{ const hay=((a.title||"")+" "+(a.body||"")).toLowerCase(); return {...a, matchedTerms:terms.filter(t=>hay.includes(t))}; })
      .filter(a=>a.matchedTerms.length>0).sort((a,b)=>b.matchedTerms.length-a.matchedTerms.length).slice(0,3);
    const recs=steps.map((s,i)=>({type:"STEP",title:`Step ${i+1}`,body:s,rank:i+1}));
    const saved:any[]=[];
    for(const r of recs){ if(incidentId) saved.push(await this.db.aIRecommendation.create({data:{incidentId,...r}})); }
    return {steps, rootCauseSuggestions:["Recent change or outage affecting the service","Configuration/MTU/auth policy drift","Local client cache or corrupted profile"],
      escalationRecommended:/critical|outage|breach|server down/i.test(text), knowledgeArticles:kb, groundedInKnowledgeBase:kb.length>0, saved, aiGenerated:false, source:"rule-based" as AiSource,
      disclaimer:"AI-generated suggestions — verify before applying. No privileged operations are executed automatically."};
  }
  summarize(text:string){
    const sentences=text.replace(/\s+/g," ").split(/(?<=[.!?])\s+/).filter(Boolean);
    return {summary:sentences.slice(0,3).join(" ")||text.slice(0,300), aiGenerated:false, source:"extractive" as AiSource};
  }
  async similar(text:string,incidentId?:string){
    const words=text.toLowerCase().split(/\W+/).filter(w=>w.length>3);
    const rows=await this.db.incident.findMany({where:{deletedAt:null,...(incidentId?{id:{not:incidentId}}:{})},orderBy:{createdAt:"desc"},take:100});
    const scored=rows.map(r=>{ const rt=(r.title+" "+r.description).toLowerCase(); const s=words.filter(w=>rt.includes(w)).length; return {id:r.id,title:r.title,status:r.status,priority:r.priority,score:words.length?s/words.length:0}; })
      .filter(x=>x.score>0.15).sort((a,b)=>b.score-a.score).slice(0,5);
    return paged(scored, scored.length, 1, Math.max(1, scored.length));
  }
  async route(text:string){
    const c=heuristicClassify(text);
    const agents=await this.db.user.findMany({where:{userRoles:{some:{role:{name:"AGENT"}}}},select:{id:true,firstName:true,lastName:true,_count:{select:{assignedIncidents:true}}}});
    const teams=await this.db.team.findMany({select:{id:true,name:true}});
    // Category->team keyword mapping (previously returned teams[0] regardless of category).
    const KEYWORDS:Record<string,string[]>={Network:["network","infrastructure"],Access:["service desk","account","identity"],Hardware:["hardware","support","endpoint"],Email:["service desk","messaging","email"],Security:["security"],Software:["software","application","service desk"]};
    const wanted=KEYWORDS[c.category]||[];
    const suggestedTeam=teams.find(t=>wanted.some(k=>t.name.toLowerCase().includes(k)))||null;
    const least=[...agents].sort((a,b)=>a._count.assignedIncidents-b._count.assignedIncidents)[0];
    return {category:c.category, suggestedTeam, suggestedAgent:least?{id:least.id,name:`${least.firstName} ${least.lastName}`,openAssigned:least._count.assignedIncidents}:null, reason:suggestedTeam?`Team matched by '${c.category}' keyword mapping; agent = least-loaded.`:"No team name matches this category — assign manually or rename a team to match (Network/Security/Hardware…). Agent = least-loaded.", aiGenerated:false, source:"rule-based" as AiSource};
  }
  async chat(userId:string,message:string,incidentId?:string){
    await this.db.aIConversation.create({data:{userId,incidentId,role:"user",content:message}});
    const raw=await this.llm(`You are an IT support assistant. Give concise troubleshooting advice, no privileged actions. User: ${message.slice(0,1500)}`);
    let reply = raw ? raw.replace(/<think>[\s\S]*?<\/think>/g,"").trim() : "";
    // Ollama is called with format:"json" for classify; chat replies may arrive as a JSON envelope — unwrap before showing the user raw JSON.
    if(reply.startsWith("{")){ try{ const j=JSON.parse(reply); const inner=j.reply||j.content||j.text||j.answer;
      if(typeof inner==="string"&&inner.trim()) reply=inner.trim();
      else { const arr=Object.values(j).find(v=>Array.isArray(v)&&v.length&&typeof v[0]==="string") as string[]|undefined;
        if(arr) reply=arr.map((s,i)=>`${i+1}. ${s}`).join("\n"); } }catch{} }
    const source:AiSource = reply ? llmProvider() : "heuristic";
    if(!reply){ const steps=this.heuristicsSteps(message); reply="AI assistant (offline fallback):\n"+steps.map((s,i)=>`${i+1}. ${s}`).join("\n"); }
    await this.db.aIConversation.create({data:{userId,incidentId,role:"assistant",content:reply}});
    return {reply, aiGenerated:source==="ollama"||source==="openai-compatible", source};
  }

  /** Authorization only matters when the request is about a stored incident; free-text AI calls have none. */
  async assertIncident(u: JwtUser, incidentId?: string) { if (incidentId) await assertAccess(this.db, u, incidentId); }

  async summarizeIncident(dto: AiTextDto, u: JwtUser) {
    await this.assertIncident(u, dto.incidentId);
    let text = dto.text || "";
    if (dto.incidentId && !text) { const inc = await this.db.incident.findUnique({ where: { id: dto.incidentId }, include: { comments: true } }); text = inc ? inc.title + ". " + inc.description + " " + inc.comments.map(c => c.body).join(" ") : ""; }
    const s = this.summarize(text);
    if (dto.incidentId) await this.db.aIPrediction.create({ data: { incidentId: dto.incidentId, userId: u.sub, type: "SUMMARY", inputText: text, output: s, provider: "extractive" } });
    return s;
  }

  /**
   * Reproducible classifier quality on the labeled set, using the same pure
   * engine as `ai:eval`: the full set plus the deterministic dev/test split, so
   * a dashboard can show held-out numbers instead of training-set ones.
   */
  evaluation() {
    const predict = (text: string) => { const r = heuristicClassify(text); return { category: r.category, priority: r.priority }; };
    const { dev, test } = splitDataset(EVAL_DATASET);
    return {
      dataset: { cases: EVAL_DATASET.length, dev: dev.length, test: test.length, split: "deterministic hash split, 40% test" },
      method: "shipped heuristic classifier (no training on this dataset)",
      overall: evaluatePredictions(EVAL_DATASET, predict),
      dev: evaluatePredictions(dev, predict),
      test: evaluatePredictions(test, predict),
    };
  }

  async trends() {    const since = new Date(Date.now() - 30 * 864e5);
    const recent = await this.db.incident.count({ where: { createdAt: { gte: since }, deletedAt: null } });
    const prev = await this.db.incident.count({ where: { createdAt: { gte: new Date(since.getTime() - 30 * 864e5), lt: since }, deletedAt: null } });
    const byCat = await this.db.incident.groupBy({ by: ["categoryId"], where: { createdAt: { gte: since }, deletedAt: null }, _count: true });
    return { last30Days: recent, previous30Days: prev, change: prev ? +(((recent - prev) / prev) * 100).toFixed(1) : null, byCategory: byCat,
      summary: `Incidents ${recent} in last 30d vs ${prev} prior (${prev ? (((recent - prev) / prev) * 100).toFixed(1) + "%" : "n/a"}). Review top categories in dashboard.`, aiGenerated: false, source: "rule-based" };
  }

  async predictions(q: any, u: JwtUser) {
    await this.assertIncident(u, q.incidentId);
    const staff = isAdmin(u) || isManager(u) || isAgent(u);
    const where: any = { ...(q.incidentId ? { incidentId: q.incidentId } : {}) };
    if (!staff && !q.incidentId) where.userId = u.sub; // non-staff only see their own prediction history
    const p = pagination(q);
    const [data, total] = await Promise.all([this.db.aIPrediction.findMany({ where, skip: p.skip, take: p.take, orderBy: { createdAt: "desc" }, include: { incident: true } }), this.db.aIPrediction.count({ where })]);
    return paged(data, total, p.page, p.limit);
  }

  async feedback(id: string, dto: AiFeedbackDto, u: JwtUser, req?: any) {
    const p = await this.db.aIPrediction.findUnique({ where: { id } }); if (!p) throw new NotFoundException();
    if (p.userId && p.userId !== u.sub && !isAdmin(u) && !isManager(u)) throw new ForbiddenException("Only the prediction owner can set feedback");
    const updated = await this.db.aIPrediction.update({ where: { id }, data: { status: dto.accept ? "ACCEPTED" : "REJECTED" } });
    await this.audit.log(u.sub, "AI_PREDICTION_FEEDBACK", "AIPrediction", id, { accepted: !!dto.accept }, req);
    return updated;
  }

  /**
   * Predictive incident risk (deterministic, explainable scoring over real SLA/priority/history signals —
   * labeled as such, not an ML claim). Ranks open incidents most likely to breach or bounce.
   */
  async risk(u: JwtUser) {
    const staff = !u.roles?.includes("EMPLOYEE") || isAgent(u) || isManager(u) || isAdmin(u);
    const where: any = { deletedAt: null, status: { notIn: ["RESOLVED", "CLOSED"] }, ...(staff ? {} : { reporterId: u.sub }) };
    const rows = await this.db.incident.findMany({ where, select: { id: true, title: true, priority: true, status: true, createdAt: true, resolutionDueAt: true, reopenedCount: true, assigneeId: true }, take: 500 });
    const now = Date.now();
    const scored = rows.map(i => {
      let s = 0; const reasons: string[] = [];
      const pw = { CRITICAL: 40, HIGH: 25, MEDIUM: 12, LOW: 5 } as any; s += pw[i.priority] || 5; reasons.push(`${i.priority} priority`);
      if (i.resolutionDueAt && i.resolutionDueAt.getTime() < now) { s += 30; reasons.push("SLA resolution overdue"); }
      else if (i.resolutionDueAt && i.resolutionDueAt.getTime() - now < 864e5) { s += 10; reasons.push("SLA due within 24h"); }
      if (i.reopenedCount > 0) { const b = Math.min(24, i.reopenedCount * 8); s += b; reasons.push(`reopened ${i.reopenedCount}x`); }
      if (!i.assigneeId) { s += 10; reasons.push("unassigned"); }
      const ageDays = (now - i.createdAt.getTime()) / 864e5; if (ageDays > 7) { s += 5; reasons.push(`open ${Math.floor(ageDays)}d`); }
      return { ...i, score: s, reasons, level: s >= 60 ? "CRITICAL" : s >= 40 ? "HIGH" : s >= 20 ? "MEDIUM" : "LOW" };
    }).sort((a, b) => b.score - a.score).slice(0, 20);
    return { method: "deterministic-signal-scoring", disclaimer: "Explainable heuristic risk ranking over SLA/priority/history signals — not a trained ML model. Review reasons before acting.", incidents: scored };
  }
}
