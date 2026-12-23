import { Injectable, BadRequestException, NotFoundException, ForbiddenException } from "@nestjs/common";
import { PrismaService } from "../prisma.service";
import { JwtUser, isManager, isAdmin } from "../common/auth";
import { pagination, paged, AuditService } from "../common/helpers";
import { CreateArticleDto, CreateKbCategoryDto, KbFeedbackDto, UpdateArticleDto } from "../common/dtos";

/**
 * Knowledge-base rules (extracted from KbController, 10/10 Phase 2):
 * draft visibility is staff-only (never leaked via includeDrafts), published
 * reads increment views, feedback is one-vote-per-user with counter moves,
 * full-text search falls back to contains-search when tsvector is unavailable.
 */
@Injectable()
export class KbService {
  constructor(private db: PrismaService, private audit: AuditService) {}

  async list(q: any, u: JwtUser) {
    const { skip, take, page, limit } = pagination(q); const where: any = {};
    // Drafts are staff-only: includeDrafts from a plain employee must NOT leak drafts.
    const canSeeDrafts = isManager(u) || isAdmin(u) || u.permissions?.includes("kb:create") || u.permissions?.includes("kb:edit");
    where.status = (canSeeDrafts && q.includeDrafts === "true") ? { in: ["PUBLISHED", "DRAFT"] } : "PUBLISHED";
    if (q.categoryId) where.categoryId = q.categoryId;
    if (q.search) where.OR = [{ title: { contains: q.search, mode: "insensitive" } }, { body: { contains: q.search, mode: "insensitive" } }, { summary: { contains: q.search, mode: "insensitive" } }];
    const [data, total] = await Promise.all([this.db.knowledgeArticle.findMany({ where, skip, take, orderBy: { views: "desc" }, include: { category: true, author: { select: { id: true, firstName: true, lastName: true } } } }), this.db.knowledgeArticle.count({ where })]);
    return paged(data, total, page, limit);
  }
  async fulltext(q: any) {
    if (!q.q) return paged([], 0, 1, 20);
    try {
      const data = await this.db.$queryRaw`SELECT id,title,summary,views,"helpfulCount" FROM "KnowledgeArticle" WHERE status='PUBLISHED' AND to_tsvector('english', title||' '||body) @@ plainto_tsquery('english', ${q.q}) ORDER BY views DESC LIMIT 20` as any[];
      return paged(data, data.length, 1, 20);
    } catch { return this.list({ search: q.q, limit: 20 }, {} as any); }
  }
  async cats(q: any = {}) { const p = pagination(q); const [data, total] = await Promise.all([this.db.knowledgeCategory.findMany({ skip: p.skip, take: p.take, orderBy: { name: "asc" }, include: { _count: { select: { articles: true } } } }), this.db.knowledgeCategory.count()]); return paged(data, total, p.page, p.limit); }
  async createCat(dto: CreateKbCategoryDto, u?: JwtUser, req?: any) {
    if (!dto.name?.trim()) throw new BadRequestException("name required");
    const c = await this.db.knowledgeCategory.create({ data: { name: dto.name, description: dto.description } });
    if (u) await this.audit.log(u.sub, "KB_CATEGORY_CREATED", "KnowledgeCategory", c.id, { name: c.name }, req);
    return c;
  }
  async get(id: string, u: JwtUser) {
    const a = await this.db.knowledgeArticle.findUnique({ where: { id }, include: { category: true, author: { select: { id: true, firstName: true, lastName: true } } } });
    if (!a) throw new NotFoundException();
    // Non-published articles: author, managers/admins, or kb:edit staff only (drafts must not leak to readers).
    if (a.status !== "PUBLISHED" && a.authorId !== u.sub && !isManager(u) && !isAdmin(u) && !u.permissions?.includes("kb:edit")) throw new ForbiddenException("Article not published");
    if (a.status === "PUBLISHED") await this.db.knowledgeArticle.update({ where: { id }, data: { views: { increment: 1 } } });
    const related = await this.db.knowledgeArticle.findMany({ where: { status: "PUBLISHED", categoryId: a.categoryId, id: { not: id } }, take: 3 });
    return { ...a, related };
  }
  async create(dto: CreateArticleDto, u: JwtUser, req: any) {
    const a = await this.db.knowledgeArticle.create({ data: { title: dto.title, body: dto.body, summary: dto.summary, categoryId: dto.categoryId || null, authorId: u.sub, status: (dto.status || "DRAFT") as any, tags: dto.tags || [], publishedAt: dto.status === "PUBLISHED" ? new Date() : null } });
    await this.audit.log(u.sub, "KB_CREATED", "KnowledgeArticle", a.id, { title: a.title }, req); return a;
  }
  async update(id: string, dto: UpdateArticleDto, u?: JwtUser, req?: any) {
    const data: any = {}; for (const k of ["title", "body", "summary", "categoryId", "status", "tags"]) if ((dto as any)[k] !== undefined) data[k] = (dto as any)[k];
    if (dto.status === "PUBLISHED") data.publishedAt = new Date();
    const a = await this.db.knowledgeArticle.update({ where: { id }, data });
    if (u) await this.audit.log(u.sub, "KB_UPDATED", "KnowledgeArticle", id, { status: data.status }, req);
    return a;
  }
  async feedback(id: string, dto: KbFeedbackDto, u: JwtUser) {
    const art = await this.db.knowledgeArticle.findUnique({ where: { id } }); if (!art) throw new NotFoundException();
    if (art.status !== "PUBLISHED") throw new BadRequestException("Feedback only on published articles");
    const helpful = !!dto.helpful;
    const existing = await this.db.knowledgeFeedback.findUnique({ where: { articleId_userId: { articleId: id, userId: u.sub } } });
    if (existing && existing.helpful === helpful) return { success: true, duplicate: true };
    if (existing) {
      await this.db.knowledgeFeedback.update({ where: { id: existing.id }, data: { helpful } });
      await this.db.knowledgeArticle.update({ where: { id }, data: helpful ? { helpfulCount: { increment: 1 }, unhelpfulCount: { decrement: 1 } } : { unhelpfulCount: { increment: 1 }, helpfulCount: { decrement: 1 } } });
    } else {
      await this.db.knowledgeFeedback.create({ data: { articleId: id, userId: u.sub, helpful } });
      await this.db.knowledgeArticle.update({ where: { id }, data: helpful ? { helpfulCount: { increment: 1 } } : { unhelpfulCount: { increment: 1 } } });
    }
    return { success: true };
  }
  async remove(id: string, u?: JwtUser, req?: any) { await this.db.knowledgeArticle.update({ where: { id }, data: { status: "ARCHIVED" } }); if (u) await this.audit.log(u.sub, "KB_ARCHIVED", "KnowledgeArticle", id, null, req); return { success: true }; }
}
