import crypto from "crypto";
import { db } from "../db/index.js";
import { AppError } from "../middleware/errorHandler.js";
import auditService from "./audit.service.js";
import { hashCredential } from "../middleware/kioskAuth.js";

const PAIRING_TTL_MINUTES = 10;

export const kioskDeviceService = {
  async listKiosks(tenantId) {
    return db.all(
      `SELECT d.id, d.tenant_id, d.site_id, d.device_name, d.token_version, d.is_active,
              d.paired_at, d.revoked_at, d.last_seen_at, d.last_punch_at, d.created_at,
              (d.device_token_hash IS NOT NULL) AS is_paired,
              s.name AS site_name, s.code AS site_code
       FROM workforce_kiosk_device d
       JOIN workforce_site s ON s.tenant_id = d.tenant_id AND s.id = d.site_id
       WHERE d.tenant_id = ?
       ORDER BY d.created_at DESC, d.id DESC`,
      [tenantId]
    );
  },

  async getKiosk(tenantId, id) {
    const row = await db.get(
      `SELECT d.id, d.tenant_id, d.site_id, d.device_name, d.token_version, d.is_active,
              d.paired_at, d.revoked_at, d.last_seen_at, d.last_punch_at, d.created_at,
              (d.device_token_hash IS NOT NULL) AS is_paired,
              s.name AS site_name, s.code AS site_code
       FROM workforce_kiosk_device d
       JOIN workforce_site s ON s.tenant_id = d.tenant_id AND s.id = d.site_id
       WHERE d.id = ? AND d.tenant_id = ?
       LIMIT 1`,
      [id, tenantId]
    );
    if (!row) throw new AppError("Kiosk device not found.", 404);
    return row;
  },

  async createKiosk(tenantId, data, actor, ipAddress = null) {
    const siteId = Number(data?.site_id);
    const deviceName = String(data?.device_name || "").trim();
    if (!Number.isInteger(siteId) || siteId < 1) {
      throw new AppError("Valid site_id is required.", 400);
    }
    if (!deviceName || deviceName.length > 150) {
      throw new AppError("Device name (1-150 chars) is required.", 400);
    }

    const site = await db.get(
      "SELECT id FROM workforce_site WHERE tenant_id = ? AND id = ? AND is_active = 1 LIMIT 1",
      [tenantId, siteId]
    );
    if (!site) throw new AppError("Active plant site not found in this tenant.", 404);

    const res = await db.run(
      `INSERT INTO workforce_kiosk_device (tenant_id, site_id, device_name, is_active, created_by)
       VALUES (?, ?, ?, 1, ?)`,
      [tenantId, siteId, deviceName, actor.id]
    );
    const createdId = res.lastID || res.insertId;
    const created = await this.getKiosk(tenantId, createdId);
    await auditService.log(actor, "KIOSK_DEVICE_CREATED", createdId, { after: created }, ipAddress, "INFO");
    return created;
  },

  async updateKiosk(tenantId, id, data, actor, ipAddress = null) {
    const existing = await this.getKiosk(tenantId, id);
    const nextName = data?.device_name !== undefined ? String(data.device_name).trim() : existing.device_name;
    if (!nextName || nextName.length > 150) {
      throw new AppError("Valid device_name is required.", 400);
    }
    const nextActive = data?.is_active !== undefined ? (data.is_active ? 1 : 0) : existing.is_active;

    await db.run(
      `UPDATE workforce_kiosk_device
       SET device_name = ?, is_active = ?
       WHERE id = ? AND tenant_id = ?`,
      [nextName, nextActive, id, tenantId]
    );

    const updated = await this.getKiosk(tenantId, id);
    await auditService.log(actor, "KIOSK_DEVICE_UPDATED", id, { before: existing, after: updated }, ipAddress, "INFO");
    return updated;
  },

  async revokeKiosk(tenantId, id, actor, ipAddress = null) {
    const existing = await this.getKiosk(tenantId, id);
    await db.run(
      `UPDATE workforce_kiosk_device
       SET is_active = 0, device_token_hash = NULL, revoked_at = NOW(), revoked_by = ?, token_version = token_version + 1
       WHERE id = ? AND tenant_id = ?`,
      [actor.id, id, tenantId]
    );
    await db.run(
      "UPDATE workforce_kiosk_pairing_code SET used_at = NOW() WHERE kiosk_device_id = ? AND used_at IS NULL",
      [id]
    );
    await auditService.log(actor, "KIOSK_DEVICE_REVOKED", id, { before: existing }, ipAddress, "WARNING");
    return this.getKiosk(tenantId, id);
  },

  async generatePairingCode(tenantId, kioskId, actor, ipAddress = null) {
    const kiosk = await this.getKiosk(tenantId, kioskId);
    if (!kiosk.is_active || kiosk.revoked_at) {
      throw new AppError("Cannot generate pairing code for an inactive or revoked kiosk.", 400);
    }

    const rawCode = `hrms_pair_${crypto.randomBytes(24).toString("hex")}`;
    const codeHash = hashCredential(rawCode);
    const expiresAt = new Date(Date.now() + PAIRING_TTL_MINUTES * 60 * 1000);

    await db.transaction(async (tx) => {
      await tx.execute(
        "UPDATE workforce_kiosk_pairing_code SET used_at = NOW() WHERE kiosk_device_id = ? AND used_at IS NULL",
        [kioskId]
      );
      await tx.execute(
        `INSERT INTO workforce_kiosk_pairing_code (tenant_id, kiosk_device_id, pairing_code_hash, expires_at, created_by)
         VALUES (?, ?, ?, ?, ?)`,
        [tenantId, kioskId, codeHash, expiresAt, actor.id]
      );
      await auditService.log(
        actor,
        "KIOSK_PAIRING_CODE_GENERATED",
        kioskId,
        { site_id: kiosk.site_id, expires_at: expiresAt.toISOString() },
        ipAddress,
        "INFO",
        tx
      );
    });

    return {
      kiosk_id: kiosk.id,
      pairing_code: rawCode,
      expires_at: expiresAt.toISOString(),
      qr_payload: JSON.stringify({
        type: "hrms_kiosk_pair",
        code: rawCode,
        device_name: kiosk.device_name,
        site_name: kiosk.site_name,
      }),
    };
  },

  async pairKioskDevice(rawPairingCode, ipAddress = null) {
    const code = String(rawPairingCode || "").trim();
    if (!code || code.length < 16) {
      throw new AppError("Valid pairing code is required.", 400);
    }
    const codeHash = hashCredential(code);

    return db.transaction(async (tx) => {
      const pairing = await db.get(
        `SELECT pc.id, pc.tenant_id, pc.kiosk_device_id, pc.expires_at, pc.used_at,
                d.device_name, d.site_id, d.is_active, d.revoked_at,
                s.name AS site_name, s.code AS site_code, s.is_active AS site_active,
                t.name AS tenant_name
         FROM workforce_kiosk_pairing_code pc
         JOIN workforce_kiosk_device d ON d.id = pc.kiosk_device_id AND d.tenant_id = pc.tenant_id
         JOIN workforce_site s ON s.tenant_id = d.tenant_id AND s.id = d.site_id
         JOIN workforce_tenant t ON t.id = d.tenant_id
         WHERE pc.pairing_code_hash = ?
         FOR UPDATE`,
        [codeHash],
        tx
      );

      if (!pairing) throw new AppError("Invalid pairing code.", 401);
      if (pairing.used_at) throw new AppError("Pairing code has already been used.", 401);
      if (new Date(pairing.expires_at).getTime() < Date.now()) {
        throw new AppError("Pairing code has expired.", 401);
      }
      if (!pairing.is_active || pairing.revoked_at || !pairing.site_active) {
        throw new AppError("Kiosk device or assigned plant site is inactive.", 403);
      }

      const rawDeviceToken = `hrms_kiosk_${crypto.randomBytes(32).toString("hex")}`;
      const tokenHash = hashCredential(rawDeviceToken);

      await tx.execute("UPDATE workforce_kiosk_pairing_code SET used_at = NOW() WHERE id = ?", [pairing.id]);
      await tx.execute(
        `UPDATE workforce_kiosk_device
         SET device_token_hash = ?, token_version = token_version + 1, paired_at = NOW(), last_seen_at = NOW()
         WHERE id = ?`,
        [tokenHash, pairing.kiosk_device_id]
      );

      await auditService.log(
        { id: null, username: `kiosk:${pairing.kiosk_device_id}`, role: "kiosk" },
        "KIOSK_DEVICE_PAIRED",
        pairing.kiosk_device_id,
        { tenant_id: pairing.tenant_id, site_id: pairing.site_id },
        ipAddress,
        "INFO",
        tx
      );

      return {
        device_token: rawDeviceToken,
        kiosk: {
          id: Number(pairing.kiosk_device_id),
          tenant_id: Number(pairing.tenant_id),
          site_id: Number(pairing.site_id),
          device_name: pairing.device_name,
          site_name: pairing.site_name,
          site_code: pairing.site_code,
          tenant_name: pairing.tenant_name,
        },
      };
    });
  },

  async getKioskAudit(tenantId, kioskId) {
    await this.getKiosk(tenantId, kioskId);
    return db.all(
      `SELECT id, user_id, username, action, target_id, details, severity, ip_address, created_at
       FROM audit_logs
       WHERE target_id = ? AND action LIKE 'KIOSK_%'
       ORDER BY created_at DESC, id DESC
       LIMIT 100`,
      [String(kioskId)]
    );
  },
};

export default kioskDeviceService;
