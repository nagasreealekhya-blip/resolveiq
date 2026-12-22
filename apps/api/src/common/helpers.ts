import { Injectable, ConflictException, Logger, Optional } from "@nestjs/common";
import type { Paged } from "@resolveiq/shared";
import { PrismaService } from "../prisma.service";
import { EmailService, Templates } from "./email.service";
import { NotificationStream } from "./notification-stream";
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
export function paged<T>(data:T[],total:number,page:number,limit:number):Paged<T>{ return {data,meta:{total,page,limit,totalPages:Math.ceil(total/limit)}}; }
/** Optimistic-concurrency guard for read-then-write updates: pair with `version:{increment:1}` in the update data. Rows predating the column (unit mocks) omit the guard instead of failing. */
export function versionWhere(row:{version?:number}|null|undefined){ return row?.version!==undefined?{version:row.version}:{}; }
/** A guarded update whose version no longer matches loses the race exactly like a missing row (Prisma P2025) — surface that as 409, never 500. */
export function conflictOrThrow(e:unknown):never{ if((e as any)?.code==="P2025") throw new ConflictException("This record was modified concurrently. Reload it and retry."); throw e; }
// Re-exported for existing imports; the definition lives in ./constants.
export { TRANSITIONS } from "./constants";
@Injectable() export class AuditService {
  private readonly logger = new Logger("Audit");
  constructor(private db:PrismaService){}
  /**
   * Audit writes must never fail the business action, but they must never fail silently either:
   * a swallowed error means an unaudited privileged operation. Log full recovery context instead.
   */
  async log(actorId:string|null,action:string,resource:string,resourceId?:string,metadata?:any,req?:any){
    try{ await this.db.auditLog.create({data:{actorId:actorId||undefined,action,resource,resourceId,metadata,ipAddress:req?.ip,userAgent:req?.headers?.["user-agent"]}}); }
    catch(e:any){
      this.logger.error(`audit write failed: action=${action} resource=${resource}${resourceId?` id=${resourceId}`:""} actor=${actorId||"system"} metadata=${JSON.stringify(metadata||null)} error=${e?.message||e}`);
    }
  }
}
@Injectable() export class NotificationService {
  constructor(private db:PrismaService, private email:EmailService, @Optional() private stream?:NotificationStream){}
  /** `client` lets a caller enlist the notification in its own transaction (defaults to the shared client). */
  async create(userId:string,type:string,title:string,body?:string,link?:string,data?:any,client:any=this.db){
    const pref=await client.notificationPreference.findUnique({where:{userId}}).catch(()=>null);
    const created = (pref && pref.inApp===false) ? null : await client.notification.create({data:{userId,type,title,body,link,data}});
    // Push only after a standalone write. Inside a caller's transaction the row may still
    // roll back, so streaming there would announce a notification that never existed.
    if(created && client===this.db) this.stream?.publish(userId,{type:"notification",data:{id:created.id,type,title,body,link,createdAt:created.createdAt}});
    if(pref?.email){
      const u=await client.user.findUnique({where:{id:userId},select:{email:true}}).catch(()=>null);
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
