import { db } from "../db/index.js";
import { AppError } from "../middleware/errorHandler.js";
import auditService from "./audit.service.js";
import notificationService from "./notification.service.js";
import { realtimeService } from "./realtime.service.js";
import timeHolidayRepository from "../repositories/time-holiday.repository.js";
import siteService from "./site.service.js";

const VALID_SCOPES = new Set(["all_sites", "single_site", "selected_sites"]);
const VALID_CREATE_STATUSES = new Set(["draft", "scheduled", "published"]);

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function normalizeTime(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(trimmed);
  if (!match) return null;
  return `${match[1]}:${match[2]}:${match[3] || "00"}`;
}

function formatReadableTime(timeHMS) {
  const parts = String(timeHMS || "00:00:00").split(":");
  const hour24 = parseInt(parts[0], 10) || 0;
  const minute = parseInt(parts[1], 10) || 0;
  const ampm = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${String(minute).padStart(2, "0")} ${ampm}`;
}

function todayYMD() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function validateTenantSites(tenantId, scopeType, rawSiteIds, executor = db) {
  const uniqueIds = Array.from(
    new Set(
      (Array.isArray(rawSiteIds) ? rawSiteIds : [])
        .map((id) => Number(id))
        .filter((id) => Number.isInteger(id) && id > 0)
    )
  );

  if (scopeType === "all_sites") {
    return [];
  }
  if (scopeType === "single_site" && uniqueIds.length !== 1) {
    throw new AppError("Exactly one site must be selected for single_site scope.", 400);
  }
  if (scopeType === "selected_sites" && uniqueIds.length === 0) {
    throw new AppError("At least one site must be selected for selected_sites scope.", 400);
  }

  const placeholders = uniqueIds.map(() => "?").join(", ");
  const found = await executor.all(
    `SELECT id FROM workforce_site WHERE tenant_id = ? AND id IN (${placeholders}) AND is_active = 1`,
    [tenantId, ...uniqueIds]
  );
  if (found.length !== uniqueIds.length) {
    throw new AppError("One or more selected sites do not exist or are inactive in this tenant.", 400);
  }
  return uniqueIds;
}

function normalizeInput(data, { partial = false } = {}) {
  const result = {};

  if (!partial || data.title !== undefined) {
    const title = typeof data.title === "string" ? data.title.trim() : "";
    if (!title) throw new AppError("Announcement title is required.", 400);
    if (title.length > 255) throw new AppError("Announcement title must be 255 characters or fewer.", 400);
    result.title = title;
  }

  if (!partial || data.description !== undefined) {
    const description = typeof data.description === "string" ? data.description.trim() : "";
    if (!description) throw new AppError("Announcement description/reason is required.", 400);
    if (description.length > 1000) throw new AppError("Announcement description must be 1000 characters or fewer.", 400);
    result.description = description;
  }

  if (!partial || data.holiday_date !== undefined) {
    if (!validDate(data.holiday_date)) {
      throw new AppError("Holiday date must be a valid YYYY-MM-DD date.", 400);
    }
    result.holiday_date = data.holiday_date;
  }

  if (!partial || data.effective_start_time !== undefined) {
    const normalizedTime = normalizeTime(data.effective_start_time);
    if (!normalizedTime) {
      throw new AppError("Holiday effective start time must be a valid HH:MM or HH:MM:SS time.", 400);
    }
    result.effective_start_time = normalizedTime;
  }

  if (!partial || data.scope_type !== undefined) {
    const scope = String(data.scope_type || "all_sites").trim();
    if (!VALID_SCOPES.has(scope)) {
      throw new AppError("scope_type must be all_sites, single_site, or selected_sites.", 400);
    }
    result.scope_type = scope;
  }

  if (data.timezone !== undefined) {
    const tz = typeof data.timezone === "string" ? data.timezone.trim() : "";
    if (!tz || tz.length > 64) throw new AppError("Invalid timezone.", 400);
    result.timezone = tz;
  } else if (!partial) {
    result.timezone = "Asia/Kolkata";
  }

  if (data.scheduled_publish_at !== undefined) {
    if (data.scheduled_publish_at === null || data.scheduled_publish_at === "") {
      result.scheduled_publish_at = null;
    } else {
      const d = new Date(data.scheduled_publish_at);
      if (Number.isNaN(d.getTime())) {
        throw new AppError("scheduled_publish_at must be a valid datetime.", 400);
      }
      result.scheduled_publish_at = d;
    }
  }

  if (!partial && data.status !== undefined) {
    const status = String(data.status).trim();
    if (!VALID_CREATE_STATUSES.has(status)) {
      throw new AppError("Initial status must be draft, scheduled, or published.", 400);
    }
    result.status = status;
  }

  return result;
}

export const timeHolidayService = {
  async list(tenantId, query = {}, actor = null) {
    if (query.from && !validDate(query.from)) throw new AppError("Invalid from date.", 400);
    if (query.to && !validDate(query.to)) throw new AppError("Invalid to date.", 400);
    if (query.from && query.to && query.from > query.to) {
      throw new AppError("The end date must be on or after the start date.", 400);
    }

    const isAdminOrHr = actor && ["hr", "admin", "superadmin"].includes(actor.role);
    const statusFilter = isAdminOrHr ? (query.status || null) : "published";

    let siteIdFilter = query.site_id ? Number(query.site_id) : null;
    if (!isAdminOrHr && actor && !siteIdFilter) {
      const refDate = query.from || todayYMD();
      siteIdFilter = await siteService.getEmployeeSiteId(tenantId, actor.id, refDate);
    }

    const limit = Math.min(200, Math.max(1, Number.parseInt(query.limit, 10) || 100));
    const offset = Math.max(0, Number.parseInt(query.offset, 10) || 0);

    return timeHolidayRepository.list(tenantId, {
      from: query.from || null,
      to: query.to || null,
      status: statusFilter,
      siteId: siteIdFilter,
      search: typeof query.search === "string" ? query.search : "",
      limit,
      offset,
    });
  },

  async get(tenantId, id, actor = null) {
    const announcement = await timeHolidayRepository.get(tenantId, id);
    if (!announcement) throw new AppError("Time-based holiday announcement not found.", 404);
    const isAdminOrHr = actor && ["hr", "admin", "superadmin"].includes(actor.role);
    if (!isAdminOrHr && announcement.status !== "published") {
      throw new AppError("Time-based holiday announcement not found.", 404);
    }
    return announcement;
  },

  async create(tenantId, data, actor, ipAddress = null) {
    const values = normalizeInput(data, { partial: false });
    const status = values.status || "draft";

    const announcement = await db.transaction(async (tx) => {
      const siteIds = await validateTenantSites(tenantId, values.scope_type, data.site_ids, tx);
      const isPublished = status === "published";

      const [res] = await tx.execute(
        `INSERT INTO workforce_time_holiday_announcement
          (tenant_id, title, description, holiday_date, effective_start_time, timezone,
           scope_type, status, scheduled_publish_at, published_at, published_by, created_by, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          tenantId,
          values.title,
          values.description,
          values.holiday_date,
          values.effective_start_time,
          values.timezone,
          values.scope_type,
          status,
          values.scheduled_publish_at || null,
          isPublished ? new Date() : null,
          isPublished ? actor.id : null,
          actor.id,
          actor.id,
        ]
      );

      const createdId = res.insertId;
      if (siteIds.length > 0) {
        await timeHolidayRepository.replaceSites(tenantId, createdId, siteIds, tx);
      }

      const created = await timeHolidayRepository.get(tenantId, createdId, tx);
      await auditService.log(actor, "TIME_HOLIDAY_CREATED", createdId, { after: created }, ipAddress, "INFO", tx);
      if (isPublished) {
        await auditService.log(actor, "TIME_HOLIDAY_PUBLISHED", createdId, { after: created }, ipAddress, "INFO", tx);
      }
      return created;
    });

    realtimeService.emitToTenant(tenantId, "time_holiday:updated", {
      announcementId: announcement.id,
      status: announcement.status,
      action: "created",
    });

    if (announcement.status === "published") {
      await this.dispatchPublishedNotifications(tenantId, announcement, actor.id);
    }

    return announcement;
  },

  async update(tenantId, id, data, actor, ipAddress = null) {
    const values = normalizeInput(data, { partial: true });

    const { before, after } = await db.transaction(async (tx) => {
      const existing = await timeHolidayRepository.get(tenantId, id, tx);
      if (!existing) throw new AppError("Time-based holiday announcement not found.", 404);
      if (existing.status === "cancelled") {
        throw new AppError("Cancelled announcements cannot be edited.", 400);
      }

      const nextScope = values.scope_type ?? existing.scope_type;
      const nextSiteIdsInput =
        data.site_ids !== undefined
          ? data.site_ids
          : existing.site_ids;
      const siteIds = await validateTenantSites(tenantId, nextScope, nextSiteIdsInput, tx);

      const updateFields = [];
      const updateParams = [];
      for (const [k, v] of Object.entries(values)) {
        updateFields.push(`${k} = ?`);
        updateParams.push(v);
      }
      updateFields.push("updated_by = ?");
      updateParams.push(actor.id);
      updateParams.push(id, tenantId);

      await tx.execute(
        `UPDATE workforce_time_holiday_announcement SET ${updateFields.join(", ")} WHERE id = ? AND tenant_id = ?`,
        updateParams
      );

      if (data.site_ids !== undefined || values.scope_type !== undefined) {
        await timeHolidayRepository.replaceSites(tenantId, id, siteIds, tx);
      }

      const updated = await timeHolidayRepository.get(tenantId, id, tx);
      await auditService.log(
        actor,
        "TIME_HOLIDAY_UPDATED",
        id,
        {
          before: existing,
          after: updated,
          note: existing.status === "published" ? "Published announcement modified; existing finalized attendance snapshots preserved." : null,
        },
        ipAddress,
        "INFO",
        tx
      );

      return { before: existing, after: updated };
    });

    realtimeService.emitToTenant(tenantId, "time_holiday:updated", {
      announcementId: after.id,
      status: after.status,
      action: "updated",
    });

    if (
      after.status === "published" &&
      (before.effective_start_time !== after.effective_start_time ||
        before.holiday_date !== after.holiday_date ||
        before.scope_type !== after.scope_type ||
        JSON.stringify(before.site_ids) !== JSON.stringify(after.site_ids))
    ) {
      await this.dispatchPublishedNotifications(tenantId, after, actor.id, { isUpdate: true });
    }

    return after;
  },

  async publish(tenantId, id, actor, ipAddress = null) {
    const announcement = await db.transaction(async (tx) => {
      const existing = await timeHolidayRepository.get(tenantId, id, tx);
      if (!existing) throw new AppError("Time-based holiday announcement not found.", 404);
      if (existing.status === "cancelled") {
        throw new AppError("Cancelled announcements cannot be published.", 400);
      }
      if (existing.status === "published") {
        throw new AppError("Announcement is already published.", 400);
      }

      await tx.execute(
        `UPDATE workforce_time_holiday_announcement
         SET status = 'published', published_at = NOW(), published_by = ?, updated_by = ?
         WHERE id = ? AND tenant_id = ?`,
        [actor.id, actor.id, id, tenantId]
      );

      const updated = await timeHolidayRepository.get(tenantId, id, tx);
      await auditService.log(actor, "TIME_HOLIDAY_PUBLISHED", id, { before: existing, after: updated }, ipAddress, "INFO", tx);
      return updated;
    });

    realtimeService.emitToTenant(tenantId, "time_holiday:updated", {
      announcementId: announcement.id,
      status: announcement.status,
      action: "published",
    });

    await this.dispatchPublishedNotifications(tenantId, announcement, actor.id);
    return announcement;
  },

  async schedule(tenantId, id, data = {}, actor, ipAddress = null) {
    let scheduledPublishAt = null;
    if (data.scheduled_publish_at) {
      const d = new Date(data.scheduled_publish_at);
      if (Number.isNaN(d.getTime())) {
        throw new AppError("scheduled_publish_at must be a valid datetime.", 400);
      }
      scheduledPublishAt = d;
    }

    const announcement = await db.transaction(async (tx) => {
      const existing = await timeHolidayRepository.get(tenantId, id, tx);
      if (!existing) throw new AppError("Time-based holiday announcement not found.", 404);
      if (existing.status === "cancelled" || existing.status === "published") {
        throw new AppError(`Cannot schedule an announcement that is already ${existing.status}.`, 400);
      }

      await tx.execute(
        `UPDATE workforce_time_holiday_announcement
         SET status = 'scheduled', scheduled_publish_at = ?, updated_by = ?
         WHERE id = ? AND tenant_id = ?`,
        [scheduledPublishAt, actor.id, id, tenantId]
      );

      const updated = await timeHolidayRepository.get(tenantId, id, tx);
      await auditService.log(actor, "TIME_HOLIDAY_SCHEDULED", id, { before: existing, after: updated }, ipAddress, "INFO", tx);
      return updated;
    });

    realtimeService.emitToTenant(tenantId, "time_holiday:updated", {
      announcementId: announcement.id,
      status: announcement.status,
      action: "scheduled",
    });

    return announcement;
  },

  async cancel(tenantId, id, reason, actor, ipAddress = null) {
    const cancellationReason = typeof reason === "string" ? reason.trim() : "";
    if (!cancellationReason) {
      throw new AppError("Cancellation reason is required.", 400);
    }
    if (cancellationReason.length > 1000) {
      throw new AppError("Cancellation reason must be 1000 characters or fewer.", 400);
    }

    const announcement = await db.transaction(async (tx) => {
      const existing = await timeHolidayRepository.get(tenantId, id, tx);
      if (!existing) throw new AppError("Time-based holiday announcement not found.", 404);
      if (existing.status === "cancelled") {
        throw new AppError("Announcement is already cancelled.", 400);
      }

      await tx.execute(
        `UPDATE workforce_time_holiday_announcement
         SET status = 'cancelled', cancelled_at = NOW(), cancelled_by = ?, cancellation_reason = ?, updated_by = ?
         WHERE id = ? AND tenant_id = ?`,
        [actor.id, cancellationReason, actor.id, id, tenantId]
      );

      const updated = await timeHolidayRepository.get(tenantId, id, tx);
      await auditService.log(
        actor,
        "TIME_HOLIDAY_CANCELLED",
        id,
        {
          before: existing,
          after: updated,
          cancellation_reason: cancellationReason,
          note: "Cancelled announcement; previously finalized attendance snapshots are preserved.",
        },
        ipAddress,
        "WARNING",
        tx
      );
      return updated;
    });

    realtimeService.emitToTenant(tenantId, "time_holiday:updated", {
      announcementId: announcement.id,
      status: announcement.status,
      action: "cancelled",
    });

    return announcement;
  },

  async getAuditHistory(tenantId, id) {
    const existing = await timeHolidayRepository.get(tenantId, id);
    if (!existing) throw new AppError("Time-based holiday announcement not found.", 404);

    const rows = await db.all(
      `SELECT id, user_id, username, action, target_id, details, severity, ip_address, created_at
       FROM audit_logs
       WHERE target_id = ? AND action LIKE 'TIME_HOLIDAY_%'
       ORDER BY created_at DESC, id DESC
       LIMIT 100`,
      [String(id)]
    );

    return rows.map((row) => ({
      ...row,
      details: (() => {
        try {
          return typeof row.details === "string" ? JSON.parse(row.details) : row.details;
        } catch {
          return row.details;
        }
      })(),
    }));
  },

  async dispatchPublishedNotifications(tenantId, announcement, actorId, { isUpdate = false } = {}) {
    return notificationService.safeNotify(async () => {
      const recipients = await timeHolidayRepository.getTargetUsersForAnnouncement(tenantId, announcement);
      if (!recipients || recipients.length === 0) return { sentCount: 0 };

      const readableTime = formatReadableTime(announcement.effective_start_time);
      const isToday = announcement.holiday_date === todayYMD();
      const whenLabel = isToday ? "today" : `on ${announcement.holiday_date}`;
      const scopeLabel =
        announcement.scope_type === "all_sites"
          ? "All company sites"
          : announcement.sites?.length === 1
          ? `Your site (${announcement.sites[0].name})`
          : "Your site";

      const title = isUpdate
        ? `Holiday Announcement Updated: ${announcement.title}`
        : `Holiday Announcement: ${announcement.title}`;

      const message = `Holiday Announcement: ${scopeLabel} will remain closed from ${readableTime} ${whenLabel}. ${announcement.description}`;

      const versionStamp = isUpdate
        ? new Date(announcement.updated_at || Date.now()).getTime()
        : "publish";

      const inputs = recipients.map((r) => ({
        tenantId,
        recipientId: Number(r.id),
        actorId,
        type: isUpdate ? "time_holiday:updated" : "time_holiday:published",
        category: "HOLIDAY",
        title,
        message,
        actionUrl: "/holidays",
        priority: "HIGH",
        data: {
          announcementId: announcement.id,
          holidayDate: announcement.holiday_date,
          effectiveStartTime: announcement.effective_start_time,
          scopeType: announcement.scope_type,
        },
        dedupeKey: `time_holiday:${isUpdate ? "updated" : "published"}:${announcement.id}:${versionStamp}:${r.id}`,
      }));

      const created = await notificationService.createBulkNotifications(inputs);
      return { sentCount: created.length };
    });
  },

  async processDueScheduledAnnouncements() {
    const due = await timeHolidayRepository.listDueScheduled(new Date());
    const published = [];
    for (const item of due) {
      try {
        const systemActor = { id: null, username: "scheduler", role: "superadmin" };
        const result = await db.transaction(async (tx) => {
          const [res] = await tx.execute(
            `UPDATE workforce_time_holiday_announcement
             SET status = 'published', published_at = NOW()
             WHERE id = ? AND tenant_id = ? AND status = 'scheduled'`,
            [item.id, item.tenant_id]
          );
          if (res.affectedRows === 0) return null;
          const updated = await timeHolidayRepository.get(item.tenant_id, item.id, tx);
          await auditService.log(systemActor, "TIME_HOLIDAY_AUTO_PUBLISHED", item.id, { after: updated }, null, "INFO", tx);
          return updated;
        });

        if (result) {
          realtimeService.emitToTenant(item.tenant_id, "time_holiday:updated", {
            announcementId: result.id,
            status: "published",
            action: "auto_published",
          });
          await this.dispatchPublishedNotifications(item.tenant_id, result, null);
          published.push(result);
        }
      } catch {
        // Continue processing other tenants/announcements
      }
    }
    return published;
  },
};

export default timeHolidayService;
