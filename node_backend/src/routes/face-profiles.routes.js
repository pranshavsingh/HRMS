import { Router } from "express";
import { authenticate, authorize } from "../middleware/auth.js";
import { attachTenantContext } from "../utils/tenant.js";
import * as c from "../controllers/face-kiosk.controller.js";

const router = Router();
const BIOMETRIC_MANAGERS = ["hr", "admin", "superadmin"];

router.use(authenticate);
router.use(attachTenantContext);
router.use(authorize(BIOMETRIC_MANAGERS));

router.get("/", c.listFaceProfiles);
router.get("/:userId", c.getFaceProfile);
router.post("/:userId", c.enrollFace);
router.delete("/:userId", c.revokeFace);
router.post("/:userId/pin", c.setEmployeePin);
router.delete("/:userId/pin", c.revokeEmployeePin);

export default router;
