import { useEffect, useRef, useState } from "react";
import * as faceapi from "@vladmandic/face-api";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  KeyRound,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { faceKioskApi } from "../api/face-kiosk.api";
import { evaluateFaceDetections } from "../utils/faceValidation";
import { PageLoading } from "./common/PageLoading";

const MODEL_URL = "/models/face-api/";
const MODEL_VERSION = "vladmandic_face_recognition_v1";

export default function FaceEnrollmentModal({ employee, onClose, onSaved }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const [profile, setProfile] = useState(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [modelsLoaded, setModelsLoaded] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [capturing, setCapturing] = useState(false);

  // PIN management
  const [pinInput, setPinInput] = useState("");
  const [savingPin, setSavingPin] = useState(false);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await faceKioskApi.getFaceProfile(employee.id);
        if (mounted) setProfile(res.profile);
      } catch (err) {
        if (mounted) setErrorMsg(err?.response?.data?.error || "Could not load biometric profile.");
      } finally {
        if (mounted) setLoadingProfile(false);
      }
    })();
    return () => {
      mounted = false;
      stopCamera();
    };
  }, [employee.id]);

  const startCamera = async () => {
    setErrorMsg("");
    setStatusMsg("Loading biometric models...");
    try {
      if (!modelsLoaded) {
        await Promise.all([
          faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
          faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
          faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
        ]);
        setModelsLoaded(true);
      }
      setStatusMsg("Requesting camera access...");
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 50);
      setStatusMsg("Position employee's face clearly in the frame, then click Capture & Enroll.");
    } catch (err) {
      setErrorMsg(err?.message || "Camera or model initialization failed.");
      setStatusMsg("");
      stopCamera();
    }
  };

  const handleCaptureAndEnroll = async () => {
    if (!consentAccepted) {
      setErrorMsg("Employee biometric consent must be confirmed before enrollment.");
      return;
    }
    if (!videoRef.current) return;
    setCapturing(true);
    setErrorMsg("");
    setStatusMsg("Analyzing face alignment, quality, and extracting 128-d descriptor...");

    try {
      const video = videoRef.current;
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      const detections = await faceapi
        .detectAllFaces(canvas, new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 }))
        .withFaceLandmarks()
        .withFaceDescriptors();

      if (detections.length === 0) {
        setErrorMsg("No face detected. Ensure good lighting and face the camera directly.");
        return;
      }
      if (detections.length > 1) {
        setErrorMsg("Multiple faces detected. Only the employee being enrolled should be in frame.");
        return;
      }

      const det = detections[0];
      const validation = evaluateFaceDetections({
        detections,
        frameWidth: canvas.width,
        frameHeight: canvas.height,
        evalCtx: ctx,
      });
      if (!validation.ok) {
        setErrorMsg(validation.message || "Face quality check failed. Please try again.");
        return;
      }

      const descriptor = Array.from(det.descriptor);
      const res = await faceKioskApi.enrollFace(employee.id, {
        descriptor,
        model_version: MODEL_VERSION,
        consent_accepted: true,
        policy_version: "v1.0",
        quality_score: Number((det.detection.score * 100).toFixed(2)),
      });
      setProfile(res.profile);
      stopCamera();
      setStatusMsg("Face enrolled successfully.");
      onSaved?.();
    } catch (err) {
      setErrorMsg(err?.response?.data?.error || err?.message || "Enrollment failed.");
    } finally {
      setCapturing(false);
    }
  };

  const handleRevokeFace = async () => {
    setErrorMsg("");
    try {
      await faceKioskApi.revokeFace(employee.id, "Revoked by administrator");
      const res = await faceKioskApi.getFaceProfile(employee.id);
      setProfile(res.profile);
      setStatusMsg("Face profile revoked.");
      onSaved?.();
    } catch (err) {
      setErrorMsg(err?.response?.data?.error || "Could not revoke face profile.");
    }
  };

  const handleSavePin = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    if (!/^\d{4}$/.test(pinInput)) {
      setErrorMsg("Kiosk PIN must be exactly 4 digits.");
      return;
    }
    setSavingPin(true);
    try {
      await faceKioskApi.setEmployeePin(employee.id, pinInput);
      setPinInput("");
      const res = await faceKioskApi.getFaceProfile(employee.id);
      setProfile(res.profile);
      setStatusMsg("4-digit Kiosk PIN updated.");
      onSaved?.();
    } catch (err) {
      setErrorMsg(err?.response?.data?.error || "Could not set Kiosk PIN.");
    } finally {
      setSavingPin(false);
    }
  };

  const handleRevokePin = async () => {
    setErrorMsg("");
    try {
      await faceKioskApi.revokeEmployeePin(employee.id);
      const res = await faceKioskApi.getFaceProfile(employee.id);
      setProfile(res.profile);
      setStatusMsg("Kiosk PIN revoked.");
      onSaved?.();
    } catch (err) {
      setErrorMsg(err?.response?.data?.error || "Could not revoke Kiosk PIN.");
    }
  };

  const empName = `${employee.first_name || ""} ${employee.last_name || ""}`.trim() || employee.username;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl border border-slate-200 space-y-5">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck size={20} className="text-cyan-600" />
              Kiosk Biometrics & PIN — {empName}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Employee Code: <span className="font-semibold text-slate-700">{employee.username}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => { stopCamera(); onClose(); }}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X size={18} />
          </button>
        </div>

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
            <AlertCircle size={16} className="shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}
        {statusMsg && (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
            <CheckCircle2 size={16} className="shrink-0 mt-0.5" />
            <span>{statusMsg}</span>
          </div>
        )}

        {(
          <PageLoading loading={loadingProfile}><div className="contents" inert={loadingProfile || undefined} data-skeleton={loadingProfile || undefined}>
            {/* Status Summary */}
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Face Enrollment</div>
                <div className="mt-1 flex items-center justify-between">
                  <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${profile?.face_enrolled ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-700"}`}>
                    {profile?.face_enrolled ? "Enrolled" : "Not Enrolled"}
                  </span>
                  {profile?.face_enrolled ? (
                    <button type="button" onClick={handleRevokeFace} className="text-xs text-rose-600 hover:underline flex items-center gap-1">
                      <Trash2 size={12} /> Revoke
                    </button>
                  ) : null}
                </div>
                {profile?.enrolled_at && (
                  <div className="mt-1 text-[11px] text-slate-500">
                    Consent: {profile.consent_status} ({profile.policy_version})
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Fallback Kiosk PIN</div>
                <div className="mt-1 flex items-center justify-between">
                  <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${profile?.pin_configured ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-700"}`}>
                    {profile?.pin_configured ? "Configured" : "Not Set"}
                  </span>
                  {profile?.pin_configured ? (
                    <button type="button" onClick={handleRevokePin} className="text-xs text-rose-600 hover:underline flex items-center gap-1">
                      <Trash2 size={12} /> Revoke
                    </button>
                  ) : null}
                </div>
              </div>
            </div>

            {/* Face Enrollment Section */}
            <div className="rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="text-sm font-bold text-slate-800">
                {profile?.face_enrolled ? "Re-Enroll Face Descriptor" : "Enroll Face Descriptor"}
              </div>
              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentAccepted}
                  onChange={(e) => setConsentAccepted(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-cyan-600"
                />
                <span>
                  I confirm that the employee has given explicit biometric consent (Policy v1.0) for storing an encrypted 128-d face descriptor for plant kiosk attendance. No raw enrollment photo is retained.
                </span>
              </label>

              {cameraActive ? (
                <div className="space-y-3">
                  <div className="overflow-hidden rounded-xl bg-black aspect-video max-h-64 flex items-center justify-center">
                    <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-cover scale-x-[-1]" />
                  </div>
                  <div className="flex gap-2 justify-end">
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Stop Camera
                    </button>
                    <button
                      type="button"
                      onClick={handleCaptureAndEnroll}
                      disabled={capturing || !consentAccepted}
                      className="rounded-xl bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-700 disabled:opacity-50"
                    >
                      {capturing ? "Enrolling..." : "Capture & Enroll"}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={startCamera}
                  className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Camera size={15} /> Start Camera for Enrollment
                </button>
              )}
            </div>

            {/* 4-Digit Kiosk PIN Section */}
            <form onSubmit={handleSavePin} className="rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="text-sm font-bold text-slate-800 flex items-center gap-2">
                <KeyRound size={16} className="text-slate-600" />
                Set / Reset 4-Digit Kiosk PIN Fallback
              </div>
              <div className="flex gap-2">
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  pattern="\d{4}"
                  placeholder="Enter 4-digit PIN"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value.replace(/\D/g, "").slice(0, 4))}
                  className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-cyan-500"
                />
                <button
                  type="submit"
                  disabled={savingPin || pinInput.length !== 4}
                  className="rounded-xl bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-700 disabled:opacity-50"
                >
                  {savingPin ? "Saving..." : "Save PIN"}
                </button>
              </div>
            </form>
          </div></PageLoading>
        )}
      </div>
    </div>
  );
}
