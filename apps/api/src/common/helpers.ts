import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma.service";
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
  constructor(private db:PrismaService){}
  async create(userId:string,type:string,title:string,body?:string,link?:string,data?:any){
    const pref=await this.db.notificationPreference.findUnique({where:{userId}}).catch(()=>null);
    if(pref && pref.inApp===false) return null;
    return this.db.notification.create({data:{userId,type,title,body,link,data}});
  }
}
export function addBusinessMinutes(start:Date,minutes:number,businessHoursOnly:boolean):Date{
  if(!businessHoursOnly) return new Date(start.getTime()+minutes*60000);
  // Business hours 09:00-18:00 Mon-Fri in server local time (documented: set TZ env, default deployment Asia/Kolkata via TZ).
  let d=new Date(start); let remaining=minutes;
  const clampToWindow=(x:Date)=>{ x.setHours(9,0,0,0); return x; };
  while(remaining>0){
    const day=d.getDay();
    if(day===0||day===6){ d=new Date(d.getTime()+86400000); clampToWindow(d); continue; }
    if(d.getHours()<9){ clampToWindow(d); }
    if(d.getHours()>=18){ d=new Date(d.getTime()+86400000); clampToWindow(d); continue; }
    const end=new Date(d); end.setHours(18,0,0,0);
    const avail=Math.floor((end.getTime()-d.getTime())/60000);
    if(remaining<=avail){ d=new Date(d.getTime()+remaining*60000); remaining=0; }
    else { remaining-=avail; d=new Date(d.getTime()+86400000); clampToWindow(d); }
  }
  return d;
}
export function slaDeadlines(policy:{responseMinutes:number;resolutionMinutes:number;businessHoursOnly:boolean}|null,created:Date){
  if(!policy) return {};
  return { responseDueAt:addBusinessMinutes(created,policy.responseMinutes,policy.businessHoursOnly),
           resolutionDueAt:addBusinessMinutes(created,policy.resolutionMinutes,policy.businessHoursOnly) };
}
