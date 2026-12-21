import { Global, Module, Injectable, Logger } from "@nestjs/common";
import { ModuleRef } from "@nestjs/core";
import { PrismaService } from "../prisma.service";
import { AuditService, NotificationService } from "./helpers";
import { NotificationStream } from "./notification-stream";
import { EmailService } from "./email.service";
import { IdempotencyService } from "./idempotency.service";
import { RetentionService } from "./retention.service";
import { metrics } from "./metrics";

@Injectable() export class SlaScheduler {
  private timer:any; private readonly logger=new Logger("SLA");
  /** Arbitrary but stable Postgres advisory-lock key: only one instance runs a tick at a time. */
  static readonly LOCK_KEY = 918273645;
  constructor(private db:PrismaService, private notify:NotificationService){}
  onModuleInit(){ this.timer=setInterval(()=>this.tick().catch(()=>{}),60000); this.tick().catch(()=>{}); }
  onModuleDestroy(){ clearInterval(this.timer); }
  async tick(){
    const now=new Date();
    let breaches=0;
    try{
      breaches=await this.db.$transaction(async (tx:any)=>{
        // Transaction-scoped advisory lock: released automatically on commit/rollback,
        // so it is safe with a connection pool and works for one or many instances.
        const lock=await tx.$queryRaw<any[]>`SELECT pg_try_advisory_xact_lock(${SlaScheduler.LOCK_KEY}) AS locked`;
        if(!lock?.[0]?.locked) return 0;
        // Only incidents without a resolution-breach event, oldest deadline first: the
        // batch limit can then never starve later incidents (each processed row drops out).
        const overdue=await tx.incident.findMany({
          where:{deletedAt:null,resolvedAt:null,closedAt:null,resolutionDueAt:{lt:now},slaEvents:{none:{type:"RESOLUTION_BREACH"}}},
          orderBy:[{resolutionDueAt:"asc"},{id:"asc"}],
          take:50,
        });
        let n=0;
        for(const inc of overdue){
          const exists=await tx.sLAEvent.findFirst({where:{incidentId:inc.id,type:"RESOLUTION_BREACH"}});
          if(exists) continue;
          await tx.sLAEvent.create({data:{incidentId:inc.id,policyId:inc.slaPolicyId,type:"RESOLUTION_BREACH",dueAt:inc.resolutionDueAt,breachedAt:now}});
          const targets=inc.assigneeId?[inc.assigneeId]:[];
          for(const t of targets) await this.notify.create(t,"SLA_BREACH",`SLA breached: ${inc.title}`,"Resolution deadline passed","/incidents/"+inc.id,undefined,tx);
          n++;
        }
        return n;
      });
    }catch(e:any){ this.logger.error(`SLA breach sweep failed: ${e?.message||e}`); return; }
    for(let i=0;i<breaches;i++) metrics.counter("sla_breaches_total","SLA breach events recorded",{type:"RESOLUTION"});
    if(breaches) this.logger.warn(`${breaches} SLA breach(es) recorded`);
  }
}
@Global() @Module({ providers:[PrismaService,AuditService,NotificationService,NotificationStream,EmailService,SlaScheduler,IdempotencyService,RetentionService], exports:[PrismaService,AuditService,NotificationService,NotificationStream,EmailService,IdempotencyService,RetentionService] })
export class CommonModule {}
