import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Ban,
  Check,
  Clock,
  History,
  Megaphone,
  Pencil,
  Plus,
  Send,
  X,
} from "lucide-react";
import { useRealtime } from "../context/RealtimeContext";
import { timeHolidaysApi } from "../api/time-holidays.api";

import { companyDateTimeInputToIso, formatDateTime } from "../utils/date";

const STATUS_STYLES = {
  published: { bg: "#ecfdf3", color: "#027a48", border: "#abefc6", label: "Published" },
  scheduled: { bg: "#eff8ff", color: "#175cd3", border: "#b2ddff", label: "Scheduled" },
  draft: { bg: "#f2f4f7", color: "#344054", border: "#d0d5dd", label: "Draft" },
  cancelled: { bg: "#fef3f2", color: "#b42318", border: "#fecdca", label: "Cancelled" },
};

function formatTime12(timeStr) {
  if (!timeStr) return "--";
  const [hStr, mStr] = String(timeStr).split(":");
  const h = parseInt(hStr, 10) || 0;
  const m = parseInt(mStr, 10) || 0;
  const ampm = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${ampm}`;
}

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function TimeHolidayAnnouncementsPanel({ canManage }) {
  const [announcements, setAnnouncements] = useState([]);
  const [sites, setSites] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  // Create/Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [form, setForm] = useState({
    title: "",
    description: "",
    holiday_date: todayStr(),
    effective_start_time: "17:00",
    scope_type: "all_sites",
    site_ids: [],
    status: "published",
    scheduled_publish_at: "",
  });

  // Cancel Modal
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);

  // Audit Modal
  const [auditTarget, setAuditTarget] = useState(null);
  const [auditRows, setAuditRows] = useState([]);
  const [auditLoading, setAuditLoading] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = { limit: 100 };
      if (statusFilter) params.status = statusFilter;
      const [annRes, sitesRes] = await Promise.all([
        timeHolidaysApi.list(params),
        canManage ? timeHolidaysApi.listSites().catch(() => ({ sites: [] })) : Promise.resolve({ sites: [] }),
      ]);
      setAnnouncements(annRes.announcements || []);
      setSites(sitesRes.sites || sitesRes.data || []);
    } catch (err) {
      setError(err?.response?.data?.error || "Failed to load time-based holiday announcements.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, canManage]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useRealtime("time_holiday:updated", loadData);
  useRealtime("realtime:connected", loadData);

  const openCreate = () => {
    setEditing(null);
    setFormError("");
    setForm({
      title: "",
      description: "",
      holiday_date: todayStr(),
      effective_start_time: "17:00",
      scope_type: "all_sites",
      site_ids: [],
      status: "published",
      scheduled_publish_at: "",
    });
    setModalOpen(true);
  };

  const openEdit = (item) => {
    setEditing(item);
    setFormError("");
    setForm({
      title: item.title || "",
      description: item.description || "",
      holiday_date: String(item.holiday_date || todayStr()).slice(0, 10),
      effective_start_time: String(item.effective_start_time || "17:00").slice(0, 5),
      scope_type: item.scope_type || "all_sites",
      site_ids: item.site_ids || [],
      status: item.status || "draft",
      scheduled_publish_at: "",
    });
    setModalOpen(true);
  };

  const toggleSite = (siteId) => {
    const idNum = Number(siteId);
    if (form.scope_type === "single_site") {
      setForm((prev) => ({ ...prev, site_ids: [idNum] }));
      return;
    }
    setForm((prev) => ({
      ...prev,
      site_ids: prev.site_ids.includes(idNum)
        ? prev.site_ids.filter((id) => id !== idNum)
        : [...prev.site_ids, idNum],
    }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFormError("");
    try {
      const payload = {
        title: form.title,
        description: form.description,
        holiday_date: form.holiday_date,
        effective_start_time: form.effective_start_time,
        scope_type: form.scope_type,
        site_ids: form.scope_type === "all_sites" ? [] : form.site_ids,
      };
      if (!editing) {
        payload.status = form.status;
        if (form.status === "scheduled" && form.scheduled_publish_at) {
          payload.scheduled_publish_at = companyDateTimeInputToIso(form.scheduled_publish_at);
        }
        await timeHolidaysApi.create(payload);
      } else {
        await timeHolidaysApi.update(editing.id, payload);
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      setFormError(err?.response?.data?.error || "Could not save announcement.");
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async (item) => {
    try {
      await timeHolidaysApi.publish(item.id);
      await loadData();
    } catch (err) {
      setError(err?.response?.data?.error || "Could not publish announcement.");
    }
  };

  const handleSchedule = async (item) => {
    try {
      await timeHolidaysApi.schedule(item.id, {});
      await loadData();
    } catch (err) {
      setError(err?.response?.data?.error || "Could not schedule announcement.");
    }
  };

  const handleCancelSubmit = async (e) => {
    e.preventDefault();
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await timeHolidaysApi.cancel(cancelTarget.id, cancelReason);
      setCancelTarget(null);
      setCancelReason("");
      await loadData();
    } catch (err) {
      setError(err?.response?.data?.error || "Could not cancel announcement.");
    } finally {
      setCancelling(false);
    }
  };

  const openAudit = async (item) => {
    setAuditTarget(item);
    setAuditLoading(true);
    setAuditRows([]);
    try {
      const res = await timeHolidaysApi.auditHistory(item.id);
      setAuditRows(res.history || []);
    } catch {
      setAuditRows([]);
    } finally {
      setAuditLoading(false);
    }
  };

  return (
    <section className="holiday-calendar-card" style={{ marginTop: 20 }} aria-labelledby="time-holiday-title">
      <div className="holiday-calendar-toolbar" style={{ flexWrap: "wrap", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Megaphone size={20} color="#2457D6" />
          <div>
            <h2 id="time-holiday-title">On-Demand Time-Based Holiday Announcements</h2>
            <p>Announce early closures or partial-day holidays effective from a specific time.</p>
          </div>
        </div>
        <div className="holiday-calendar-controls" style={{ flexWrap: "wrap", gap: 8 }}>
          {canManage && (
            <select
              aria-label="Filter announcements by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              style={{ padding: "6px 10px", borderRadius: 8, border: "1px solid #d0d5dd" }}
            >
              <option value="">All Statuses</option>
              <option value="published">Published</option>
              <option value="scheduled">Scheduled</option>
              <option value="draft">Draft</option>
              <option value="cancelled">Cancelled</option>
            </select>
          )}
          {canManage && (
            <button type="button" className="holiday-button holiday-button--primary" onClick={openCreate}>
              <Plus size={16} />
              Announce Time Holiday
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="holiday-alert" role="alert" style={{ marginTop: 12 }}>
          <AlertCircle size={17} />
          <span>{error}</span>
          <button type="button" onClick={() => setError("")} aria-label="Dismiss"><X size={15} /></button>
        </div>
      )}

      {!loading && announcements.length === 0 ? (
        <div className="holiday-empty">No time-based holiday announcements found.</div>
      ) : (
        <div style={{ display: "grid", gap: 12, marginTop: 14 }}>
          {(loading ? Array.from({ length: 3 }, (_, id) => ({ id, title: "Holiday announcement", status: "published", reason: "Announcement details" })) : announcements).map((item) => {
            const st = STATUS_STYLES[item.status] || STATUS_STYLES.draft;
            return (
              <article
                key={item.id}
                inert={loading || undefined}
                aria-hidden={loading || undefined}
                data-skeleton={loading || undefined}
                style={{
                  border: "1px solid #e4e7ec",
                  borderRadius: 12,
                  padding: 14,
                  background: "#fff",
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <strong style={{ fontSize: 15, color: "#101828" }}>{item.title}</strong>
                      <span
                        style={{
                          fontSize: 12,
                          fontWeight: 600,
                          padding: "2px 8px",
                          borderRadius: 999,
                          background: st.bg,
                          color: st.color,
                          border: `1px solid ${st.border}`,
                        }}
                      >
                        {st.label}
                      </span>
                      <span
                        style={{
                          fontSize: 12,
                          fontWeight: 600,
                          padding: "2px 8px",
                          borderRadius: 999,
                          background: "#f8f9fc",
                          color: "#363f72",
                          border: "1px solid #d5d9eb",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                        }}
                      >
                        <Clock size={12} />
                        {item.holiday_date} from {formatTime12(item.effective_start_time)}
                      </span>
                    </div>
                    <p style={{ margin: "6px 0 0", color: "#475467", fontSize: 13 }}>{item.description}</p>
                  </div>

                  {canManage && (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {(item.status === "draft" || item.status === "scheduled") && (
                        <button type="button" className="holiday-button holiday-button--primary" onClick={() => handlePublish(item)} title="Publish immediately">
                          <Send size={14} /> Publish
                        </button>
                      )}
                      {item.status === "draft" && (
                        <button type="button" className="holiday-button holiday-button--secondary" onClick={() => handleSchedule(item)} title="Schedule">
                          <Clock size={14} /> Schedule
                        </button>
                      )}
                      {item.status !== "cancelled" && (
                        <button type="button" className="holiday-button holiday-button--secondary" onClick={() => openEdit(item)} title="Edit">
                          <Pencil size={14} /> Edit
                        </button>
                      )}
                      {item.status !== "cancelled" && (
                        <button type="button" className="holiday-button holiday-button--secondary" style={{ color: "#b42318" }} onClick={() => { setCancelTarget(item); setCancelReason(""); }} title="Cancel">
                          <Ban size={14} /> Cancel
                        </button>
                      )}
                      <button type="button" className="holiday-button holiday-button--secondary" onClick={() => openAudit(item)} title="Audit history">
                        <History size={14} /> History
                      </button>
                    </div>
                  )}
                </div>

                <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 12, color: "#667085" }}>
                  <span>
                    <strong>Scope:</strong>{" "}
                    {item.scope_type === "all_sites"
                      ? "Entire Company / All Sites"
                      : item.sites?.length
                      ? item.sites.map((s) => `${s.name} (${s.code})`).join(", ")
                      : item.scope_type}
                  </span>
                  <span><strong>Created by:</strong> {item.created_by_name || `#${item.created_by}`} ({formatDateTime(item.created_at)})</span>
                  {item.status === "scheduled" && item.scheduled_publish_at && (
                    <span><strong>Scheduled for:</strong> {formatDateTime(item.scheduled_publish_at)} IST</span>
                  )}
                  {item.published_at && <span><strong>Published by:</strong> {item.published_by_name || "System"} ({formatDateTime(item.published_at)})</span>}
                  {item.cancelled_at && (
                    <span style={{ color: "#b42318" }}>
                      <strong>Cancelled by:</strong> {item.cancelled_by_name || `#${item.cancelled_by}`} ({formatDateTime(item.cancelled_at)}) — {item.cancellation_reason}
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div className="holiday-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setModalOpen(false); }}>
          <section className="holiday-modal" style={{ maxHeight: "90vh", overflowY: "auto" }} role="dialog" aria-modal="true" aria-labelledby="th-modal-title">
            <header>
              <div>
                <h2 id="th-modal-title">{editing ? "Edit Time-Based Holiday" : "Announce Time-Based Holiday"}</h2>
                <p>Declare an early closure or partial-day holiday starting from a specific cutoff time.</p>
              </div>
              <button type="button" aria-label="Close dialog" onClick={() => setModalOpen(false)}><X size={19} /></button>
            </header>
            <form onSubmit={handleSave}>
              <label>
                Announcement title
                <input required maxLength={255} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g., Early Closure - Rain Alert" autoFocus />
              </label>
              <label>
                Description / reason
                <textarea required rows={3} maxLength={1000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Reason for early closure or holiday announcement" />
              </label>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <label>
                  Holiday date
                  <input required type="date" value={form.holiday_date} onChange={(e) => setForm({ ...form, holiday_date: e.target.value })} />
                </label>
                <label>
                  Holiday effective start time
                  <input required type="time" value={form.effective_start_time} onChange={(e) => setForm({ ...form, effective_start_time: e.target.value })} />
                </label>
              </div>
              <label>
                Applicable scope
                <select
                  value={form.scope_type}
                  onChange={(e) => setForm({ ...form, scope_type: e.target.value, site_ids: [] })}
                >
                  <option value="all_sites">Entire Company / All Sites</option>
                  <option value="single_site">One Specific Site</option>
                  <option value="selected_sites">Multiple Selected Sites</option>
                </select>
              </label>

              {form.scope_type !== "all_sites" && (
                <div style={{ border: "1px solid #d0d5dd", borderRadius: 8, padding: 10, maxHeight: 170, overflowY: "auto", background: "#f9fafb" }}>
                  <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8, color: "#344054" }}>
                    {form.scope_type === "single_site" ? "Select one site" : "Select one or more sites"}
                  </div>
                  {sites.length === 0 ? (
                    <div style={{ fontSize: 12, color: "#667085" }}>No active sites found.</div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      {sites.map((site) => {
                        const checked = form.site_ids.includes(Number(site.id));
                        return (
                          <label
                            key={site.id}
                            style={{
                              display: "flex",
                              flexDirection: "row",
                              alignItems: "center",
                              justifyContent: "flex-start",
                              gap: 10,
                              padding: "6px 8px",
                              borderRadius: 6,
                              margin: 0,
                              cursor: "pointer",
                              background: checked ? "#eff4ff" : "transparent",
                              color: "#101828",
                              fontSize: 13,
                              fontWeight: 500,
                            }}
                          >
                            <input
                              type={form.scope_type === "single_site" ? "radio" : "checkbox"}
                              name="th_site_select"
                              checked={checked}
                              onChange={() => toggleSite(site.id)}
                              style={{
                                width: 16,
                                height: 16,
                                minWidth: 16,
                                margin: 0,
                                padding: 0,
                                flexShrink: 0,
                                accentColor: "#2457D6",
                              }}
                            />
                            <span style={{ textAlign: "left", lineHeight: 1.3 }}>
                              {site.name} <span style={{ color: "#667085", fontWeight: 400 }}>({site.code})</span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {!editing && (
                <label>
                  Action / Initial status
                  <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                    <option value="published">Publish Immediately & Notify Employees</option>
                    <option value="scheduled">Schedule for Future Date</option>
                    <option value="draft">Save as Draft</option>
                  </select>
                </label>
              )}

              {!editing && form.status === "scheduled" && (
                <label>
                  Scheduled publish time in IST (optional)
                  <input type="datetime-local" value={form.scheduled_publish_at} onChange={(e) => setForm({ ...form, scheduled_publish_at: e.target.value })} />
                </label>
              )}

              {editing?.status === "scheduled" && editing.scheduled_publish_at && (
                <p>Scheduled publish time in IST: {formatDateTime(editing.scheduled_publish_at)}</p>
              )}

              {formError && <div className="holiday-alert" role="alert"><AlertCircle size={17} />{formError}</div>}
              <footer>
                <button className="holiday-button holiday-button--secondary" type="button" onClick={() => setModalOpen(false)}>Close</button>
                <button className="holiday-button holiday-button--primary" type="submit" disabled={saving}>
                  <Check size={16} /> {saving ? "Saving…" : editing ? "Save Changes" : "Confirm"}
                </button>
              </footer>
            </form>
          </section>
        </div>
      )}

      {cancelTarget && (
        <div className="holiday-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setCancelTarget(null); }}>
          <section className="holiday-modal" role="dialog" aria-modal="true" aria-labelledby="th-cancel-title">
            <header>
              <div>
                <h2 id="th-cancel-title">Cancel Announcement</h2>
                <p>Provide a reason for cancelling &ldquo;{cancelTarget.title}&rdquo;.</p>
              </div>
              <button type="button" aria-label="Close" onClick={() => setCancelTarget(null)}><X size={19} /></button>
            </header>
            <form onSubmit={handleCancelSubmit}>
              <label>
                Cancellation reason
                <textarea required rows={3} maxLength={1000} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Explain why this announcement is being cancelled" autoFocus />
              </label>
              <footer>
                <button className="holiday-button holiday-button--secondary" type="button" onClick={() => setCancelTarget(null)}>Back</button>
                <button className="holiday-button holiday-button--primary" style={{ background: "#b42318" }} type="submit" disabled={cancelling}>
                  {cancelling ? "Cancelling…" : "Confirm Cancellation"}
                </button>
              </footer>
            </form>
          </section>
        </div>
      )}

      {auditTarget && (
        <div className="holiday-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setAuditTarget(null); }}>
          <section className="holiday-modal" role="dialog" aria-modal="true" aria-labelledby="th-audit-title">
            <header>
              <div>
                <h2 id="th-audit-title">Audit History: {auditTarget.title}</h2>
                <p>Complete trail of creation, edits, publication, and cancellation.</p>
              </div>
              <button type="button" aria-label="Close" onClick={() => setAuditTarget(null)}><X size={19} /></button>
            </header>
            <div style={{ maxHeight: 340, overflowY: "auto", padding: "8px 0", display: "grid", gap: 8 }}>
              {!auditLoading && auditRows.length === 0 ? (
                <div className="holiday-empty">No audit records found.</div>
              ) : (
                (auditLoading ? Array.from({ length: 3 }, (_, id) => ({ id, action: "Updated", username: "Staff member" })) : auditRows).map((row) => (
                  <div key={row.id} data-skeleton={auditLoading || undefined} aria-hidden={auditLoading || undefined} style={{ border: "1px solid #e4e7ec", borderRadius: 8, padding: 10, fontSize: 12 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 600 }}>
                      <span>{row.action}</span>
                      <span>{formatDateTime(row.created_at)}</span>
                    </div>
                    <div style={{ color: "#475467", marginTop: 4 }}>
                      Actor: {row.username || "system"}
                      {row.details?.cancellation_reason ? ` · Reason: ${row.details.cancellation_reason}` : ""}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
