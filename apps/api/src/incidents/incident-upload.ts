import * as path from "path";
import * as crypto from "crypto";
import { BadRequestException } from "@nestjs/common";

/** Attachment root: UPLOAD_DIR when configured (relative to the process cwd), else the legacy path beside the API package. */
export function uploadRootDir(){ const configured=process.env.UPLOAD_DIR; return configured?path.resolve(configured):path.resolve(__dirname,"../../../storage/uploads"); }

/** Mime allow-list for incident attachments (2026-12-17 hardening). */
export const ALLOWED_UPLOAD_MIMES = [
  "image/png", "image/jpeg", "image/gif", "application/pdf", "text/plain", "text/csv",
  "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/x-zip-compressed",
];

/** Extension(s) consistent with each allowed mime — rejects content-type spoofing. */
export const UPLOAD_EXTENSIONS: Record<string, string[]> = {
  "image/png": [".png"], "image/jpeg": [".jpg", ".jpeg"], "image/gif": [".gif"],
  "application/pdf": [".pdf"], "text/plain": [".txt"], "text/csv": [".csv"],
  "application/msword": [".doc"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
  "application/x-zip-compressed": [".zip"],
};

export interface UploadCandidate { originalname: string; mimetype: string; }

/**
 * Validate an uploaded file before anything touches disk: presence, mime
 * allow-list, and extension<->mime consistency. Throws BadRequestException
 * (400) on any failure. Extracted from IncidentsController (10/10 Phase 2)
 * so the rules are unit-testable without loading the whole controller.
 */
export function validateUploadFile(file: UploadCandidate | undefined | null): asserts file is UploadCandidate & { buffer: Buffer; size: number } {
  if (!file) throw new BadRequestException("file required");
  if (!ALLOWED_UPLOAD_MIMES.includes(file.mimetype)) throw new BadRequestException("File type not allowed");
  const ext = path.extname(file.originalname).toLowerCase();
  const ok = UPLOAD_EXTENSIONS[file.mimetype];
  if (ok && !ok.includes(ext)) throw new BadRequestException("File extension does not match content type");
}

/** Random stored name: hex prefix + sanitised original name. Path separators never survive, so the result cannot escape the upload root. */
export function storedNameFor(originalname: string): string {
  return crypto.randomBytes(16).toString("hex") + "-" + originalname.replace(/[^\w.\-]/g, "_");
}
