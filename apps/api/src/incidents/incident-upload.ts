import * as path from "path";

/** Attachment root: UPLOAD_DIR when configured (relative to the process cwd), else the legacy path beside the API package. */
export function uploadRootDir(){ const configured=process.env.UPLOAD_DIR; return configured?path.resolve(configured):path.resolve(__dirname,"../../../storage/uploads"); }
