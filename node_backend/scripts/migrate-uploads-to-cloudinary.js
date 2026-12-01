import "dotenv/config";
import fs from "fs";
import path from "path";
import { config } from "../src/config/env.js";
import { db, closePool } from "../src/db/index.js";
import cloudinaryService from "../src/services/cloudinary.service.js";

const dryRun = process.argv.includes("--dry-run");
const rootDir = path.resolve(process.cwd(), config.mediaRoot);

function resolveLocalFile(relPath) {
  if (!relPath || relPath.startsWith("cloudinary://") || /^https?:\/\//i.test(relPath)) {
    return null;
  }
  const normalized = relPath.replace(/^\/+media\/+/, "").replace(/^\/+/, "");
  const abs = path.resolve(rootDir, normalized);
  if (!abs.startsWith(rootDir + path.sep) && abs !== rootDir) {
    return null;
  }
  return abs;
}

async function migrateColumn({ table, idCol = "id", col, category, userCol = null }) {
  const cols = userCol ? `${idCol}, ${userCol}, ${col}` : `${idCol}, ${col}`;
  const rows = await db.all(
    `SELECT ${cols} FROM ${table} WHERE ${col} IS NOT NULL AND ${col} != '' AND ${col} NOT LIKE 'cloudinary://%' AND ${col} NOT LIKE 'http%'`
  );

  const stats = { table, col, total: rows.length, migrated: 0, missing: 0, failed: 0 };

  for (const row of rows) {
    const absPath = resolveLocalFile(row[col]);
    if (!absPath || !fs.existsSync(absPath)) {
      stats.missing++;
      continue;
    }

    if (dryRun) {
      stats.migrated++;
      continue;
    }

    try {
      const result =
        category === "attendance"
          ? await cloudinaryService.uploadAttendancePhoto(absPath, path.basename(absPath))
          : await cloudinaryService.uploadDocument(absPath, path.basename(absPath), row[userCol] || "general");
      await db.run(`UPDATE ${table} SET ${col} = ? WHERE ${idCol} = ?`, [
        `cloudinary://${result.public_id}`,
        row[idCol],
      ]);
      stats.migrated++;
    } catch (err) {
      stats.failed++;
      console.error(`[Migrate] Failed ${table}.${col}#${row[idCol]}: ${err.message}`);
    }
  }

  return stats;
}

async function main() {
  if (!dryRun && (!config.cloudinaryCloudName || !config.cloudinaryApiKey || !config.cloudinaryApiSecret)) {
    throw new Error("CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET are required.");
  }

  const results = [];
  results.push(
    await migrateColumn({
      table: "accounts_employeedocument",
      col: "file",
      category: "documents",
      userCol: "user_id",
    })
  );
  results.push(await migrateColumn({ table: "attendance_attendance", col: "punch_in_photo", category: "attendance" }));
  results.push(await migrateColumn({ table: "attendance_attendance", col: "punch_out_photo", category: "attendance" }));

  console.log(JSON.stringify({ dryRun, results }, null, 2));
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => closePool().catch(() => {}));
