import crypto from "crypto";
import os from "os";
import path from "path";
import multer from "multer";

// Stream uploads to OS temp dir instead of Node heap memory; app.js cleans up temp files on response finish/close.
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, os.tmpdir()),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").slice(0, 16);
    cb(null, `hrms-upload-${crypto.randomUUID()}${ext}`);
  },
});

export const upload = multer({
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB maximum file size
    files: 8, // Matches max 8 file fields in create-employee
  },
});
