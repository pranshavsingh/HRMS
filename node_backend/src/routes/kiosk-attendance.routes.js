import { Router } from "express";
import { authenticateKioskDevice } from "../middleware/kioskAuth.js";
import { createKioskLimiter } from "../middleware/rateLimiter.js";
import { upload } from "../middleware/upload.js";
import { validateOptionalPhoto } from "../middleware/validation.js";
import * as c from "../controllers/face-kiosk.controller.js";

const router = Router();
const kioskLimiter = createKioskLimiter();

// Public one-time pairing exchange (protected by cryptographically random single-use pairing code)
router.post("/pair", kioskLimiter, c.pairKiosk);

// Authenticated Kiosk Device endpoints
router.use(authenticateKioskDevice);
router.use(kioskLimiter);
router.get("/status", c.kioskStatus);
router.post("/recognize", c.kioskRecognize);
router.post("/verify-pin", c.kioskVerifyPin);
router.post("/confirm", upload.single("photo"), validateOptionalPhoto, c.kioskConfirm);
router.post("/cancel", c.kioskCancel);

export default router;
