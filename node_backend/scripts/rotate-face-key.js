import "dotenv/config";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { db, closePool } from "../src/db/index.js";
import { encryptDescriptor, decryptDescriptor } from "../src/services/face-recognition.service.js";

export async function rotateFaceKeys({ oldSecret, newSecret, apply = false, database = db }) {
  if (!oldSecret || !newSecret || newSecret.length < 32 || oldSecret === newSecret) {
    throw new Error("Distinct old and new face encryption secrets are required; new key must be at least 32 characters.");
  }
  const oldKey = crypto.createHash("sha256").update(oldSecret).digest();
  const newKey = crypto.createHash("sha256").update(newSecret).digest();
  return database.transaction(async tx => {
    let lastId = 0;
    let migrated = 0;
    let alreadyMigrated = 0;
    while (true) {
      const rows = await tx.all(
        "SELECT id, descriptor_encrypted, descriptor_iv, descriptor_auth_tag FROM workforce_employee_face_profile WHERE id > ? ORDER BY id LIMIT 100 FOR UPDATE",
        [lastId]
      );
      if (!rows.length) break;
      for (const row of rows) {
        lastId = row.id;
        const args = [row.descriptor_encrypted, row.descriptor_iv, row.descriptor_auth_tag];
        let descriptor;
        try {
          descriptor = decryptDescriptor(...args, oldKey);
        } catch {
          decryptDescriptor(...args, newKey);
          alreadyMigrated++;
          continue;
        }
        const encrypted = encryptDescriptor(descriptor, newKey);
        decryptDescriptor(encrypted.encrypted, encrypted.iv, encrypted.authTag, newKey);
        if (apply) {
          await tx.run(
            "UPDATE workforce_employee_face_profile SET descriptor_encrypted=?, descriptor_iv=?, descriptor_auth_tag=? WHERE id=?",
            [encrypted.encrypted, encrypted.iv, encrypted.authTag, row.id]
          );
        }
        migrated++;
      }
    }
    return { mode: apply ? "applied" : "dry-run", migrated, alreadyMigrated };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(await rotateFaceKeys({
      oldSecret: process.env.FACE_ROTATION_OLD_KEY,
      newSecret: process.env.FACE_DESCRIPTOR_ENCRYPTION_KEY,
      apply: process.argv.includes("--apply"),
    })));
  } catch {
    console.error("Face key rotation failed. Transaction rolled back. Verify key configuration and stored descriptors.");
    process.exitCode = 1;
  } finally {
    await closePool();
  }
}
