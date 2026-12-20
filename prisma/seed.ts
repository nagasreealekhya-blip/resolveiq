import { PrismaClient } from "@prisma/client";
import * as bcrypt from "bcryptjs";
const db = new PrismaClient();
const PERMS: Record<string,string[]> = {
  SUPER_ADMIN: ["*"],
  MANAGER: ["incidents:read","incidents:update","incidents:assign","teams:read","analytics:read","scorecards:read","kb:read","kb:create","kb:edit","ai:use","problems:read","problems:manage","changes:read","changes:manage","changes:approve","requests:read","requests:approve","sla:read","notifications:read","users:read","assets:read","assets:manage","risks:read","risks:manage","infrastructure:read","catalog:read","catalog:manage","workflows:read"],
  AGENT: ["incidents:read","incidents:update","incidents:comment","kb:read","kb:create","kb:edit","ai:use","problems:read","changes:read","requests:read","notifications:read","assets:read","risks:read","catalog:read"],
  EMPLOYEE: ["incidents:create","incidents:read","kb:read","ai:use","requests:create","requests:read","notifications:read","incidents:comment","catalog:read"],
};
const ALL = [...new Set(Object.values(PERMS).flat())];
async function ensureUser(email:string, pw:string, first:string, last:string, role:string){
  const u = await db.user.upsert({where:{email},update:{},create:{email,passwordHash:await bcrypt.hash(pw,10),firstName:first,lastName:last}});
  const r = await db.role.findUniqueOrThrow({where:{name:role}});
  await db.userRole.upsert({where:{userId_roleId:{userId:u.id,roleId:r.id}},update:{},create:{userId:u.id,roleId:r.id}});
  return u;
}
// Production guard: never seed well-known demo passwords when NODE_ENV=production.
// Set SEED_ADMIN_PASSWORD (and rotate the other demo accounts immediately after first login),
// or seed in development only. Demo defaults below are development-only by design.
const DEMO_PASSWORDS = ["Admin@12345","Manager@123","Agent@12345","Employee@123"];
function assertSafeSeedEnv(){
  const REQUIRED = ["SEED_ADMIN_PASSWORD","SEED_MANAGER_PASSWORD","SEED_AGENT_PASSWORD","SEED_EMPLOYEE_PASSWORD"] as const;
  const configured = REQUIRED.map(k=>process.env[k]).filter(Boolean) as string[];
  if(process.env.NODE_ENV==="production"){
    // ALL seeded accounts must get explicit production passwords — never fall back to published demo defaults for any account.
    const missing = REQUIRED.filter(k=>!process.env[k]);
    if(missing.length) throw new Error(`${missing.join(", ")} required in production (refusing demo defaults for any seeded account)`);
    if(configured.some(p=>DEMO_PASSWORDS.includes(p))) throw new Error("Demo seed password detected in production env — set strong unique passwords");
    if(configured.some(p=>p.length<12)) throw new Error("Production seed passwords must be at least 12 characters");
    if(new Set(configured).size!==configured.length) throw new Error("Production seed passwords must be distinct per account");
    console.warn("Production seed: rotate ALL seeded demo-account passwords immediately after first login.");
  }
}
async function main(){
  assertSafeSeedEnv();
  for(const p of ALL.filter(p=>p!=="*")) await db.permission.upsert({where:{code:p},update:{},create:{code:p,resource:p.split(":")[0]}});
  for(const [name,perms] of Object.entries(PERMS)){
    const role = await db.role.upsert({where:{name},update:{},create:{name}});
    const codes = perms.includes("*")? ALL.filter(p=>p!=="*") : perms;
    for(const code of codes){ const perm=await db.permission.findUniqueOrThrow({where:{code}});
      await db.rolePermission.upsert({where:{roleId_permissionId:{roleId:role.id,permissionId:perm.id}},update:{},create:{roleId:role.id,permissionId:perm.id}}); }
  }
  const adminPw = process.env.SEED_ADMIN_PASSWORD || "Admin@12345";
  const admin = await ensureUser(process.env.SEED_ADMIN_EMAIL||"admin@resolveiq.local", adminPw, "System","Admin","SUPER_ADMIN");
  const manager = await ensureUser("manager@resolveiq.local",process.env.SEED_MANAGER_PASSWORD||"Manager@123","Maya","Manager","MANAGER");
  const agent = await ensureUser("agent@resolveiq.local",process.env.SEED_AGENT_PASSWORD||"Agent@12345","Alex","Agent","AGENT");
  const agent2 = await ensureUser("agent2@resolveiq.local",process.env.SEED_AGENT_PASSWORD||"Agent@12345","Priya","Support","AGENT");
  const emp = await ensureUser("employee@resolveiq.local",process.env.SEED_EMPLOYEE_PASSWORD||"Employee@123","Emma","Employee","EMPLOYEE");
  const team = await db.team.upsert({where:{name:"Service Desk"},update:{},create:{name:"Service Desk",description:"Frontline IT support",managerId:manager.id}});
  for(const [u,r] of [[agent,"AGENT"],[agent2,"AGENT"],[manager,"MANAGER"]] as const)
    await db.teamMember.upsert({where:{teamId_userId:{teamId:team.id,userId:u.id}},update:{},create:{teamId:team.id,userId:u.id,roleInTeam:r}});
  const cats:Record<string,string>={};
  for(const n of ["Network","Software","Hardware","Access","Email","Security"]) cats[n]=(await db.incidentCategory.upsert({where:{name:n},update:{},create:{name:n}})).id;
  const prios:[string,number,number,number][]=[["CRITICAL",1,15,240],["HIGH",2,60,480],["MEDIUM",3,240,1440],["LOW",4,480,4320]];
  for(const [name,level,resp,res] of prios) await db.incidentPriority.upsert({where:{name},update:{},create:{name,level,responseMinutes:resp,resolutionMinutes:res}});
  for(const [name,prio,resp,res] of [["Critical SLA","CRITICAL",15,240],["High SLA","HIGH",60,480],["Standard SLA",null,240,1440]] as const)
    await db.sLAPolicy.upsert({where:{name},update:{},create:{name,priority:prio as any,responseMinutes:resp,resolutionMinutes:res}});
  const kbCats:Record<string,string>={};
  for(const n of ["Networking","Accounts","Software"]) kbCats[n]=(await db.knowledgeCategory.upsert({where:{name:n},update:{},create:{name:n}})).id;
  const articles=[
    ["Reset a forgotten Windows password","Go to Settings > Accounts > Password. If locked out contact Service Desk with a ticket; verify identity before reset.","Accounts",agent],
    ["VPN connection troubleshooting","1) Check internet. 2) Restart VPN client. 3) Verify MFA. 4) Clear cached credentials. 5) Escalate with logs if still failing.","Networking",agent],
    ["Outlook not syncing","Clear OST cache, verify mailbox quota, restart Outlook in safe mode, check auto-discover.","Software",agent2],
  ] as const;
  for(const [title,body,cat,author] of articles)
    if(!(await db.knowledgeArticle.findFirst({where:{title}})))
      await db.knowledgeArticle.create({data:{title,body,categoryId:kbCats[cat],authorId:author.id,status:"PUBLISHED",tags:["help"],publishedAt:new Date()}});
  const sample=[
    ["VPN drops every 5 minutes","VPN disconnects repeatedly when working from home.","Network","HIGH","IN_PROGRESS",agent],
    ["Cannot login to ERP","Password accepted then immediate logout on ERP portal.","Access","CRITICAL","OPEN",null],
    ["Outlook crashes on startup","Outlook closes instantly after splash screen.","Email","MEDIUM","ASSIGNED",agent2],
    ["Laptop overheating","Fan loud and laptop shuts down under load.","Hardware","LOW","RESOLVED",agent],
  ] as const;
  for(const [title,desc,cat,prio,status,assignee] of sample){
    if(await db.incident.findFirst({where:{title}})) continue;
    const policy = await db.sLAPolicy.findFirst({where:{priority:prio}});
    await db.incident.create({data:{title,description:desc,categoryId:cats[cat],priority:prio as any,status:status as any,reporterId:emp.id,assigneeId:assignee?.id,teamId:team.id,slaPolicyId:policy?.id,responseDueAt:new Date(Date.now()+3600e3),resolutionDueAt:new Date(Date.now()+86400e3),resolvedAt:status==="RESOLVED"?new Date():null}});
  }
  if(!(await db.problem.findFirst({where:{title:"Recurring VPN disconnects"}})))
    await db.problem.create({data:{title:"Recurring VPN disconnects",description:"Multiple users report VPN drops",rootCause:"MTU mismatch on gateway",workaround:"Lower MTU to 1400",permanentSolution:"Gateway MTU fix scheduled",ownerId:agent.id}});
  if(!(await db.changeRequest.findFirst({where:{title:"Upgrade VPN gateway firmware"}})))
    await db.changeRequest.create({data:{title:"Upgrade VPN gateway firmware",description:"Apply vendor firmware fixing MTU bug",justification:"Resolve recurring disconnects",implementationPlan:"Maintenance window 22:00-23:00",rollbackPlan:"Restore previous firmware image",risk:"MEDIUM",requesterId:manager.id,plannedStart:new Date(Date.now()+86400e3),plannedEnd:new Date(Date.now()+86400e3+3600e3)}});
  if(!(await db.serviceRequest.findFirst({where:{title:"New employee IT access - onboarding"}})))
    await db.serviceRequest.create({data:{title:"New employee IT access - onboarding",description:"Laptop, accounts, VPN for new hire",category:"New employee IT access",requesterId:emp.id,approverId:manager.id}});
  const catalog:[string,string,string,string,boolean,number,string|null][]=[
    ["Laptop request","Standard corporate laptop with imaging","Hardware","MEDIUM",true,14,"Any employee with manager approval"],
    ["Software installation","Install approved software on a managed device","Software","LOW",false,2,null],
    ["VPN access","Remote-access VPN account","Access","MEDIUM",true,1,"Employees with an approved remote-work setup"],
    ["New employee IT onboarding","Laptop, accounts and access for a new hire","Access","HIGH",true,5,null],
    ["Email account","Create or restore an email account","Email","MEDIUM",false,1,null],
    ["Password reset","Account recovery for a locked-out user","Access","HIGH",false,1,null],
  ];
  for(const [name,description,category,prio,approval,days,eligibility] of catalog)
    await db.serviceCatalogItem.upsert({where:{name},update:{},create:{name,description,category,defaultPriority:prio as any,requiresApproval:approval,fulfillmentTeamId:team.id,estimatedDays:days,eligibility}});
  const holidays:[string,string][]=[["2026-12-25","Christmas"],["2027-01-01","New Year's Day"],["2027-01-26","Republic Day (IN)"],["2027-08-15","Independence Day (IN)"],["2027-10-02","Gandhi Jayanti (IN)"]];
  for(const [d,name] of holidays) await db.holiday.upsert({where:{date_region:{date:new Date(d),region:"IN"}},update:{},create:{date:new Date(d),name,region:"IN"}});
  console.log("Seed complete. Admin:", admin.email);
}
main().finally(()=>db.$disconnect());
