import { asyncHandler } from "../utils/asyncHandler.js";
import faceRecognitionService from "../services/face-recognition.service.js";
import kioskDeviceService from "../services/kiosk-device.service.js";

// --- HR / Admin Face Profile & Kiosk PIN Management ---
export const listFaceProfiles = asyncHandler(async (req, res) => {
  const profiles = await faceRecognitionService.listFaceProfiles(req.tenantId);
  res.json({ profiles });
});

export const getFaceProfile = asyncHandler(async (req, res) => {
  const profile = await faceRecognitionService.getFaceProfileMetadata(req.tenantId, req.params.userId);
  res.json({ profile });
});

export const enrollFace = asyncHandler(async (req, res) => {
  const profile = await faceRecognitionService.enrollFace(req.tenantId, req.params.userId, req.body, req.user, req.ip);
  res.status(201).json({ profile });
});

export const revokeFace = asyncHandler(async (req, res) => {
  const result = await faceRecognitionService.revokeFaceProfile(req.tenantId, req.params.userId, req.body?.reason, req.user, req.ip);
  res.json(result);
});

export const setEmployeePin = asyncHandler(async (req, res) => {
  const result = await faceRecognitionService.setEmployeeKioskPin(req.tenantId, req.params.userId, req.body?.pin, req.user, req.ip);
  res.json(result);
});

export const revokeEmployeePin = asyncHandler(async (req, res) => {
  const result = await faceRecognitionService.revokeEmployeeKioskPin(req.tenantId, req.params.userId, req.user, req.ip);
  res.json(result);
});

// --- HR / Admin Kiosk Device Management ---
export const listKiosks = asyncHandler(async (req, res) => {
  const kiosks = await kioskDeviceService.listKiosks(req.tenantId);
  res.json({ kiosks });
});

export const createKiosk = asyncHandler(async (req, res) => {
  const kiosk = await kioskDeviceService.createKiosk(req.tenantId, req.body, req.user, req.ip);
  res.status(201).json({ kiosk });
});

export const getKiosk = asyncHandler(async (req, res) => {
  const kiosk = await kioskDeviceService.getKiosk(req.tenantId, req.params.id);
  res.json({ kiosk });
});

export const updateKiosk = asyncHandler(async (req, res) => {
  const kiosk = await kioskDeviceService.updateKiosk(req.tenantId, req.params.id, req.body, req.user, req.ip);
  res.json({ kiosk });
});

export const revokeKiosk = asyncHandler(async (req, res) => {
  const kiosk = await kioskDeviceService.revokeKiosk(req.tenantId, req.params.id, req.user, req.ip);
  res.json({ kiosk });
});

export const generatePairingCode = asyncHandler(async (req, res) => {
  const pairing = await kioskDeviceService.generatePairingCode(req.tenantId, req.params.id, req.user, req.ip);
  res.json(pairing);
});

export const getKioskAudit = asyncHandler(async (req, res) => {
  const history = await kioskDeviceService.getKioskAudit(req.tenantId, req.params.id);
  res.json({ history });
});

// --- Plant Kiosk Device Endpoints ---
export const pairKiosk = asyncHandler(async (req, res) => {
  const result = await kioskDeviceService.pairKioskDevice(req.body?.pairing_code || req.body?.code, req.ip);
  res.json(result);
});

export const kioskStatus = asyncHandler(async (req, res) => {
  res.json({
    kiosk: req.kioskDevice,
    server_time: new Date().toISOString(),
  });
});

export const kioskRecognize = asyncHandler(async (req, res) => {
  const match = await faceRecognitionService.matchFace(req.tenantId, req.siteId, req.body?.descriptor, {
    modelVersion: req.body?.model_version,
    livenessVerified: req.body?.liveness_verified === true,
    faceCount: req.body?.face_count,
  });
  const confirmation = await faceRecognitionService.createPunchConfirmation(req.kioskDevice, match.employee, {
    authMethod: "face",
    faceMatchDistance: match.distance,
  });
  res.json(confirmation);
});

export const kioskVerifyPin = asyncHandler(async (req, res) => {
  const employee = await faceRecognitionService.verifyEmployeePin(
    req.tenantId,
    req.siteId,
    req.body?.employee_code,
    req.body?.pin
  );
  const confirmation = await faceRecognitionService.createPunchConfirmation(req.kioskDevice, employee, {
    authMethod: "pin",
    faceMatchDistance: null,
  });
  res.json(confirmation);
});

export const kioskConfirm = asyncHandler(async (req, res) => {
  const idempotencyKey = req.headers["x-idempotency-key"] || req.body?.idempotency_key || null;
  const result = await faceRecognitionService.confirmKioskPunch(
    req.kioskDevice,
    req.body?.transaction_id,
    idempotencyKey,
    req.file || null
  );
  res.json(result);
});

export const kioskCancel = asyncHandler(async (req, res) => {
  const result = await faceRecognitionService.cancelKioskConfirmation(req.kioskDevice, req.body?.transaction_id);
  res.json(result);
});
