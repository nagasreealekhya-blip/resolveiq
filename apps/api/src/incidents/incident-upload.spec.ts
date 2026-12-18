import * as path from "path";
import { BadRequestException } from "@nestjs/common";
import { validateUploadFile, storedNameFor, uploadRootDir, ALLOWED_UPLOAD_MIMES, UPLOAD_EXTENSIONS } from "./incident-upload";

/**
 * Upload-fuzz regression suite (10/10 program Phase 1).
 * Invariants: disallowed mime / extension-mismatch rejected before any write;
 * hostile filenames (traversal) can never escape UPLOAD_DIR because the stored
 * name is hex-prefixed and separator-sanitised. Tests target the extracted
 * validateUploadFile/storedNameFor functions (controller delegates to them).
 */

const cand = (over: any = {}) => ({ originalname: "shot.png", mimetype: "image/png", ...over });

describe("validateUploadFile", () => {
  it("missing file is a 400, not a 500", () => {
    expect(() => validateUploadFile(undefined)).toThrow(BadRequestException);
    expect(() => validateUploadFile(null)).toThrow(BadRequestException);
  });

  it("rejects executable/disallowed mime types", () => {
    for (const m of ["application/x-msdownload", "application/x-php", "text/html", "application/javascript", "image/svg+xml"]) {
      expect(() => validateUploadFile(cand({ mimetype: m }))).toThrow(BadRequestException);
    }
  });

  it("rejects extension <-> mime mismatches (content-type spoofing)", () => {
    expect(() => validateUploadFile(cand({ originalname: "photo.png.exe" }))).toThrow(BadRequestException);
    expect(() => validateUploadFile(cand({ originalname: "doc.pdf", mimetype: "image/png" }))).toThrow(BadRequestException);
    expect(() => validateUploadFile(cand({ originalname: "note.exe", mimetype: "text/plain" }))).toThrow(BadRequestException);
    expect(() => validateUploadFile(cand({ originalname: "noext", mimetype: "image/jpeg" }))).toThrow(BadRequestException);
    expect(() => validateUploadFile(cand({ originalname: "photo.jpg", mimetype: "image/png" }))).toThrow(BadRequestException);
  });

  it("accepts every allow-listed mime/extension pairing", () => {
    const ok: Array<[string, string]> = [
      ["a.png", "image/png"], ["a.jpg", "image/jpeg"], ["a.jpeg", "image/jpeg"], ["a.gif", "image/gif"],
      ["a.pdf", "application/pdf"], ["a.txt", "text/plain"], ["a.csv", "text/csv"], ["a.doc", "application/msword"],
      ["a.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
      ["a.zip", "application/x-zip-compressed"],
    ];
    for (const [name, mime] of ok) {
      expect(() => validateUploadFile(cand({ originalname: name, mimetype: mime }))).not.toThrow();
    }
    // Case-insensitive extension: SHOT.PNG with image/png is fine.
    expect(() => validateUploadFile(cand({ originalname: "SHOT.PNG" }))).not.toThrow();
  });

  it("allow-list and extension map stay in sync", () => {
    expect(Object.keys(UPLOAD_EXTENSIONS).sort()).toEqual([...ALLOWED_UPLOAD_MIMES].sort());
  });
});

describe("storedNameFor", () => {
  it("produces a random hex-prefixed name", () => {
    const a = storedNameFor("shot.png");
    const b = storedNameFor("shot.png");
    expect(a).toMatch(/^[0-9a-f]{32}-shot\.png$/);
    expect(a).not.toBe(b);
  });

  it("path-traversal filenames cannot escape UPLOAD_DIR", () => {
    const root = uploadRootDir();
    for (const hostile of ["../../evil.png", "..\\..\\evil.png", "/etc/passwd.png", "a/b/c.png", "..hidden.png"]) {
      const stored = storedNameFor(hostile);
      expect(stored).not.toContain("/");
      expect(stored).not.toContain("\\");
      expect(path.dirname(path.resolve(root, stored))).toBe(path.resolve(root));
    }
  });

  it("sanitises weird characters instead of failing", () => {
    expect(storedNameFor("my file (final) v2?.png")).toMatch(/^[0-9a-f]{32}-my_file__final__v2_\.png$/);
  });
});

describe("uploadRootDir", () => {
  it("honours UPLOAD_DIR and resolves it", () => {
    const prev = process.env.UPLOAD_DIR;
    process.env.UPLOAD_DIR = "relative/uploads";
    try { expect(uploadRootDir()).toBe(path.resolve("relative/uploads")); }
    finally { if (prev === undefined) delete process.env.UPLOAD_DIR; else process.env.UPLOAD_DIR = prev; }
  });
});
