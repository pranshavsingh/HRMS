import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  AlertCircle,
  CheckCircle2,
  History,
  MonitorSmartphone,
  Plus,
  QrCode,
  RefreshCw,
  ShieldOff,
  X,
} from "lucide-react";
import { faceKioskApi } from "../api/face-kiosk.api";
import { formatDateTime, formatTime } from "../utils/date";
import { LoadingRows } from "./common/PageLoading";

export default function KioskManagementPanel({ sites = [], canManage = false }) {
  const [kiosks, setKiosks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deviceName, setDeviceName] = useState("");
  const [siteId, setSiteId] = useState("");
  const [creating, setCreating] = useState(false);

  // Pairing QR Modal
  const [pairingInfo, setPairingInfo] = useState(null);
  const [qrDataUrl, setQrDataUrl] = useState("");

  // Audit Modal
  const [auditTarget, setAuditTarget] = useState(null);
  const [auditRows, setAuditRows] = useState([]);

  const loadKiosks = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await faceKioskApi.listKiosks();
      setKiosks(res.kiosks || []);
    } catch (err) {
      setError(err?.response?.data?.error || "Failed to load plant kiosks.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadKiosks();
  }, [loadKiosks]);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!siteId || !deviceName.trim()) return;
    setCreating(true);
    setError("");
    try {
      await faceKioskApi.createKiosk({ site_id: Number(siteId), device_name: deviceName.trim() });
      setDeviceName("");
      setSiteId("");
      await loadKiosks();
    } catch (err) {
      setError(err?.response?.data?.error || "Could not create kiosk.");
    } finally {
      setCreating(false);
    }
  };

  const handleGenerateQR = async (kiosk) => {
    setError("");
    try {
      const res = await faceKioskApi.generatePairingCode(kiosk.id);
      const dataUrl = await QRCode.toDataURL(res.qr_payload, { width: 220, margin: 2 });
      setQrDataUrl(dataUrl);
      setPairingInfo({ ...res, device_name: kiosk.device_name, site_name: kiosk.site_name });
    } catch (err) {
      setError(err?.response?.data?.error || "Could not generate pairing QR.");
    }
  };

  const handleToggleActive = async (kiosk) => {
    try {
      await faceKioskApi.updateKiosk(kiosk.id, { is_active: !kiosk.is_active });
      await loadKiosks();
    } catch (err) {
      setError(err?.response?.data?.error || "Could not update kiosk status.");
    }
  };

  const handleRevoke = async (kiosk) => {
    try {
      await faceKioskApi.revokeKiosk(kiosk.id);
      await loadKiosks();
    } catch (err) {
      setError(err?.response?.data?.error || "Could not revoke kiosk.");
    }
  };

  const openAudit = async (kiosk) => {
    setAuditTarget(kiosk);
    try {
      const res = await faceKioskApi.getKioskAudit(kiosk.id);
      setAuditRows(res.history || []);
    } catch {
      setAuditRows([]);
    }
  };

  return (
    <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-50 text-cyan-700">
            <MonitorSmartphone size={20} />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">Plant Attendance Kiosks</h2>
            <p className="text-xs text-slate-500">
              Register shared plant mobile devices, generate one-time QR pairing codes, and manage device credentials.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={loadKiosks}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {canManage && (
        <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl bg-slate-50 p-4 border border-slate-200">
          <select
            required
            value={siteId}
            onChange={(e) => setSiteId(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800"
          >
            <option value="">Select Plant / Site</option>
            {sites.filter((s) => s.is_active).map((s) => (
              <option key={s.id} value={s.id}>{s.name} ({s.code})</option>
            ))}
          </select>
          <input
            required
            maxLength={150}
            value={deviceName}
            onChange={(e) => setDeviceName(e.target.value)}
            placeholder="Kiosk Name (e.g., Gate 1 Tablet)"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800"
          />
          <button
            type="submit"
            disabled={creating}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-700 disabled:opacity-50"
          >
            <Plus size={15} /> {creating ? "Creating..." : "Register Plant Kiosk"}
          </button>
        </form>
      )}

      {!loading && kiosks.length === 0 ? (
        <div className="py-6 text-center text-xs text-slate-500">No plant kiosks registered yet.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-4 font-semibold">Device</th>
                <th className="py-2 pr-4 font-semibold">Plant / Site</th>
                <th className="py-2 pr-4 font-semibold">Status</th>
                <th className="py-2 pr-4 font-semibold">Last Seen</th>
                <th className="py-2 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100"><LoadingRows loading={loading} columns={5} cellClassName="py-3 pr-4">
              {kiosks.map((k) => (
                <tr key={k.id}>
                  <td className="py-3 pr-4 font-semibold text-slate-900">{k.device_name}</td>
                  <td className="py-3 pr-4 text-slate-700">{k.site_name} ({k.site_code})</td>
                  <td className="py-3 pr-4">
                    <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${k.revoked_at ? "bg-rose-100 text-rose-700" : k.is_active ? (k.is_paired ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-800") : "bg-slate-200 text-slate-700"}`}>
                      {k.revoked_at ? "Revoked" : !k.is_active ? "Inactive" : k.is_paired ? "Paired & Active" : "Awaiting Pairing"}
                    </span>
                  </td>
                  <td className="py-3 pr-4 text-slate-500">
                    {k.last_seen_at ? formatDateTime(k.last_seen_at) : "Never"}
                  </td>
                  <td className="py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {canManage && k.is_active && !k.revoked_at && (
                        <button
                          type="button"
                          onClick={() => handleGenerateQR(k)}
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                        >
                          <QrCode size={13} /> Pair QR
                        </button>
                      )}
                      {canManage && !k.revoked_at && (
                        <button
                          type="button"
                          onClick={() => handleToggleActive(k)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          {k.is_active ? "Deactivate" : "Activate"}
                        </button>
                      )}
                      {canManage && !k.revoked_at && (
                        <button
                          type="button"
                          onClick={() => handleRevoke(k)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                        >
                          <ShieldOff size={12} /> Revoke
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openAudit(k)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                      >
                        <History size={12} /> Audit
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </LoadingRows></tbody>
          </table>
        </div>
      )}

      {pairingInfo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl space-y-4 text-center">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">One-Time Kiosk Pairing QR</h3>
              <button type="button" onClick={() => setPairingInfo(null)}><X size={18} /></button>
            </div>
            <p className="text-xs text-slate-600">
              Scan this QR code on <strong>{pairingInfo.device_name}</strong> ({pairingInfo.site_name}). Expires at {formatTime(pairingInfo.expires_at)}.
            </p>
            {qrDataUrl && <img src={qrDataUrl} alt="Kiosk Pairing QR" className="mx-auto rounded-xl border border-slate-200" />}
            <div className="rounded-lg bg-slate-100 p-2 text-[11px] font-mono break-all text-slate-700">
              {pairingInfo.pairing_code}
            </div>
            <div className="flex items-center justify-center gap-1.5 text-[11px] text-emerald-700 font-medium">
              <CheckCircle2 size={14} /> Single-use code. Invalidated immediately after pairing.
            </div>
          </div>
        </div>
      )}

      {auditTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Audit Trail — {auditTarget.device_name}</h3>
              <button type="button" onClick={() => setAuditTarget(null)}><X size={18} /></button>
            </div>
            <div className="max-h-72 overflow-y-auto space-y-2">
              {auditRows.length === 0 ? (
                <div className="text-xs text-slate-500 py-4 text-center">No audit entries found.</div>
              ) : (
                auditRows.map((row) => (
                  <div key={row.id} className="rounded-lg border border-slate-200 p-2.5 text-xs">
                    <div className="flex justify-between font-semibold text-slate-800">
                      <span>{row.action}</span>
                      <span>{formatDateTime(row.created_at)}</span>
                    </div>
                    <div className="text-slate-500 mt-0.5">Actor: {row.username || "system"}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
