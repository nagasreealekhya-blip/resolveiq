import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma.service";
import { JwtUser, isAdmin, isManager, isAgent } from "../common/auth";

export async function myTeamIds(db:PrismaService,u:JwtUser):Promise<string[]>{
  if(!u.roles?.includes("AGENT")||isManager(u)) return [];
  const rows=await db.teamMember.findMany({where:{userId:u.sub},select:{teamId:true}});
  return rows.map(r=>r.teamId);
}

/** Single incident access rule shared by detail/update/assign/comments/downloads and the AI helpers. */
export async function assertAccess(db:PrismaService,u:JwtUser,id:string){
  const inc=await db.incident.findFirst({where:{id,deletedAt:null}}); if(!inc) throw new NotFoundException("Incident not found");
  if(isAdmin(u)||isManager(u)) return inc;
  if(inc.reporterId===u.sub) return inc;
  if(u.roles.includes("AGENT")){
    if(inc.assigneeId===u.sub) return inc;
    if(!inc.assigneeId&&!inc.teamId) return inc; // untriaged pool visible to all agents
    if(inc.teamId&&(await myTeamIds(db,u)).includes(inc.teamId)) return inc; // only own teams (team isolation)
  }
  throw new ForbiddenException("No access to this incident");
}

export async function history(db:PrismaService,incidentId:string,actorId:string,action:string,field?:string,oldV?:string,newV?:string){
  return db.incidentHistory.create({data:{incidentId,actorId,action,field,oldValue:oldV,newValue:newV}});
}

/** Internal notes are staff-only: reporters/employees never receive them in API payloads (frontend also filters). */
export function scrubInternalComments<T extends {comments?:any[]}>(inc:T,u:JwtUser):T{
  if(inc?.comments&&!isAgent(u)) inc.comments=inc.comments.filter((c:any)=>!c.isInternal);
  return inc;
}
