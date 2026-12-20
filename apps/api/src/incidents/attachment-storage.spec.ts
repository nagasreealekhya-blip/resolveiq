import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { Readable } from "stream";
import { AttachmentPathError, LocalAttachmentStorage, S3AttachmentStorage, getAttachmentStorage, setAttachmentStorage } from "./attachment-storage";

/** Storage abstraction: local filesystem containment and injected S3 client (no network in tests). */
describe("LocalAttachmentStorage", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "riq-att-"));
  const prev = process.env.UPLOAD_DIR;
  beforeAll(() => { process.env.UPLOAD_DIR = root; setAttachmentStorage(null); });
  afterAll(() => { if (prev === undefined) delete process.env.UPLOAD_DIR; else process.env.UPLOAD_DIR = prev; setAttachmentStorage(null); fs.rmSync(root, { recursive: true, force: true }); });

  it("is the default when S3_BUCKET is not configured", () => {
    expect(getAttachmentStorage().kind).toBe("local");
  });

  it("round-trips a file", async () => {
    const s = new LocalAttachmentStorage();
    await s.put("abc-shot.png", Buffer.from("png-bytes"), "image/png");
    expect(await s.exists("abc-shot.png")).toBe(true);
    const opened = await s.open("abc-shot.png");
    expect(opened.kind).toBe("local");
    if (opened.kind === "local") expect(fs.readFileSync(opened.path).toString()).toBe("png-bytes");
  });

  it("rejects traversal outside the upload root", async () => {
    const s = new LocalAttachmentStorage();
    await expect(s.exists("../escape.txt")).rejects.toBeInstanceOf(AttachmentPathError);
    await expect(s.open("..\\escape.txt")).rejects.toBeInstanceOf(AttachmentPathError);
  });

  it("exists is false and open throws for a missing file", async () => {
    const s = new LocalAttachmentStorage();
    expect(await s.exists("nope.txt")).toBe(false);
    await expect(s.open("nope.txt")).rejects.toThrow("File missing on disk");
  });
});

describe("S3AttachmentStorage (injected client)", () => {
  function fakeClient(headFails = false) {
    const sent: any[] = [];
    const client = {
      send: jest.fn(async (cmd: any) => {
        sent.push(cmd);
        const name = cmd.constructor.name;
        if (name === "HeadObjectCommand" && headFails) throw new Error("NotFound");
        if (name === "GetObjectCommand") return { Body: Readable.from([Buffer.from("hello")]), ContentLength: 5, ContentType: "text/plain" };
        return {};
      }),
    };
    return { client, sent };
  }

  it("puts objects with the configured bucket, prefix and content type", async () => {
    const { client, sent } = fakeClient();
    const s = new S3AttachmentStorage(client as any, "riq-bucket", "attachments/");
    await s.put("stored.txt", Buffer.from("x"), "text/plain");
    expect(sent[0].constructor.name).toBe("PutObjectCommand");
    expect(sent[0].input).toMatchObject({ Bucket: "riq-bucket", Key: "attachments/stored.txt", ContentType: "text/plain" });
  });

  it("opens an object as a stream", async () => {
    const { client } = fakeClient();
    const s = new S3AttachmentStorage(client as any, "b");
    const opened = await s.open("k.txt");
    expect(opened.kind).toBe("s3");
    if (opened.kind === "s3") {
      const chunks: Buffer[] = [];
      for await (const c of opened.body) chunks.push(Buffer.from(c as any));
      expect(Buffer.concat(chunks).toString()).toBe("hello");
      expect(opened.contentLength).toBe(5);
    }
  });

  it("exists is true on head success and false on error", async () => {
    const ok = new S3AttachmentStorage(fakeClient().client as any, "b");
    expect(await ok.exists("k")).toBe(true);
    const bad = new S3AttachmentStorage(fakeClient(true).client as any, "b");
    expect(await bad.exists("k")).toBe(false);
  });

  it("test hook replaces and resets the singleton", () => {
    const fake = { kind: "s3", put: jest.fn(), exists: jest.fn(), open: jest.fn() } as any;
    setAttachmentStorage(fake);
    expect(getAttachmentStorage()).toBe(fake);
    setAttachmentStorage(null);
    expect(getAttachmentStorage().kind).toBe("local");
  });

  it("wraps a non-stream S3 body with Readable.from and omits optional metadata", async () => {
    const client = { send: jest.fn(async () => ({ Body: [Buffer.from("chunk")] })) };
    const s = new S3AttachmentStorage(client as any, "b");
    const opened = await s.open("k");
    expect(opened.kind).toBe("s3");
    if (opened.kind === "s3") {
      const chunks: Buffer[] = [];
      for await (const c of opened.body) chunks.push(Buffer.from(c as any));
      expect(Buffer.concat(chunks).toString()).toBe("chunk");
      expect(opened.contentLength).toBeUndefined();
      expect(opened.contentType).toBeUndefined();
    }
  });

  it("selects S3 storage from env, honours overrides and caches the singleton", () => {
    const keys = ["S3_BUCKET", "S3_REGION", "S3_ENDPOINT", "S3_FORCE_PATH_STYLE", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "S3_PREFIX"];
    const prev: any = {}; for (const k of keys) prev[k] = process.env[k];
    try {
      process.env.S3_BUCKET = "bkt";
      delete process.env.S3_REGION; delete process.env.S3_ENDPOINT; delete process.env.S3_FORCE_PATH_STYLE;
      delete process.env.S3_ACCESS_KEY_ID; delete process.env.S3_SECRET_ACCESS_KEY;
      setAttachmentStorage(null);
      const first = getAttachmentStorage();
      expect(first.kind).toBe("s3");
      expect(getAttachmentStorage()).toBe(first); // cached

      process.env.S3_REGION = "eu-west-1"; process.env.S3_ENDPOINT = "http://minio:9000";
      process.env.S3_FORCE_PATH_STYLE = "false"; process.env.S3_ACCESS_KEY_ID = "k"; process.env.S3_SECRET_ACCESS_KEY = "s"; process.env.S3_PREFIX = "custom/";
      setAttachmentStorage(null);
      expect(getAttachmentStorage().kind).toBe("s3");
    } finally {
      for (const k of keys) { if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k]; }
      setAttachmentStorage(null);
    }
  });
});
