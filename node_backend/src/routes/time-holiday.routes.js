import { Router } from "express";
import { authenticate, authorize } from "../middleware/auth.js";
import { attachTenantContext } from "../utils/tenant.js";
import * as controller from "../controllers/time-holiday.controller.js";

const router = Router();
const HOLIDAY_MANAGERS = ["hr", "admin", "superadmin"];

router.use(authenticate);
router.use(attachTenantContext);

router.get("/", controller.list);
router.get("/:id", controller.get);
router.get("/:id/audit", authorize(HOLIDAY_MANAGERS), controller.auditHistory);
router.post("/", authorize(HOLIDAY_MANAGERS), controller.create);
router.patch("/:id", authorize(HOLIDAY_MANAGERS), controller.update);
router.post("/:id/publish", authorize(HOLIDAY_MANAGERS), controller.publish);
router.post("/:id/schedule", authorize(HOLIDAY_MANAGERS), controller.schedule);
router.post("/:id/cancel", authorize(HOLIDAY_MANAGERS), controller.cancel);

export default router;
