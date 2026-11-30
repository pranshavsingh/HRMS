import { Router } from "express";
import { authenticate, authorize } from "../middleware/auth.js";
import { attachTenantContext } from "../utils/tenant.js";
import * as c from "../controllers/face-kiosk.controller.js";

const router = Router();
const KIOSK_MANAGERS = ["hr", "admin", "superadmin"];

router.use(authenticate);
router.use(attachTenantContext);
router.use(authorize(KIOSK_MANAGERS));

router.get("/", c.listKiosks);
router.post("/", c.createKiosk);
router.get("/:id", c.getKiosk);
router.patch("/:id", c.updateKiosk);
router.post("/:id/revoke", c.revokeKiosk);
router.post("/:id/pairing-code", c.generatePairingCode);
router.get("/:id/audit", c.getKioskAudit);

export default router;
