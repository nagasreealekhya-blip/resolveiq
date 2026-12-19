import * as fs from "fs";
import * as path from "path";
import { Readable } from "stream";
import { uploadRootDir } from "./incident-upload";

/**
 * Attachment storage abstraction (10/10 scalability):
 * - local filesystem by default (unchanged behaviour),
 * - S3-compatible object storage when S3_BUCKET is configured (MinIO, AWS, …),
 *   which is what lets several API instances share uploaded files.
 * The S3 client is injected so tests never touch the network.
 */
export type OpenedAttachment =
  | { kind: "local"; path: string }
  | { kind: "s3"; body: Readable; contentLength?: number; contentType?: string };

export interface AttachmentStorage {
  readonly kind: "local" | "s3";
  put(storedName: string, buffer: Buffer, mime: string): Promise<void>;
  exists(storedName: string): Promise<boolean>;
  open(storedName: string): Promise<OpenedAttachment>;
}

/** A stored name that escapes the storage root: a security error, mapped to 403 by the service. */
export class AttachmentPathError extends Error {}

export class LocalAttachmentStorage implements AttachmentStorage {
  readonly kind = "local" as const;
  private resolve(storedName: string) {
    const root = uploadRootDir();
    // Normalize both separators: a backslash is an ordinary filename character on
    // POSIX, but a Windows deployment would interpret "..\\x" as traversal.
    const p = path.resolve(root, storedName.replace(/\\/g, "/"));
    if (!p.startsWith(root + path.sep)) throw new AttachmentPathError("Invalid attachment path"); // never serve outside UPLOAD_DIR
    return p;
  }
  async put(storedName: string, buffer: Buffer, _mime?: string) {
    const root = uploadRootDir();
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(path.join(root, storedName), buffer);
  }
  async exists(storedName: string) {
    return fs.existsSync(this.resolve(storedName));
  }
  async open(storedName: string): Promise<OpenedAttachment> {
    const p = this.resolve(storedName);
    if (!fs.existsSync(p)) throw new Error("File missing on disk");
    return { kind: "local", path: p };
  }
}

/** The minimal S3 surface we use, so a fake client can stand in for tests. */
export interface S3Like { send(command: any): Promise<any>; }

export class S3AttachmentStorage implements AttachmentStorage {
  readonly kind = "s3" as const;
  constructor(private client: S3Like, private bucket: string, private prefix = "attachments/") {}
  private key(storedName: string) { return this.prefix + storedName; }
  async put(storedName: string, buffer: Buffer, mime: string) {
    const { PutObjectCommand } = require("@aws-sdk/client-s3");
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: this.key(storedName), Body: buffer, ContentType: mime }));
  }
  async exists(storedName: string) {
    const { HeadObjectCommand } = require("@aws-sdk/client-s3");
    try { await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: this.key(storedName) })); return true; } catch { return false; }
  }
  async open(storedName: string): Promise<OpenedAttachment> {
    const { GetObjectCommand } = require("@aws-sdk/client-s3");
    const r = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: this.key(storedName) }));
    const body: any = r.Body;
    return { kind: "s3", body: body instanceof Readable ? body : Readable.from(body), contentLength: r.ContentLength, contentType: r.ContentType };
  }
}

let singleton: AttachmentStorage | null = null;

/** Storage selected by env: S3_BUCKET (+ endpoint/keys) switches to object storage. */
export function getAttachmentStorage(): AttachmentStorage {
  if (singleton) return singleton;
  if (process.env.S3_BUCKET) {
    const { S3Client } = require("@aws-sdk/client-s3");
    const client = new S3Client({
      region: process.env.S3_REGION || "us-east-1",
      endpoint: process.env.S3_ENDPOINT || undefined,
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== "false",
      credentials: process.env.S3_ACCESS_KEY_ID ? { accessKeyId: process.env.S3_ACCESS_KEY_ID, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY } : undefined,
    });
    singleton = new S3AttachmentStorage(client, process.env.S3_BUCKET, process.env.S3_PREFIX || "attachments/");
  } else singleton = new LocalAttachmentStorage();
  return singleton;
}

/** Test hook: override the storage singleton (pass null to reset). */
export function setAttachmentStorage(s: AttachmentStorage | null) { singleton = s; }
