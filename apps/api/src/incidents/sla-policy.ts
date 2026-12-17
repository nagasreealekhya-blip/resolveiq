import { PrismaService } from "../prisma.service";

/** SLA policy resolution: category+priority → priority → default. Sequential awaits are required. */
export async function findPolicy(db:PrismaService,priority:string,categoryId?:string){
  // Sequential awaits: Prisma queries return Promises (always truthy) — `p1 || p2` would never reach the fallbacks.
  const byCategory = categoryId ? await db.sLAPolicy.findFirst({where:{isActive:true,priority:priority as any,categoryId}}) : null;
  if(byCategory) return byCategory;
  const byPriority = await db.sLAPolicy.findFirst({where:{isActive:true,priority:priority as any}});
  if(byPriority) return byPriority;
  return db.sLAPolicy.findFirst({where:{isActive:true,priority:null}});
}
