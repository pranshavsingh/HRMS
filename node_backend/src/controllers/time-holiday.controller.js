import { asyncHandler } from "../utils/asyncHandler.js";
import timeHolidayService from "../services/time-holiday.service.js";

export const list = asyncHandler(async (req, res) => {
  const announcements = await timeHolidayService.list(req.tenantId, req.query, req.user);
  res.json({ announcements });
});

export const get = asyncHandler(async (req, res) => {
  const announcement = await timeHolidayService.get(req.tenantId, req.params.id, req.user);
  res.json({ announcement });
});

export const create = asyncHandler(async (req, res) => {
  const announcement = await timeHolidayService.create(req.tenantId, req.body, req.user, req.ip);
  res.status(201).json({ announcement });
});

export const update = asyncHandler(async (req, res) => {
  const announcement = await timeHolidayService.update(req.tenantId, req.params.id, req.body, req.user, req.ip);
  res.json({ announcement });
});

export const publish = asyncHandler(async (req, res) => {
  const announcement = await timeHolidayService.publish(req.tenantId, req.params.id, req.user, req.ip);
  res.json({ announcement });
});

export const schedule = asyncHandler(async (req, res) => {
  const announcement = await timeHolidayService.schedule(req.tenantId, req.params.id, req.body, req.user, req.ip);
  res.json({ announcement });
});

export const cancel = asyncHandler(async (req, res) => {
  const announcement = await timeHolidayService.cancel(
    req.tenantId,
    req.params.id,
    req.body?.cancellation_reason ?? req.body?.reason,
    req.user,
    req.ip
  );
  res.json({ announcement });
});

export const auditHistory = asyncHandler(async (req, res) => {
  const history = await timeHolidayService.getAuditHistory(req.tenantId, req.params.id);
  res.json({ history });
});
