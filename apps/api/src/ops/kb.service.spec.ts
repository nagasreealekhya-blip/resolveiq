import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { KbService } from "./knowledge-base.service";

/** Service-layer tests for the KB extraction (10/10 Phase 2) — draft-leak and feedback-counter rules. */

const employee: any = { sub: "emp1", email: "e@x.local", roles: ["EMPLOYEE"], permissions: ["kb:read"] };
const author: any = { sub: "auth1", email: "a@x.local", roles: ["AGENT"], permissions: ["kb:create", "kb:read"] };
const manager: any = { sub: "mgr1", email: "m@x.local", roles: ["MANAGER"], permissions: ["kb:read"] };
const req: any = {};

const article = (over: any = {}) => ({ id: "kb1", title: "VPN", body: "b", status: "PUBLISHED", authorId: "auth1", categoryId: "cat1", views: 3, helpfulCount: 1, unhelpfulCount: 0, ...over });

function setup(over: any = {}) {
  const db: any = {
    knowledgeArticle: {
      findMany: jest.fn(async () => [article()]),
      count: jest.fn(async () => 1),
      findUnique: jest.fn(async () => article()),
      create: jest.fn(async ({ data }: any) => ({ id: "kb9", ...data })),
      update: jest.fn(async ({ data }: any) => ({ id: "kb1", ...data })),
    },
    knowledgeCategory: { findMany: jest.fn(async () => []), create: jest.fn(async ({ data }: any) => ({ id: "c1", ...data })) },
    knowledgeFeedback: { findUnique: jest.fn(async () => null), create: jest.fn(async () => ({})), update: jest.fn(async () => ({})) },
    $queryRaw: jest.fn(async () => [{ id: "kb1", title: "VPN" }]),
    ...over,
  };
  const audit: any = { log: jest.fn(async () => {}) };
  return { svc: new KbService(db, audit), db, audit };
}

describe("KbService list visibility", () => {
  it("includeDrafts never leaks drafts to plain employees", async () => {
    const { svc, db } = setup();
    await svc.list({ includeDrafts: "true" }, employee);
    expect(db.knowledgeArticle.findMany.mock.calls[0][0].where.status).toBe("PUBLISHED");
  });
  it("staff with kb:create (and managers) may include drafts", async () => {
    const { svc, db } = setup();
    await svc.list({ includeDrafts: "true" }, author);
    expect(db.knowledgeArticle.findMany.mock.calls[0][0].where.status).toEqual({ in: ["PUBLISHED", "DRAFT"] });
    await svc.list({ includeDrafts: "true" }, manager);
    expect(db.knowledgeArticle.findMany.mock.calls[1][0].where.status).toEqual({ in: ["PUBLISHED", "DRAFT"] });
  });
});

describe("KbService get visibility + views", () => {
  it("drafts are forbidden to non-author readers, allowed to the author (no view burn)", async () => {
    const { svc, db } = setup({ knowledgeArticle: { findUnique: jest.fn(async () => article({ status: "DRAFT" })), findMany: jest.fn(async () => []), update: jest.fn(async () => ({})) } });
    await expect(svc.get("kb1", employee)).rejects.toBeInstanceOf(ForbiddenException);
    const got: any = await svc.get("kb1", author);
    expect(got.status).toBe("DRAFT");
    expect(db.knowledgeArticle.update).not.toHaveBeenCalled();
  });
  it("published reads increment views and attach related articles", async () => {
    const { svc, db } = setup();
    // findUnique returns the article for the main read; related uses findMany
    const got: any = await svc.get("kb1", employee);
    expect(db.knowledgeArticle.update.mock.calls[0][0].data).toEqual({ views: { increment: 1 } });
    expect(got.related).toHaveLength(1);
  });
  it("404s on missing article", async () => {
    const { svc } = setup({ knowledgeArticle: { findUnique: jest.fn(async () => null) } });
    await expect(svc.get("nope", manager)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe("KbService feedback counters", () => {
  it("first helpful vote creates feedback and increments helpfulCount", async () => {
    const { svc, db } = setup();
    await svc.feedback("kb1", { helpful: true } as any, employee);
    expect(db.knowledgeFeedback.create.mock.calls[0][0].data).toMatchObject({ articleId: "kb1", userId: "emp1", helpful: true });
    expect(db.knowledgeArticle.update.mock.calls[0][0].data).toEqual({ helpfulCount: { increment: 1 } });
  });
  it("repeating the same vote is a duplicate no-op", async () => {
    const { svc, db } = setup({ knowledgeFeedback: { findUnique: jest.fn(async () => ({ id: "f1", helpful: true })), create: jest.fn(async () => ({})), update: jest.fn(async () => ({})) } });
    await expect(svc.feedback("kb1", { helpful: true } as any, employee)).resolves.toEqual({ success: true, duplicate: true });
    expect(db.knowledgeArticle.update).not.toHaveBeenCalled();
  });
  it("switching a vote moves both counters", async () => {
    const { svc, db } = setup({ knowledgeFeedback: { findUnique: jest.fn(async () => ({ id: "f1", helpful: true })), create: jest.fn(async () => ({})), update: jest.fn(async () => ({})) } });
    db.knowledgeArticle.update = jest.fn(async () => ({}));
    await svc.feedback("kb1", { helpful: false } as any, employee);
    expect(db.knowledgeArticle.update.mock.calls[0][0].data).toEqual({ unhelpfulCount: { increment: 1 }, helpfulCount: { decrement: 1 } });
  });
  it("feedback on drafts is rejected; missing article 404s", async () => {
    const { svc } = setup({ knowledgeArticle: { findUnique: jest.fn(async () => article({ status: "DRAFT" })) } });
    await expect(svc.feedback("kb1", { helpful: true } as any, employee)).rejects.toBeInstanceOf(BadRequestException);
    const { svc: s2 } = setup({ knowledgeArticle: { findUnique: jest.fn(async () => null) } });
    await expect(s2.feedback("nope", { helpful: true } as any, employee)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe("KbService create/update/fulltext", () => {
  it("create defaults to DRAFT with no tags; PUBLISHED stamps publishedAt; audits", async () => {
    const { svc, db, audit } = setup();
    await svc.create({ title: "T", body: "B" } as any, author, req);
    expect(db.knowledgeArticle.create.mock.calls[0][0].data).toMatchObject({ status: "DRAFT", tags: [], publishedAt: null, authorId: "auth1" });
    await svc.create({ title: "T2", body: "B", status: "PUBLISHED", tags: ["vpn"] } as any, author, req);
    expect(db.knowledgeArticle.create.mock.calls[1][0].data.publishedAt).toBeInstanceOf(Date);
    expect(audit.log.mock.calls.map((c: any) => c[1])).toEqual(["KB_CREATED", "KB_CREATED"]);
  });
  it("update stamps publishedAt only when publishing", async () => {
    const { svc, db } = setup();
    await svc.update("kb1", { title: "T3" } as any);
    expect(db.knowledgeArticle.update.mock.calls[0][0].data.publishedAt).toBeUndefined();
    await svc.update("kb1", { status: "PUBLISHED" } as any);
    expect(db.knowledgeArticle.update.mock.calls[1][0].data.publishedAt).toBeInstanceOf(Date);
  });
  it("fulltext: empty query short-circuits; raw failure falls back to contains-search", async () => {
    const { svc, db } = setup();
    const empty: any = await svc.fulltext({});
    expect(empty).toMatchObject({ data: [], meta: { total: 0, page: 1, limit: 20 } });
    const out: any = await svc.fulltext({ q: "vpn" });
    expect(out.data).toEqual([{ id: "kb1", title: "VPN" }]);
    const { svc: s2 } = setup({ $queryRaw: jest.fn(async () => { throw new Error("no tsvector"); }) });
    const fb: any = await s2.fulltext({ q: "vpn" });
    expect(fb.data).toHaveLength(1); // contains-search fallback via list()
  });
  it("category creation requires a name; remove archives instead of deleting", async () => {
    const { svc, db } = setup();
    await expect(svc.createCat({ name: " " } as any)).rejects.toBeInstanceOf(BadRequestException);
    await svc.remove("kb1");
    expect(db.knowledgeArticle.update.mock.calls[0][0].data).toEqual({ status: "ARCHIVED" });
  });
});
