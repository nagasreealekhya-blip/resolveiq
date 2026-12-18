import { Injectable } from "@nestjs/common";
import { z } from "zod";
import { PrismaService } from "../prisma.service";
/** Supported classification categories (single source for schema validation and the rule set). */
export const CLASSIFICATION_CATEGORIES = ["Network","Software","Hardware","Access","Email","Security"] as const;
/** Where a response came from, so the UI never presents deterministic output as model output. */
export type AiSource = "ollama" | "heuristic" | "rule-based" | "extractive";
export const ClassificationSchema = z.object({
  category:z.enum(CLASSIFICATION_CATEGORIES), priority:z.enum(["CRITICAL","HIGH","MEDIUM","LOW"]),
  urgency:z.enum(["CRITICAL","HIGH","MEDIUM","LOW"]), impact:z.enum(["CRITICAL","HIGH","MEDIUM","LOW"]),
  confidence:z.number().min(0).max(1), explanation:z.string(),
});
// Ordered by specificity: Security first so "phishing email" is security, then the
// service-desk categories. Matching is substring-based on the lower-cased text.
const RULES: {k:string[];category:string}[] = [
  {k:["ransom","malware","virus","phishing","breach","security","suspicious","unauthorized","malicious","brute force","port scan","credential"],category:"Security"},
  {k:["password","login","locked","access","permission","otp","mfa","sso","account","role","sign in"],category:"Access"},
  {k:["vpn","network","dns","internet","wifi","latency","disconnect","packet loss","proxy","firewall","switch","router","ethernet","vlan"],category:"Network"},
  {k:["laptop","screen","battery","keyboard","printer","hardware","overheat","monitor","dock","fan","disk","drive","mouse","webcam","usb"],category:"Hardware"},
  {k:["outlook","email","mailbox","inbox","smtp","distribution list","calendar invite","spam"],category:"Email"},
  {k:["crash","freeze","error","install","update","software","app","driver","license","excel","chrome","teams"],category:"Software"},
];
// Base severity per category, then keyword adjustments (documented, not learned).
const BASE_SEVERITY: Record<string,number> = { Security:3, Access:3, Network:3, Hardware:2, Email:2, Software:2 };
const CRITICAL = /server down|outage|all users|cannot work|breach|ransom|malware detected|widespread|data loss|disk failure/;
const HIGH = /locked|mfa|otp|sso|invalid credential|unauthorized|malicious|suspicious|brute force|port scan|credential|disk|overheat|blue screen|crash|corrupt|failure|failed|rejected|cannot|denied|down/;
const LOW = /slow|occasionally|intermittent|quota|invite|extension|fan|mouse|webcam|search|cosmetic|minor|warning|pending|request/;

export function heuristicClassify(text:string){
  const t=text.toLowerCase(); let best:any={category:"Software",score:0};
  for(const r of RULES){ const s=r.k.filter(k=>t.includes(k)).length; if(s>best.score) best={category:r.category,score:s}; }
  let sev = BASE_SEVERITY[best.category] ?? 2;
  if(CRITICAL.test(t)) sev = 4;
  else { if(HIGH.test(t)) sev = Math.min(3, sev + 1); if(LOW.test(t)) sev = Math.max(1, sev - 1); }
  const priority = sev >= 4 ? "CRITICAL" : sev === 3 ? "HIGH" : sev === 2 ? "MEDIUM" : "LOW";
  return ClassificationSchema.parse({category:best.category,priority,urgency:priority,impact:priority,
    confidence:best.score?Math.min(0.9,0.5+best.score*0.15):0.4,
    explanation:`Keyword heuristic matched category ${best.category} with severity ${sev} (offline fallback).${CRITICAL.test(t)?" Critical keywords detected.":""}`});
}
@Injectable() export class AiService {
  constructor(private db:PrismaService){}
  private async ollama(prompt:string):Promise<string|null>{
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
  async classify(text:string,userId:string,incidentId?:string){
    let result:any=null, provider="heuristic-fallback";
    const raw=await this.ollama(`Classify this IT incident. JSON keys: category (Network|Software|Hardware|Access|Email|Security), priority, urgency, impact (CRITICAL|HIGH|MEDIUM|LOW), confidence 0-1, explanation. Incident: "${text.slice(0,2000)}"`);
    if(raw){ try{ const j=JSON.parse(raw); // Providers often emit enum case variants ("High"); normalize before schema validation.
      for(const k of ["priority","urgency","impact"]) if(typeof j[k]==="string") j[k]=j[k].toUpperCase();
      result=ClassificationSchema.parse(j); provider="ollama:"+(process.env.OLLAMA_MODEL||"qwen3.5:9b"); }catch{} }
    if(!result) result=heuristicClassify(text);
    const source:AiSource=provider.startsWith("ollama:")?"ollama":"heuristic";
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
    const words=text.toLowerCase().split(/\W+/).filter(w=>w.length>3).sort((a,b)=>b.length-a.length).slice(0,2);
    const kb=words.length?await this.db.knowledgeArticle.findMany({where:{status:"PUBLISHED",OR:words.flatMap(w=>[{title:{contains:w,mode:"insensitive"} as any},{body:{contains:w,mode:"insensitive"} as any}])},take:3}).catch(()=>[]):[];
    const recs=steps.map((s,i)=>({type:"STEP",title:`Step ${i+1}`,body:s,rank:i+1}));
    const saved:any[]=[];
    for(const r of recs){ if(incidentId) saved.push(await this.db.aIRecommendation.create({data:{incidentId,...r}})); }
    return {steps, rootCauseSuggestions:["Recent change or outage affecting the service","Configuration/MTU/auth policy drift","Local client cache or corrupted profile"],
      escalationRecommended:/critical|outage|breach|server down/i.test(text), knowledgeArticles:kb, saved, aiGenerated:false, source:"rule-based" as AiSource,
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
    return scored;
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
    const raw=await this.ollama(`You are an IT support assistant. Give concise troubleshooting advice, no privileged actions. User: ${message.slice(0,1500)}`);
    let reply = raw ? raw.replace(/<think>[\s\S]*?<\/think>/g,"").trim() : "";
    // Ollama is called with format:"json" for classify; chat replies may arrive as a JSON envelope — unwrap before showing the user raw JSON.
    if(reply.startsWith("{")){ try{ const j=JSON.parse(reply); const inner=j.reply||j.content||j.text||j.answer;
      if(typeof inner==="string"&&inner.trim()) reply=inner.trim();
      else { const arr=Object.values(j).find(v=>Array.isArray(v)&&v.length&&typeof v[0]==="string") as string[]|undefined;
        if(arr) reply=arr.map((s,i)=>`${i+1}. ${s}`).join("\n"); } }catch{} }
    const source:AiSource = reply ? "ollama" : "heuristic";
    if(!reply){ const steps=this.heuristicsSteps(message); reply="AI assistant (offline fallback):\n"+steps.map((s,i)=>`${i+1}. ${s}`).join("\n"); }
    await this.db.aIConversation.create({data:{userId,incidentId,role:"assistant",content:reply}});
    return {reply, aiGenerated:source==="ollama", source};
  }
}
