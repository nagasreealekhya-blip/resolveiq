import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req, BadRequestException, NotFoundException, ForbiddenException } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma.service";
import { Permissions, CurrentUser, JwtUser, isManager, isAdmin } from "../common/auth";
import { pagination, paged, AuditService } from "../common/helpers";
import { CreateArticleDto, CreateKbCategoryDto, KbFeedbackDto, UpdateArticleDto } from "../common/dtos";

@ApiTags("knowledge-base") @Controller("knowledge-base") export class KbController {
  constructor(private db:PrismaService, private audit:AuditService){}
  @Get() @Permissions("kb:read")
  async list(@Query() q:any,@CurrentUser() u:JwtUser){
    const {skip,take,page,limit}=pagination(q); const where:any={};
    // Drafts are staff-only: includeDrafts from a plain employee must NOT leak drafts.
    const canSeeDrafts=isManager(u)||isAdmin(u)||u.permissions?.includes("kb:create")||u.permissions?.includes("kb:edit");
    where.status=(canSeeDrafts&&q.includeDrafts==="true")?{in:["PUBLISHED","DRAFT"]}:"PUBLISHED";
    if(q.categoryId) where.categoryId=q.categoryId;
    if(q.search) where.OR=[{title:{contains:q.search,mode:"insensitive"}},{body:{contains:q.search,mode:"insensitive"}},{summary:{contains:q.search,mode:"insensitive"}}];
    const [data,total]=await Promise.all([this.db.knowledgeArticle.findMany({where,skip,take,orderBy:{views:"desc"},include:{category:true,author:{select:{id:true,firstName:true,lastName:true}}}}),this.db.knowledgeArticle.count({where})]);
    return paged(data,total,page,limit);
  }
  @Get("search/fulltext") @Permissions("kb:read")
  async fulltext(@Query() q:any){
    if(!q.q) return [];
    try{
      return await this.db.$queryRaw`SELECT id,title,summary,views,"helpfulCount" FROM "KnowledgeArticle" WHERE status='PUBLISHED' AND to_tsvector('english', title||' '||body) @@ plainto_tsquery('english', ${q.q}) ORDER BY views DESC LIMIT 20`;
    }catch{ return this.list({search:q.q,limit:20},{} as any); }
  }
  @Get("categories") @Permissions("kb:read") async cats(){ return this.db.knowledgeCategory.findMany({include:{_count:{select:{articles:true}}}}); }
  @Post("categories") @Permissions("kb:create") async createCat(@Body() dto:CreateKbCategoryDto){ if(!dto.name?.trim()) throw new BadRequestException("name required"); return this.db.knowledgeCategory.create({data:{name:dto.name,description:dto.description}}); }
  @Get(":id") @Permissions("kb:read")
  async get(@Param("id") id:string,@CurrentUser() u:JwtUser){
    const a=await this.db.knowledgeArticle.findUnique({where:{id},include:{category:true,author:{select:{id:true,firstName:true,lastName:true}}}});
    if(!a) throw new NotFoundException();
    // Non-published articles: author, managers/admins, or kb:edit staff only (drafts must not leak to readers).
    if(a.status!=="PUBLISHED"&&a.authorId!==u.sub&&!isManager(u)&&!isAdmin(u)&&!u.permissions?.includes("kb:edit")) throw new ForbiddenException("Article not published");
    if(a.status==="PUBLISHED") await this.db.knowledgeArticle.update({where:{id},data:{views:{increment:1}}});
    const related=await this.db.knowledgeArticle.findMany({where:{status:"PUBLISHED",categoryId:a.categoryId,id:{not:id}},take:3});
    return {...a,related};
  }
  @Post() @Permissions("kb:create")
  async create(@Body() dto:CreateArticleDto,@CurrentUser() u:JwtUser,@Req() req:any){
    const a=await this.db.knowledgeArticle.create({data:{title:dto.title,body:dto.body,summary:dto.summary,categoryId:dto.categoryId||null,authorId:u.sub,status:(dto.status||"DRAFT") as any,tags:dto.tags||[],publishedAt:dto.status==="PUBLISHED"?new Date():null}});
    await this.audit.log(u.sub,"KB_CREATED","KnowledgeArticle",a.id,{title:a.title},req); return a;
  }
  @Patch(":id") @Permissions("kb:edit","kb:create")
  async update(@Param("id") id:string,@Body() dto:UpdateArticleDto,@CurrentUser() u:JwtUser){
    const data:any={}; for(const k of ["title","body","summary","categoryId","status","tags"]) if((dto as any)[k]!==undefined) data[k]=(dto as any)[k];
    if(dto.status==="PUBLISHED") data.publishedAt=new Date();
    return this.db.knowledgeArticle.update({where:{id},data});
  }
  @Post(":id/feedback") @Permissions("kb:read")
  async feedback(@Param("id") id:string,@Body() dto:KbFeedbackDto,@CurrentUser() u:JwtUser){
    const art=await this.db.knowledgeArticle.findUnique({where:{id}}); if(!art) throw new NotFoundException();
    if(art.status!=="PUBLISHED") throw new BadRequestException("Feedback only on published articles");
    const helpful=!!dto.helpful;
    const existing=await this.db.knowledgeFeedback.findUnique({where:{articleId_userId:{articleId:id,userId:u.sub}}});
    if(existing && existing.helpful===helpful) return {success:true,duplicate:true};
    if(existing){ await this.db.knowledgeFeedback.update({where:{id:existing.id},data:{helpful}});
      await this.db.knowledgeArticle.update({where:{id},data:helpful?{helpfulCount:{increment:1},unhelpfulCount:{decrement:1}}:{unhelpfulCount:{increment:1},helpfulCount:{decrement:1}}});
    } else { await this.db.knowledgeFeedback.create({data:{articleId:id,userId:u.sub,helpful}});
      await this.db.knowledgeArticle.update({where:{id},data:helpful?{helpfulCount:{increment:1}}:{unhelpfulCount:{increment:1}}}); }
    return {success:true};
  }
  @Delete(":id") @Permissions("kb:create") async remove(@Param("id") id:string){ await this.db.knowledgeArticle.update({where:{id},data:{status:"ARCHIVED"}}); return {success:true}; }
}
