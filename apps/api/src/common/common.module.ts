import { Global, Module, Injectable, Logger } from "@nestjs/common";
import { ModuleRef } from "@nestjs/core";
import { PrismaService } from "../prisma.service";
import { AuditService, NotificationService } from "./helpers";
import { EmailService } from "./email.service";
import { IdempotencyService } from "./idempotency.service";
import { RetentionService } from "./retention.service";
import { metrics } from "./metrics";

@Injectable() export class SlaScheduler {
  private timer:any; private readonly logger=new Logger("SLA");
  constructor(private db:PrismaService, private notify:NotificationService){}
  onModuleInit(){ this.timer=setInterval(()=>this.tick().catch(()=>{}),60000); this.tick().catch(()=>{}); }
  onModuleDestroy(){ clearInterval(this.timer); }
  async tick(){
    const now=new Date();
    const overdue=await this.db.incident.findMany({where:{deletedAt:null,resolvedAt:null,closedAt:null,resolutionDueAt:{lt:now}},take:50});
    for(const inc of overdue){
      const exists=await this.db.sLAEvent.findFirst({where:{incidentId:inc.id,type:"RESOLUTION_BREACH"}});
      if(!exists){
        await this.db.sLAEvent.create({data:{incidentId:inc.id,policyId:inc.slaPolicyId,type:"RESOLUTION_BREACH",dueAt:inc.resolutionDueAt,breachedAt:now}});
        metrics.counter("sla_breaches_total","SLA breach events recorded",{type:"RESOLUTION"});
        const targets=inc.assigneeId?[inc.assigneeId]:[];
        for(const t of targets) await this.notify.create(t,"SLA_BREACH",`SLA breached: ${inc.title}`,"Resolution deadline passed","/incidents/"+inc.id);
        this.logger.warn(`SLA breach ${inc.id}`);
      }
    }
  }
}
@Global() @Module({ providers:[PrismaService,AuditService,NotificationService,EmailService,SlaScheduler,IdempotencyService,RetentionService], exports:[PrismaService,AuditService,NotificationService,EmailService,IdempotencyService,RetentionService] })
export class CommonModule {}
