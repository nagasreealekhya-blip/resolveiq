import { Injectable, Logger } from "@nestjs/common";
import * as nodemailer from "nodemailer";

export function escapeHtml(s:string){ return s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!)); }
export const Templates = {
  passwordReset:(name:string,link:string)=>({subject:"ResolveIQ — reset your password",
    text:`Hi ${name},\nReset your ResolveIQ password (valid 1 hour): ${link}\nIf you did not request this, ignore this email.`,
    html:`<p>Hi ${escapeHtml(name)},</p><p><a href="${escapeHtml(link)}">Reset your password</a> (valid 1 hour).</p><p>If you did not request this, ignore this email.</p>`}),
  incidentAssigned:(title:string,link:string)=>({subject:`ResolveIQ — assigned: ${title}`,
    text:`An incident was assigned to you: ${title}\nOpen: ${link}`, html:`<p>An incident was assigned to you: <b>${escapeHtml(title)}</b></p><p><a href="${escapeHtml(link)}">Open incident</a></p>`}),
  incidentStatus:(title:string,status:string,link:string)=>({subject:`ResolveIQ — ${title} → ${status}`,
    text:`${title} is now ${status}\n${link}`, html:`<p>${escapeHtml(title)} is now <b>${escapeHtml(status)}</b></p><p><a href="${escapeHtml(link)}">Open</a></p>`}),
  generic:(title:string,body:string)=>({subject:`ResolveIQ — ${title}`,text:`${title}\n${body||""}`,html:`<p><b>${escapeHtml(title)}</b></p><p>${escapeHtml(body||"")}</p>`}),
};
export function smtpConfigured(){ return !!(process.env.SMTP_HOST && process.env.SMTP_FROM); }
export function buildTransport(){
  if(process.env.NODE_ENV==="test" || !smtpConfigured()) return nodemailer.createTransport({streamTransport:true,newline:"unix",buffer:true});
  return nodemailer.createTransport({host:process.env.SMTP_HOST,port:parseInt(process.env.SMTP_PORT||"587"),secure:process.env.SMTP_SECURE==="true",
    auth:process.env.SMTP_USER?{user:process.env.SMTP_USER,pass:process.env.SMTP_PASS}:undefined});
}
@Injectable() export class EmailService {
  private readonly logger=new Logger("Email");
  private transport:any=null;
  private getTransport(){ if(!this.transport) this.transport=buildTransport(); return this.transport; }
  async send(to:string,subject:string,text:string,html?:string):Promise<{sent:boolean;skipped?:boolean;error?:string}>{
    if(!smtpConfigured() && process.env.NODE_ENV!=="test"){
      this.logger.log(`Email skipped (SMTP not configured) to=${to} subject=${subject}`);
      return {sent:false,skipped:true};
    }
    const from=process.env.SMTP_FROM||"ResolveIQ <no-reply@resolveiq.local>";
    let lastErr:any=null;
    for(let attempt=1;attempt<=3;attempt++){
      try{ const info=await this.getTransport().sendMail({from,to,subject,text,html});
        this.logger.log(`Email sent to=${to} subject=${subject} attempt=${attempt} id=${info.messageId||""}`);
        return {sent:true};
      }catch(e:any){ lastErr=e; this.logger.warn(`Email attempt ${attempt} failed to=${to}: ${e.message}`); await new Promise(r=>setTimeout(r,300*attempt)); }
    }
    this.logger.error(`Email failed after retries to=${to}: ${lastErr?.message}`);
    return {sent:false,error:String(lastErr?.message||"unknown")};
  }
  async sendTemplate(to:string,tpl:{subject:string;text:string;html?:string}){ return this.send(to,tpl.subject,tpl.text,tpl.html); }
}
