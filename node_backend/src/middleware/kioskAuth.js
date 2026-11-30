import crypto from "crypto";
import { db } from "../db/index.js";
import { AppError } from "./errorHandler.js";

export function hashCredential(rawValue) {
  return crypto.createHash("sha256").update(String(rawValue)).digest("hex");
}

/**
 * Authenticate a plant kiosk device using X-Kiosk-Token (or Authorization: Kiosk <token>).
 * Strictly resolves tenantId and siteId from the database record, never from client input.
 */
export async function authenticateKioskDevice(req, _res, next) {
  try {
    let rawToken = req.headers["x-kiosk-token"];
    if (!rawToken) {
      const authHeader = req.headers.authorization || "";
      if (authHeader.startsWith("Kiosk ")) {
        rawToken = authHeader.slice(6).trim();
      }
    }

    if (!rawToken || typeof rawToken !== "string" || rawToken.trim().length < 16) {
      return next(new AppError("Kiosk device authentication required.", 401));
    }

    const tokenHash = hashCredential(rawToken.trim());
    const device = await db.get(
      `SELECT d.id, d.tenant_id, d.site_id, d.device_name, d.token_version, d.is_active,
              d.revoked_at, d.last_seen_at, d.last_punch_at,
              s.name AS site_name, s.code AS site_code, s.is_active AS site_active,
              t.name AS tenant_name
       FROM workforce_kiosk_device d
       JOIN workforce_site s ON s.tenant_id = d.tenant_id AND s.id = d.site_id
       JOIN workforce_tenant t ON t.id = d.tenant_id
       WHERE d.device_token_hash = ?
       LIMIT 1`,
      [tokenHash]
    );

    if (!device || !device.is_active || device.revoked_at) {
      return next(new AppError("Kiosk device is invalid, inactive, or revoked.", 401));
    }

    if (!device.site_active) {
      return next(new AppError("Assigned plant site is inactive.", 403));
    }

    req.kioskDevice = {
      id: Number(device.id),
      tenant_id: Number(device.tenant_id),
      site_id: Number(device.site_id),
      device_name: device.device_name,
      token_version: Number(device.token_version),
      site_name: device.site_name,
      site_code: device.site_code,
      tenant_name: device.tenant_name,
    };
    req.tenantId = Number(device.tenant_id);
    req.siteId = Number(device.site_id);

    // Non-blocking last_seen_at update
    void db.run(
      "UPDATE workforce_kiosk_device SET last_seen_at = NOW() WHERE id = ?",
      [device.id]
    ).catch(() => {});

    next();
  } catch (err) {
    next(err);
  }
}

export default authenticateKioskDevice;
