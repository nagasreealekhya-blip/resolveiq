import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma.service";
import { EmailService, Templates } from "./email.service";
export function dateKey(d:Date){ return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; }
/** Parse a JWT-style duration ("900", "15m", "1h", "7d") into milliseconds. Invalid input falls back. */
export function durationMs(value:string|undefined,fallbackMs:number):number{
  const m=(value||"").trim().match(/^(\d+)(ms|s|m|h|d)?$/);
  if(!m) return fallbackMs;
  const n=parseInt(m[1],10); const unit=m[2]||"s";
  const mult:Record<string,number>={ms:1,s:1000,m:60000,h:3600000,d:86400000};
  return n*mult[unit];
}
/** Codes requested but not present in the known set (deduplicated, order preserved). */
export function unknownCodes(requested:string[],known:string[]):string[]{
  const k=new Set(known); return [...new Set(requested)].filter(c=>!k.has(c));
}
export function pagination(q:any){ const page=Math.max(1,parseInt(q.page||"1")); const limit=Math.min(100,Math.max(1,parseInt(q.limit||"20"))); return {skip:(page-1)*limit,take:limit,page,limit}; }
export function paged(data:any[],total:number,page:number,limit:number){ return {data,meta:{total,page,limit,totalPages:Math.ceil(total/limit)}}; }
export const TRANSITIONS: Record<string,string[]> = {
  OPEN:["ASSIGNED","CLOSED"], ASSIGNED:["IN_PROGRESS","PENDING","CLOSED"],
  IN_PROGRESS:["PENDING","RESOLVED","ASSIGNED"], PENDING:["IN_PROGRESS","RESOLVED"],
  RESOLVED:["CLOSED","REOPENED"], REOPENED:["ASSIGNED","IN_PROGRESS"], CLOSED:["REOPENED"],
};
@Injectable() export class AuditService {
  constructor(private db:PrismaService){}
  async log(actorId:string|null,action:string,resource:string,resourceId?:string,metadata?:any,req?:any){
    try{ await this.db.auditLog.create({data:{actorId:actorId||undefined,action,resource,resourceId,metadata,ipAddress:req?.ip,userAgent:req?.headers?.["user-agent"]}}); }catch{}
  }
}
@Injectable() export class NotificationService {
  constructor(private db:PrismaService, private email:EmailService){}
  async create(userId:string,type:string,title:string,body?:string,link?:string,data?:any){
    const pref=await this.db.notificationPreference.findUnique({where:{userId}}).catch(()=>null);
    const created = (pref && pref.inApp===false) ? null : await this.db.notification.create({data:{userId,type,title,body,link,data}});
    if(pref?.email){
      const u=await this.db.user.findUnique({where:{id:userId},select:{email:true}}).catch(()=>null);
      if(u?.email){ const origin=process.env.WEB_ORIGIN||"http://localhost:3000";
        this.email.sendTemplate(u.email, Templates.generic(title, body||"")).catch(()=>{}); }
    }
    return created;
  }
}
export function addBusinessMinutes(start:Date,minutes:number,businessHoursOnly:boolean,holidays:Set<string>=new Set()):Date{
  if(!businessHoursOnly) return new Date(start.getTime()+minutes*60000);
  // Business hours 09:00-18:00 Mon-Fri in server local time (set TZ env, e.g. Asia/Kolkata), skipping holidays (YYYY-MM-DD local keys).
  let d=new Date(start); let remaining=minutes;
  const clampToWindow=(x:Date)=>{ x.setHours(9,0,0,0); return x; };
  while(remaining>0){
    const day=d.getDay();
    if(day===0||day===6||holidays.has(dateKey(d))){ d=new Date(d.getTime()+86400000); clampToWindow(d); continue; }
    if(d.getHours()<9){ clampToWindow(d); }
    if(d.getHours()>=18){ d=new Date(d.getTime()+86400000); clampToWindow(d); continue; }
    const end=new Date(d); end.setHours(18,0,0,0);
    const avail=Math.floor((end.getTime()-d.getTime())/60000);
    if(remaining<=avail){ d=new Date(d.getTime()+remaining*60000); remaining=0; }
    else { remaining-=avail; d=new Date(d.getTime()+86400000); clampToWindow(d); }
  }
  return d;
}
export function slaDeadlines(policy:{responseMinutes:number;resolutionMinutes:number;businessHoursOnly:boolean}|null,created:Date,holidays:Set<string>=new Set()){
  if(!policy) return {};
  return { responseDueAt:addBusinessMinutes(created,policy.responseMinutes,policy.businessHoursOnly,holidays),
           resolutionDueAt:addBusinessMinutes(created,policy.resolutionMinutes,policy.businessHoursOnly,holidays) };
}
// Fetch upcoming holiday keys for SLA calc (non-destructive read; empty set if table unavailable pre-migration)
export async function upcomingHolidayKeys(db:PrismaService,from:Date,days=120):Promise<Set<string>>{
  try{ const rows=await db.holiday.findMany({where:{date:{gte:new Date(from.getFullYear(),from.getMonth(),from.getDate()),lt:new Date(from.getTime()+days*864e5)}},select:{date:true}});
    return new Set(rows.map(r=>dateKey(new Date(r.date)))); }catch{ return new Set(); }
}
