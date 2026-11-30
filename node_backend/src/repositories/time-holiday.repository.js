import { db } from "../db/index.js";

const BASE_SELECT = `
  a.id,
  a.tenant_id,
  a.title,
  a.description,
  a.holiday_date,
  a.effective_start_time,
  a.timezone,
  a.scope_type,
  a.status,
  a.scheduled_publish_at,
  a.published_at,
  a.published_by,
  a.cancelled_at,
  a.cancelled_by,
  a.cancellation_reason,
  a.created_by,
  a.updated_by,
  a.created_at,
  a.updated_at,
  COALESCE(NULLIF(TRIM(CONCAT(COALESCE(cu.first_name, ''), ' ', COALESCE(cu.last_name, ''))), ''), cu.username) AS created_by_name,
  COALESCE(NULLIF(TRIM(CONCAT(COALESCE(uu.first_name, ''), ' ', COALESCE(uu.last_name, ''))), ''), uu.username) AS updated_by_name,
  COALESCE(NULLIF(TRIM(CONCAT(COALESCE(pu.first_name, ''), ' ', COALESCE(pu.last_name, ''))), ''), pu.username) AS published_by_name,
  COALESCE(NULLIF(TRIM(CONCAT(COALESCE(xu.first_name, ''), ' ', COALESCE(xu.last_name, ''))), ''), xu.username) AS cancelled_by_name
`;

const BASE_JOINS = `
  FROM workforce_time_holiday_announcement a
  LEFT JOIN accounts_user cu ON cu.id = a.created_by
  LEFT JOIN accounts_user uu ON uu.id = a.updated_by
  LEFT JOIN accounts_user pu ON pu.id = a.published_by
  LEFT JOIN accounts_user xu ON xu.id = a.cancelled_by
`;

function formatDateYMD(value) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function formatTimeHMS(value) {
  if (!value) return null;
  const s = String(value).trim();
  if (/^\d{2}:\d{2}$/.test(s)) return `${s}:00`;
  if (/^\d{2}:\d{2}:\d{2}/.test(s)) return s.slice(0, 8);
  return s;
}

function normalizeRow(row, sites = []) {
  if (!row) return null;
  return {
    ...row,
    id: Number(row.id),
    tenant_id: Number(row.tenant_id),
    holiday_date: formatDateYMD(row.holiday_date),
    effective_start_time: formatTimeHMS(row.effective_start_time),
    created_by: row.created_by != null ? Number(row.created_by) : null,
    updated_by: row.updated_by != null ? Number(row.updated_by) : null,
    published_by: row.published_by != null ? Number(row.published_by) : null,
    cancelled_by: row.cancelled_by != null ? Number(row.cancelled_by) : null,
    sites,
    site_ids: sites.map((s) => Number(s.site_id)),
  };
}

export const timeHolidayRepository = {
  async attachSites(tenantId, rows, tx = null) {
    if (!rows || rows.length === 0) return [];
    const executor = tx || db;
    const ids = rows.map((r) => Number(r.id));
    const placeholders = ids.map(() => "?").join(", ");
    const siteRows = await executor.all(
      `SELECT ths.announcement_id, ths.site_id, ws.code, ws.name
       FROM workforce_time_holiday_announcement_site ths
       JOIN workforce_site ws ON ws.tenant_id = ths.tenant_id AND ws.id = ths.site_id
       WHERE ths.tenant_id = ? AND ths.announcement_id IN (${placeholders})
       ORDER BY ws.name ASC, ws.id ASC`,
      [tenantId, ...ids]
    );

    const byAnn = new Map();
    for (const sr of siteRows) {
      const aid = Number(sr.announcement_id);
      if (!byAnn.has(aid)) byAnn.set(aid, []);
      byAnn.get(aid).push({
        site_id: Number(sr.site_id),
        code: sr.code,
        name: sr.name,
      });
    }

    return rows.map((row) => normalizeRow(row, byAnn.get(Number(row.id)) || []));
  },

  async list(tenantId, { from, to, status, siteId, search = "", limit = 200, offset = 0 } = {}, tx = null) {
    const executor = tx || db;
    const conditions = ["a.tenant_id = ?"];
    const params = [tenantId];

    if (from && to) {
      conditions.push("a.holiday_date BETWEEN ? AND ?");
      params.push(from, to);
    } else if (from) {
      conditions.push("a.holiday_date >= ?");
      params.push(from);
    } else if (to) {
      conditions.push("a.holiday_date <= ?");
      params.push(to);
    }

    if (status) {
      conditions.push("a.status = ?");
      params.push(status);
    }

    if (siteId) {
      conditions.push(
        "(a.scope_type = 'all_sites' OR EXISTS (SELECT 1 FROM workforce_time_holiday_announcement_site s WHERE s.tenant_id = a.tenant_id AND s.announcement_id = a.id AND s.site_id = ?))"
      );
      params.push(Number(siteId));
    }

    if (search && search.trim()) {
      const term = `%${search.trim()}%`;
      conditions.push("(a.title LIKE ? OR a.description LIKE ?)");
      params.push(term, term);
    }

    const safeLimit = Math.min(200, Math.max(1, Number.parseInt(limit, 10) || 100));
    const safeOffset = Math.max(0, Number.parseInt(offset, 10) || 0);
    const rows = await executor.all(
      `SELECT ${BASE_SELECT} ${BASE_JOINS}
       WHERE ${conditions.join(" AND ")}
       ORDER BY a.holiday_date DESC, a.effective_start_time ASC, a.id DESC
       LIMIT ${safeLimit} OFFSET ${safeOffset}`,
      params
    );
    return this.attachSites(tenantId, rows, executor);
  },

  async get(tenantId, id, tx = null) {
    const executor = tx || db;
    const row = await executor.get(
      `SELECT ${BASE_SELECT} ${BASE_JOINS}
       WHERE a.id = ? AND a.tenant_id = ?`,
      [id, tenantId]
    );
    if (!row) return null;
    const [hydrated] = await this.attachSites(tenantId, [row], executor);
    return hydrated;
  },

  async replaceSites(tenantId, announcementId, siteIds = [], tx) {
    await tx.execute(
      `DELETE FROM workforce_time_holiday_announcement_site WHERE tenant_id = ? AND announcement_id = ?`,
      [tenantId, announcementId]
    );
    if (!siteIds || siteIds.length === 0) return;
    for (const sid of siteIds) {
      await tx.execute(
        `INSERT INTO workforce_time_holiday_announcement_site (tenant_id, announcement_id, site_id)
         VALUES (?, ?, ?)`,
        [tenantId, announcementId, Number(sid)]
      );
    }
  },

  async findPublishedForDateAndSite(tenantId, holidayDate, siteId = null, tx = null) {
    const executor = tx || db;
    if (siteId) {
      return executor.all(
        `SELECT a.id, a.tenant_id, a.title, a.description, a.holiday_date, a.effective_start_time, a.timezone, a.scope_type, a.status, a.published_at
         FROM workforce_time_holiday_announcement a
         WHERE a.tenant_id = ?
           AND a.holiday_date = ?
           AND a.status = 'published'
           AND (
             a.scope_type = 'all_sites'
             OR EXISTS (
               SELECT 1 FROM workforce_time_holiday_announcement_site s
               WHERE s.tenant_id = a.tenant_id AND s.announcement_id = a.id AND s.site_id = ?
             )
           )
         ORDER BY a.effective_start_time ASC, a.id ASC`,
        [tenantId, holidayDate, Number(siteId)]
      );
    }
    return executor.all(
      `SELECT a.id, a.tenant_id, a.title, a.description, a.holiday_date, a.effective_start_time, a.timezone, a.scope_type, a.status, a.published_at
       FROM workforce_time_holiday_announcement a
       WHERE a.tenant_id = ?
         AND a.holiday_date = ?
         AND a.status = 'published'
         AND a.scope_type = 'all_sites'
       ORDER BY a.effective_start_time ASC, a.id ASC`,
      [tenantId, holidayDate]
    );
  },

  async findPublishedInRange(tenantId, fromDate, toDate, tx = null) {
    const executor = tx || db;
    const rows = await executor.all(
      `SELECT ${BASE_SELECT} ${BASE_JOINS}
       WHERE a.tenant_id = ?
         AND a.status = 'published'
         AND a.holiday_date BETWEEN ? AND ?
       ORDER BY a.holiday_date ASC, a.effective_start_time ASC, a.id ASC`,
      [tenantId, fromDate, toDate]
    );
    return this.attachSites(tenantId, rows, executor);
  },

  async listDueScheduled(nowDate = new Date(), tx = null) {
    const executor = tx || db;
    const todayStr = nowDate.toISOString().slice(0, 10);
    return executor.all(
      `SELECT id, tenant_id, holiday_date, scheduled_publish_at
       FROM workforce_time_holiday_announcement
       WHERE status = 'scheduled'
         AND (
           (scheduled_publish_at IS NOT NULL AND scheduled_publish_at <= ?)
           OR (scheduled_publish_at IS NULL AND holiday_date <= ?)
         )
       ORDER BY holiday_date ASC, id ASC`,
      [nowDate, todayStr]
    );
  },

  async getTargetUsersForAnnouncement(tenantId, announcement, tx = null) {
    const executor = tx || db;
    const holidayDate = formatDateYMD(announcement.holiday_date);

    if (announcement.scope_type === "all_sites") {
      return executor.all(
        `SELECT DISTINCT u.id, u.username, u.role
         FROM accounts_user u
         WHERE u.is_active = 1 AND u.deleted_at IS NULL`
      );
    }

    const siteIds = (announcement.site_ids || []).map(Number).filter((id) => Number.isInteger(id) && id > 0);
    if (siteIds.length === 0) return [];
    const placeholders = siteIds.map(() => "?").join(", ");

    return executor.all(
      `SELECT DISTINCT u.id, u.username, u.role
       FROM accounts_user u
       JOIN workforce_employee_site_assignment esa
         ON esa.tenant_id = ?
        AND esa.user_id = u.id
        AND esa.site_id IN (${placeholders})
        AND esa.effective_from <= ?
        AND (esa.effective_to IS NULL OR esa.effective_to >= ?)
       WHERE u.is_active = 1 AND u.deleted_at IS NULL`,
      [tenantId, ...siteIds, holidayDate, holidayDate]
    );
  },
};

export default timeHolidayRepository;
