import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { CameraView, useCameraPermissions } from "expo-camera";
import { WebView } from "react-native-webview";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Clock,
  KeyRound,
  Lock,
  LogOut,
  QrCode,
  Wifi,
  WifiOff,
  X,
} from "lucide-react-native";
import api from "../services/api";

export const KIOSK_TOKEN_KEY = "hrms_kiosk_device_token";
export const KIOSK_INFO_KEY = "hrms_kiosk_device_info";
const MODEL_VERSION = "vladmandic_face_recognition_v1";

const KIOSK_CAMERA_HTML = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #000; overflow: hidden; }
    video { width: 100%; height: 100%; object-fit: cover; transform: scaleX(-1); }
  </style>
  <script src="https://cdn.jsdelivr.net/npm/@vladmandic/face-api/dist/face-api.js" onerror="this.onerror=null;this.src='https://unpkg.com/@vladmandic/face-api/dist/face-api.js';"></script>
</head>
<body>
  <video id="webcam" autoplay playsinline muted></video>
  <script>
    const video = document.getElementById('webcam');
    let streamRef = null;
    let timer = null;
    let prevNose = null;
    let motionFrames = 0;
    let captured = false;

    function stopStream() {
      if (timer) { clearInterval(timer); timer = null; }
      if (streamRef) {
        streamRef.getTracks().forEach((t) => t.stop());
        streamRef = null;
      }
    }
    window.addEventListener('pagehide', stopStream);
    window.addEventListener('beforeunload', stopStream);

    function post(type, payload) {
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ type, ...payload }));
      }
    }

    async function init() {
      try {
        post('STATUS', { message: 'Loading face recognition models...' });
        const modelBases = [
          'https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model/',
          'https://unpkg.com/@vladmandic/face-api/model/'
        ];
        let loaded = false;
        for (const base of modelBases) {
          try {
            await Promise.all([
              faceapi.nets.tinyFaceDetector.loadFromUri(base),
              faceapi.nets.faceLandmark68Net.loadFromUri(base),
              faceapi.nets.faceRecognitionNet.loadFromUri(base)
            ]);
            loaded = true;
            break;
          } catch {}
        }
        if (!loaded) {
          post('ERROR', { message: 'Could not load biometric models.' });
          return;
        }
        streamRef = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
        video.srcObject = streamRef;
        await video.play();
        post('STATUS', { message: 'Look directly at the camera and blink or move slightly...' });

        timer = setInterval(async () => {
          if (captured || video.readyState < 2) return;
          try {
            const dets = await faceapi
              .detectAllFaces(video, new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.55 }))
              .withFaceLandmarks()
              .withFaceDescriptors();

            if (dets.length === 0) {
              prevNose = null;
              motionFrames = 0;
              post('STATUS', { message: 'No face detected. Step into the frame.' });
              return;
            }
            if (dets.length > 1) {
              prevNose = null;
              motionFrames = 0;
              post('STATUS', { message: 'Multiple faces detected. Only one person at a time.' });
              return;
            }
            const det = dets[0];
            const nose = det.landmarks.getNose()[3];
            if (prevNose) {
              const delta = Math.hypot(nose.x - prevNose.x, nose.y - prevNose.y);
              if (delta >= 1.2) motionFrames++;
            }
            prevNose = { x: nose.x, y: nose.y };

            if (motionFrames < 1) {
              post('STATUS', { message: 'Verifying liveness... please blink or move slightly.' });
              return;
            }

            captured = true;
            clearInterval(timer);
            const descriptor = Array.from(det.descriptor);
            post('DESCRIPTOR', {
              descriptor,
              face_count: 1,
              liveness_verified: true,
              model_version: '${MODEL_VERSION}'
            });
          } catch (e) {
            post('ERROR', { message: e.message || 'Face scan error' });
          }
        }, 450);
      } catch (err) {
        post('ERROR', { message: err.message || 'Camera access failed.' });
      }
    }
    init();
  </script>
</body>
</html>
`;

type ScreenMode = "loading" | "pair" | "idle" | "camera" | "pin" | "confirm" | "success";

export default function KioskScreen() {
  const router = useRouter();
  const [permission, requestPermission] = useCameraPermissions();

  const [mode, setMode] = useState<ScreenMode>("loading");
  const [kioskToken, setKioskToken] = useState<string | null>(null);
  const [kioskInfo, setKioskInfo] = useState<any>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [nowDisplay, setNowDisplay] = useState(new Date());
  const [connected, setConnected] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");

  // Pairing state
  const [scanningQR, setScanningQR] = useState(false);
  const [manualPairCode, setManualPairCode] = useState("");
  const [pairingBusy, setPairingBusy] = useState(false);
  const pairingLockRef = useRef(false);

  // Camera / Recognition state
  const [cameraStatus, setCameraStatus] = useState("Initializing camera...");
  const [recognizing, setRecognizing] = useState(false);

  // PIN Fallback state
  const [empCode, setEmpCode] = useState("");
  const [pin, setPin] = useState("");
  const [pinBusy, setPinBusy] = useState(false);

  // Confirmation state
  const [confirmation, setConfirmation] = useState<any>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [successData, setSuccessData] = useState<any>(null);
  const idempotencyKeyRef = useRef<string>("");

  // Admin Exit Modal
  const [exitModalOpen, setExitModalOpen] = useState(false);
  const [adminUser, setAdminUser] = useState("");
  const [adminPass, setAdminPass] = useState("");
  const [exitBusy, setExitBusy] = useState(false);

  // Block Android hardware back button while in Kiosk Mode
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (mode === "camera" || mode === "pin") {
        setMode("idle");
        setErrorMsg("");
        return true;
      }
      return Boolean(kioskToken);
    });
    return () => sub.remove();
  }, [mode, kioskToken]);

  // Live clock synced to server time
  useEffect(() => {
    const interval = setInterval(() => {
      setNowDisplay(new Date(Date.now() + serverOffsetMs));
    }, 1000);
    return () => clearInterval(interval);
  }, [serverOffsetMs]);

  const syncKioskStatus = useCallback(async (token: string) => {
    try {
      const res = await api.get("/v1/attendance/kiosk/status", {
        headers: { "X-Kiosk-Token": token },
      });
      setKioskInfo(res.data.kiosk);
      await SecureStore.setItemAsync(KIOSK_INFO_KEY, JSON.stringify(res.data.kiosk));
      if (res.data.server_time) {
        setServerOffsetMs(new Date(res.data.server_time).getTime() - Date.now());
      }
      setConnected(true);
      return true;
    } catch (err: any) {
      if (err?.response?.status === 401 || err?.response?.status === 403) {
        await SecureStore.deleteItemAsync(KIOSK_TOKEN_KEY);
        await SecureStore.deleteItemAsync(KIOSK_INFO_KEY);
        setKioskToken(null);
        setKioskInfo(null);
        setMode("pair");
        setErrorMsg("Kiosk credentials were revoked or deactivated.");
        return false;
      }
      setConnected(false);
      return true;
    }
  }, []);

  useEffect(() => {
    (async () => {
      const storedToken = await SecureStore.getItemAsync(KIOSK_TOKEN_KEY);
      const storedInfo = await SecureStore.getItemAsync(KIOSK_INFO_KEY);
      if (!storedToken) {
        setMode("pair");
        return;
      }
      setKioskToken(storedToken);
      if (storedInfo) {
        try { setKioskInfo(JSON.parse(storedInfo)); } catch {}
      }
      const ok = await syncKioskStatus(storedToken);
      if (ok) setMode("idle");
    })();
  }, [syncKioskStatus]);

  useEffect(() => {
    if (!kioskToken) return;
    const heartbeat = setInterval(() => {
      void syncKioskStatus(kioskToken);
    }, 60000);
    return () => clearInterval(heartbeat);
  }, [kioskToken, syncKioskStatus]);

  const completePairing = async (rawCode: string) => {
    if (pairingLockRef.current) return;
    pairingLockRef.current = true;

    let code = rawCode.trim();
    if (code.startsWith("{")) {
      try {
        const parsed = JSON.parse(code);
        if (parsed.code) code = parsed.code;
      } catch {}
    }
    if (!code) {
      pairingLockRef.current = false;
      setErrorMsg("Invalid pairing code.");
      return;
    }
    setScanningQR(false);
    setPairingBusy(true);
    setErrorMsg("");
    try {
      const res = await api.post("/v1/attendance/kiosk/pair", { pairing_code: code });
      await SecureStore.setItemAsync(KIOSK_TOKEN_KEY, res.data.device_token);
      await SecureStore.setItemAsync(KIOSK_INFO_KEY, JSON.stringify(res.data.kiosk));
      setKioskToken(res.data.device_token);
      setKioskInfo(res.data.kiosk);
      setManualPairCode("");
      setMode("idle");
    } catch (err: any) {
      const status = err?.response?.status;
      if (status === 404) {
        setErrorMsg("Kiosk pairing endpoint not found (404). Please restart the backend server and run db:migrate.");
      } else {
        setErrorMsg(err?.response?.data?.error || err?.message || "Pairing failed. Check code and try again.");
      }
    } finally {
      setPairingBusy(false);
      pairingLockRef.current = false;
    }
  };

  const openCameraScan = async () => {
    setErrorMsg("");
    if (!permission?.granted) {
      const res = await requestPermission();
      if (!res.granted) {
        Alert.alert("Camera Permission", "Camera access is required for face recognition.");
        return;
      }
    }
    setCameraStatus("Starting camera...");
    setMode("camera");
  };

  const handleWebViewMessage = async (event: any) => {
    if (recognizing || !kioskToken) return;
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg.type === "STATUS") {
        setCameraStatus(msg.message);
      } else if (msg.type === "ERROR") {
        setErrorMsg(msg.message);
        setMode("idle");
      } else if (msg.type === "DESCRIPTOR") {
        setRecognizing(true);
        setCameraStatus("Matching face...");
        try {
          const res = await api.post(
            "/v1/attendance/kiosk/recognize",
            {
              descriptor: msg.descriptor,
              model_version: msg.model_version,
              face_count: msg.face_count,
              liveness_verified: msg.liveness_verified,
            },
            { headers: { "X-Kiosk-Token": kioskToken } }
          );
          idempotencyKeyRef.current = `${res.data.transaction_id}-${Date.now()}`;
          setConfirmation(res.data);
          setMode("confirm");
        } catch (err: any) {
          setErrorMsg(err?.response?.data?.error || "Face not recognized. Please adjust your position or use Employee Code + PIN.");
          setMode("idle");
        } finally {
          setRecognizing(false);
        }
      }
    } catch {}
  };

  const handlePinVerify = async () => {
    if (!kioskToken || !empCode.trim() || pin.length !== 4) {
      setErrorMsg("Enter Employee Code and 4-digit PIN.");
      return;
    }
    setPinBusy(true);
    setErrorMsg("");
    try {
      const res = await api.post(
        "/v1/attendance/kiosk/verify-pin",
        { employee_code: empCode.trim(), pin },
        { headers: { "X-Kiosk-Token": kioskToken } }
      );
      idempotencyKeyRef.current = `${res.data.transaction_id}-${Date.now()}`;
      setConfirmation(res.data);
      setEmpCode("");
      setPin("");
      setMode("confirm");
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Invalid employee code or PIN.");
    } finally {
      setPinBusy(false);
    }
  };

  const handleConfirmPunch = async () => {
    if (!kioskToken || !confirmation) return;
    setConfirmBusy(true);
    setErrorMsg("");
    try {
      const res = await api.post(
        "/v1/attendance/kiosk/confirm",
        {
          transaction_id: confirmation.transaction_id,
          idempotency_key: idempotencyKeyRef.current,
        },
        {
          headers: {
            "X-Kiosk-Token": kioskToken,
            "X-Idempotency-Key": idempotencyKeyRef.current,
          },
        }
      );
      setSuccessData({
        employeeName: confirmation.employee?.name,
        action: res.data.action === "punch_out" ? "PUNCHED OUT" : "PUNCHED IN",
        serverTime: res.data.server_time || new Date().toISOString(),
      });
      setConfirmation(null);
      setMode("success");
      setTimeout(() => {
        setSuccessData(null);
        setMode("idle");
      }, 3500);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Could not confirm punch. Please scan again.");
      setConfirmation(null);
      setMode("idle");
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleCancelConfirmation = async () => {
    if (kioskToken && confirmation?.transaction_id) {
      void api.post(
        "/v1/attendance/kiosk/cancel",
        { transaction_id: confirmation.transaction_id },
        { headers: { "X-Kiosk-Token": kioskToken } }
      ).catch(() => {});
    }
    setConfirmation(null);
    setMode("idle");
  };

  const handleAdminExit = async () => {
    if (!adminUser.trim() || !adminPass) return;
    setExitBusy(true);
    try {
      const res = await api.post("/v1/auth/login/", {
        username: adminUser.trim(),
        password: adminPass,
      });
      const role = String(res.data?.user?.role || res.data?.role || "").toLowerCase();
      if (!["hr", "admin", "superadmin"].includes(role)) {
        Alert.alert("Unauthorized", "Only HR, Admin, or Super Admin can exit Kiosk Mode.");
        return;
      }
      await SecureStore.deleteItemAsync(KIOSK_TOKEN_KEY);
      await SecureStore.deleteItemAsync(KIOSK_INFO_KEY);
      setKioskToken(null);
      setKioskInfo(null);
      setExitModalOpen(false);
      setAdminUser("");
      setAdminPass("");
      router.replace("/");
    } catch (err: any) {
      Alert.alert("Verification Failed", err?.response?.data?.error || "Invalid administrator credentials.");
    } finally {
      setExitBusy(false);
    }
  };

  if (mode === "loading") {
    return (
      <SafeAreaView style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#2457D6" />
      </SafeAreaView>
    );
  }

  if (mode === "pair") {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.card}>
          <QrCode size={40} color="#2457D6" />
          <Text style={styles.title}>Plant Kiosk Pairing</Text>
          <Text style={styles.subtitle}>
            Scan the one-time QR code generated by HR/Admin in Site Management, or enter the pairing code manually.
          </Text>
          {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}

          {scanningQR ? (
            <View style={styles.qrBox}>
              <CameraView
                style={StyleSheet.absoluteFill}
                barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                onBarcodeScanned={({ data }) => {
                  if (!pairingLockRef.current && data) void completePairing(data);
                }}
              />
              <TouchableOpacity style={styles.cancelScanBtn} onPress={() => setScanningQR(false)}>
                <Text style={styles.cancelScanText}>Cancel Scan</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={async () => {
                if (!permission?.granted) await requestPermission();
                setScanningQR(true);
              }}
            >
              <QrCode size={18} color="#fff" />
              <Text style={styles.primaryBtnText}>Scan Pairing QR Code</Text>
            </TouchableOpacity>
          )}

          <TextInput
            style={styles.input}
            placeholder="Or paste pairing code..."
            value={manualPairCode}
            onChangeText={setManualPairCode}
            autoCapitalize="none"
          />
          <TouchableOpacity
            style={[styles.secondaryBtn, pairingBusy && { opacity: 0.6 }]}
            disabled={pairingBusy || !manualPairCode.trim()}
            onPress={() => completePairing(manualPairCode)}
          >
            <Text style={styles.secondaryBtnText}>{pairingBusy ? "Pairing..." : "Pair with Code"}</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.linkBtn} onPress={() => router.replace("/")}>
            <Text style={styles.linkBtnText}>Back to Employee Login</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (mode === "camera") {
    return (
      <SafeAreaView style={styles.cameraScreen}>
        <WebView
          source={{ html: KIOSK_CAMERA_HTML, baseUrl: "https://localhost" }}
          style={{ flex: 1, backgroundColor: "#000" }}
          mediaPlaybackRequiresUserAction={false}
          allowsInlineMediaPlayback
          javaScriptEnabled
          originWhitelist={["*"]}
          onPermissionRequest={(event: any) => {
            event.grant(event.resources);
          }}
          onMessage={handleWebViewMessage}
        />
        <View style={styles.cameraOverlay}>
          <Text style={styles.cameraStatusText}>{cameraStatus}</Text>
          <TouchableOpacity style={styles.cancelScanBtn} onPress={() => setMode("idle")}>
            <X size={18} color="#fff" />
            <Text style={styles.cancelScanText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (mode === "pin") {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.card}>
          <KeyRound size={36} color="#2457D6" />
          <Text style={styles.title}>Employee Code + PIN</Text>
          <Text style={styles.subtitle}>{kioskInfo?.site_name || "Plant Kiosk"}</Text>
          {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}
          <TextInput
            style={styles.input}
            placeholder="Employee Code (e.g. emp1)"
            value={empCode}
            onChangeText={setEmpCode}
            autoCapitalize="none"
          />
          <TextInput
            style={styles.input}
            placeholder="4-Digit Kiosk PIN"
            value={pin}
            onChangeText={(t) => setPin(t.replace(/\D/g, "").slice(0, 4))}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={4}
          />
          <TouchableOpacity
            style={[styles.primaryBtn, pinBusy && { opacity: 0.6 }]}
            disabled={pinBusy}
            onPress={handlePinVerify}
          >
            <Text style={styles.primaryBtnText}>{pinBusy ? "Verifying..." : "Verify & Continue"}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.secondaryBtn} onPress={() => { setErrorMsg(""); setMode("idle"); }}>
            <Text style={styles.secondaryBtnText}>Back</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (mode === "confirm" && confirmation) {
    const isPunchOut = confirmation.detected_action === "punch_out";
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.card}>
          <Text style={[styles.actionBadge, isPunchOut ? styles.badgeOut : styles.badgeIn]}>
            {isPunchOut ? "PUNCH OUT" : "PUNCH IN"}
          </Text>
          <Text style={styles.title}>{confirmation.employee?.name}</Text>
          <Text style={styles.subtitle}>
            ID: {confirmation.employee?.employee_code} · {confirmation.employee?.site_name}
          </Text>
          <Text style={styles.timeText}>
            {new Date(confirmation.server_time).toLocaleTimeString()}
          </Text>
          <View style={{ flexDirection: "row", gap: 12, width: "100%", marginTop: 12 }}>
            <TouchableOpacity style={[styles.secondaryBtn, { flex: 1 }]} onPress={handleCancelConfirmation}>
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.primaryBtn, { flex: 1, backgroundColor: isPunchOut ? "#D97706" : "#059669" }, confirmBusy && { opacity: 0.6 }]}
              disabled={confirmBusy}
              onPress={handleConfirmPunch}
            >
              <Text style={styles.primaryBtnText}>{confirmBusy ? "Saving..." : "Confirm"}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  if (mode === "success" && successData) {
    return (
      <SafeAreaView style={[styles.centerContainer, { backgroundColor: "#ECFDF3" }]}>
        <CheckCircle2 size={72} color="#027A48" />
        <Text style={[styles.title, { color: "#027A48", marginTop: 16 }]}>{successData.action}</Text>
        <Text style={styles.subtitle}>{successData.employeeName}</Text>
        <Text style={styles.timeText}>{new Date(successData.serverTime).toLocaleTimeString()}</Text>
      </SafeAreaView>
    );
  }

  // Idle Kiosk Screen
  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.companyLabel}>{kioskInfo?.tenant_name || "HRMS Plant Kiosk"}</Text>
          <Text style={styles.siteLabel}>{kioskInfo?.site_name || "Assigned Site"}</Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          {connected ? <Wifi size={18} color="#059669" /> : <WifiOff size={18} color="#E11D48" />}
          <TouchableOpacity onPress={() => setExitModalOpen(true)} style={styles.exitIconBtn}>
            <Lock size={16} color="#475467" />
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.idleCenter}>
        <Clock size={32} color="#2457D6" />
        <Text style={styles.clockBig}>{nowDisplay.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</Text>
        <Text style={styles.dateSub}>{nowDisplay.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</Text>

        {errorMsg ? (
          <View style={styles.errorBanner}>
            <AlertCircle size={16} color="#B42318" />
            <Text style={styles.errorText}>{errorMsg}</Text>
          </View>
        ) : null}

        <TouchableOpacity style={styles.startCamBtn} onPress={openCameraScan}>
          <Camera size={26} color="#fff" />
          <Text style={styles.startCamText}>Start Camera</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.pinFallbackBtn} onPress={() => { setErrorMsg(""); setMode("pin"); }}>
          <KeyRound size={18} color="#2457D6" />
          <Text style={styles.pinFallbackText}>Use Employee Code + PIN</Text>
        </TouchableOpacity>
      </View>

      <Modal visible={exitModalOpen} transparent animationType="fade">
        <View style={styles.modalBg}>
          <View style={styles.card}>
            <LogOut size={28} color="#344054" />
            <Text style={styles.title}>Administrator Exit</Text>
            <Text style={styles.subtitle}>Verify HR/Admin credentials to exit Kiosk Mode.</Text>
            <TextInput style={styles.input} placeholder="Admin Username" value={adminUser} onChangeText={setAdminUser} autoCapitalize="none" />
            <TextInput style={styles.input} placeholder="Password" value={adminPass} onChangeText={setAdminPass} secureTextEntry />
            <View style={{ flexDirection: "row", gap: 10, width: "100%" }}>
              <TouchableOpacity style={[styles.secondaryBtn, { flex: 1 }]} onPress={() => setExitModalOpen(false)}>
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.primaryBtn, { flex: 1 }]} disabled={exitBusy} onPress={handleAdminExit}>
                <Text style={styles.primaryBtnText}>{exitBusy ? "Checking..." : "Exit Kiosk"}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#F6F8FC", padding: 20, justifyContent: "space-between" },
  centerContainer: { flex: 1, backgroundColor: "#F6F8FC", justifyContent: "center", alignItems: "center", padding: 24 },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  companyLabel: { fontSize: 13, fontWeight: "600", color: "#667085" },
  siteLabel: { fontSize: 20, fontWeight: "800", color: "#152238" },
  exitIconBtn: { padding: 8, borderRadius: 10, backgroundColor: "#E5EAF2" },
  idleCenter: { flex: 1, justifyContent: "center", alignItems: "center", gap: 12 },
  clockBig: { fontSize: 44, fontWeight: "800", color: "#152238" },
  dateSub: { fontSize: 14, color: "#68758A", marginBottom: 16 },
  startCamBtn: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#2457D6", paddingVertical: 18, paddingHorizontal: 36, borderRadius: 20, elevation: 3 },
  startCamText: { color: "#fff", fontSize: 20, fontWeight: "800" },
  pinFallbackBtn: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 12, paddingVertical: 12, paddingHorizontal: 20, borderRadius: 14, backgroundColor: "#EAF0FF" },
  pinFallbackText: { color: "#2457D6", fontSize: 14, fontWeight: "700" },
  card: { width: "100%", backgroundColor: "#fff", borderRadius: 20, padding: 22, alignItems: "center", gap: 12, borderWidth: 1, borderColor: "#E5EAF2" },
  title: { fontSize: 20, fontWeight: "800", color: "#152238", textAlign: "center" },
  subtitle: { fontSize: 13, color: "#68758A", textAlign: "center" },
  timeText: { fontSize: 18, fontWeight: "700", color: "#2457D6" },
  input: { width: "100%", borderWidth: 1, borderColor: "#D0D5DD", borderRadius: 12, padding: 12, fontSize: 14, backgroundColor: "#fff" },
  primaryBtn: { width: "100%", flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 8, backgroundColor: "#2457D6", padding: 14, borderRadius: 14 },
  primaryBtnText: { color: "#fff", fontWeight: "700", fontSize: 15 },
  secondaryBtn: { width: "100%", alignItems: "center", justifyContent: "center", padding: 14, borderRadius: 14, backgroundColor: "#F2F4F7" },
  secondaryBtnText: { color: "#344054", fontWeight: "700", fontSize: 14 },
  linkBtn: { marginTop: 4, padding: 8 },
  linkBtnText: { color: "#2457D6", fontSize: 13, fontWeight: "600" },
  errorBanner: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#FEF3F2", padding: 10, borderRadius: 12, borderWidth: 1, borderColor: "#FECDCA", maxWidth: "95%" },
  errorText: { color: "#B42318", fontSize: 13, fontWeight: "600", textAlign: "center" },
  qrBox: { width: "100%", height: 240, borderRadius: 16, overflow: "hidden", justifyContent: "flex-end", padding: 12 },
  cameraScreen: { flex: 1, backgroundColor: "#000" },
  cameraOverlay: { position: "absolute", bottom: 28, left: 20, right: 20, alignItems: "center", gap: 12 },
  cameraStatusText: { color: "#fff", backgroundColor: "rgba(0,0,0,0.65)", paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12, fontSize: 14, fontWeight: "600", textAlign: "center" },
  cancelScanBtn: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "rgba(225,29,72,0.9)", paddingHorizontal: 18, paddingVertical: 10, borderRadius: 12 },
  cancelScanText: { color: "#fff", fontWeight: "700", fontSize: 14 },
  actionBadge: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 999, fontSize: 13, fontWeight: "800", overflow: "hidden" },
  badgeIn: { backgroundColor: "#ECFDF3", color: "#027A48" },
  badgeOut: { backgroundColor: "#FEF3C7", color: "#B45309" },
  modalBg: { flex: 1, backgroundColor: "rgba(15,23,42,0.55)", justifyContent: "center", padding: 20 },
});
