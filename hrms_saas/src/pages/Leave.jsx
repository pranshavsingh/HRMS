import PageError from "../components/common/PageError";
import { LoadingValue } from "../components/common/PageLoading";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarCheck2,
  Clock3,
  FileText,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import Layout from "../components/layout/Layout";

import Pagination from "../components/common/Pagination";
import API from "../api/axios";
import { usePopup } from "../context/PopupContext";
import { useRealtime } from "../context/RealtimeContext";
import { useAuth } from "../context/AuthContext";
import CompanyLeavePolicy from "./leave/CompanyLeavePolicy";
import { getCompanyLocalDate } from "../utils/date";

const leaveTypes = [
  { value: "casual", label: "Casual Leave" },
  { value: "sick", label: "Sick Leave" },
  { value: "paid", label: "Paid Leave" },
];

const statusStyles = {
  approved: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  pending: "bg-amber-50 text-amber-700 ring-amber-200",
  rejected: "bg-rose-50 text-rose-700 ring-rose-200",
};

const normalizeDateOnly = (value) => {
  if (!value) return null;
  if (typeof value === "string") {
    return value.slice(0, 10);
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  return null;
};

const formatDate = (value) => {
  if (!value) return "--";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
};

const formatDateTime = (value) => {
  if (!value) return "--";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
};

const dayDifference = (fromDate, toDate) => {
  if (!fromDate || !toDate) return 0;

  const start = new Date(fromDate);
  const end = new Date(toDate);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return 0;
  }

  return Math.floor((end - start) / (1000 * 60 * 60 * 24)) + 1;
};

export default function Leave() {
  const { showPopup } = usePopup();
  const { role: authRole } = useAuth();
  const role = authRole || "employee";
  const showPopupRef = useRef(showPopup);
  showPopupRef.current = showPopup;
  const today = getCompanyLocalDate();
  const canManagePolicy = ["hr", "admin", "superadmin"].includes(role);
  const [activeTab, setActiveTab] = useState("leave");

  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [insufficientWarning, setInsufficientWarning] = useState(null);
  const [leaves, setLeaves] = useState([]);
  const [availableLeaveTypes, setAvailableLeaveTypes] = useState(leaveTypes);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRecords, setTotalRecords] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [leaveSummary, setLeaveSummary] = useState({
    leave_allotted: 0,
    leaves_taken: 0,
    leave_balance: 0,
    total_requests: 0,
    approved_requests: 0,
    pending_requests: 0,
    rejected_requests: 0,
  });
  const [form, setForm] = useState({
    leave_type: "casual",
    from_date: today,
    to_date: today,
    reason: "",
  });

  const fetchLeaves = useCallback(async (showLoader = true, pageToFetch = currentPage, sizeToFetch = pageSize) => {
    setPageError("");
    if (showLoader) {
      setLoading(true);
    } else {
      setRefreshing(true);
    }

    try {
      const res = await API.get("/leave/my/", {
        params: {
          page: pageToFetch,
          limit: sizeToFetch,
        },
      });
      const records = Array.isArray(res.data)
        ? res.data
        : Array.isArray(res.data?.records)
          ? res.data.records
          : Array.isArray(res.data?.data)
            ? res.data.data
            : [];
      const summary = res.data?.summary || null;
      const pagination = res.data?.pagination || null;
      const totalCount = Number(pagination?.total ?? summary?.total_requests ?? records.length);
      const pagesCount = Number(pagination?.totalPages ?? Math.max(1, Math.ceil(totalCount / sizeToFetch)));

      setLeaves(records);
      setTotalRecords(totalCount);
      setTotalPages(pagesCount);
      setLeaveSummary({
        leave_allotted: Number(summary?.leave_allotted || 0),
        leaves_taken: Number(summary?.leaves_taken || 0),
        leave_balance: Number(summary?.leave_balance || 0),
        total_requests: totalCount,
        approved_requests: Number(
          summary?.approved_requests ?? records.filter((item) => item.status === "approved").length
        ),
        pending_requests: Number(
          summary?.pending_requests ?? records.filter((item) => item.status === "pending").length
        ),
        rejected_requests: Number(
          summary?.rejected_requests ?? records.filter((item) => item.status === "rejected").length
        ),
      });

      if (pageToFetch > pagesCount && pagesCount >= 1) {
        setCurrentPage(pagesCount);
      }
    } catch (err) {
      setPageError("Unable to load this page. Please try again.");
      console.error("Leave fetch error:", err.response?.data || err.message);
      showPopupRef.current("Unable to load leave records", "error");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [currentPage, pageSize]);

  useEffect(() => {
    fetchLeaves();
    API.get("/leave/policy/available-types/")
      .then((res) => {
        const types = res.data?.leave_types || [];
        if (types.length) {
          const mapped = types.map((type) => ({
            value: type.leave_code,
            label: type.leave_name,
            requires_document: type.requires_document,
          }));
          setAvailableLeaveTypes(mapped);
          setForm((prev) =>
            mapped.some((t) => t.value === prev.leave_type)
              ? prev
              : { ...prev, leave_type: mapped[0].value }
          );
        }
      })
      .catch(() => {});
  }, [fetchLeaves]);

  useRealtime("leave_update", () => fetchLeaves(false));
  useRealtime("leave_notice", (notice) => {
    fetchLeaves(false);
    if (notice?.status === "concession_granted") {
      showPopup(`${notice.additional_days} ${notice.leave_type} leave days granted. Updated balance: ${notice.updated_balance} days.`, "success");
    } else if (notice?.status === "concession_reversed") {
      showPopup(`A leave concession was reversed. Updated balance: ${notice.updated_balance} days.`, "warning");
    } else if (notice?.status) {
      showPopup(`Your ${notice.leave_type || "leave"} request for ${notice.days ?? ""} days was ${notice.status}. Updated balance: ${notice.updated_balance ?? "--"} days.`, notice.status === "approved" ? "success" : "warning");
    }
  });

  const summary = useMemo(() => {
    const approved = leaves.filter((item) => item.status === "approved").length;
    const pending = leaves.filter((item) => item.status === "pending").length;
    const rejected = leaves.filter((item) => item.status === "rejected").length;
    const totalDays = leaves.reduce(
      (sum, item) => sum + dayDifference(item.from, item.to),
      0
    );

    return {
      totalRequests: leaveSummary.total_requests || leaves.length,
      approved: leaveSummary.approved_requests || approved,
      pending: leaveSummary.pending_requests || pending,
      rejected: leaveSummary.rejected_requests || rejected,
      totalDays,
      leaveAllotted: leaveSummary.leave_allotted,
      leavesTaken: leaveSummary.leaves_taken,
      leaveBalance: leaveSummary.leave_balance,
    };
  }, [leaveSummary, leaves]);

  const handleChange = (key, value) => {
    setForm((current) => ({
      ...current,
      [key]: value,
    }));
  };

  const resetForm = () => {
    setForm({
      leave_type: availableLeaveTypes[0]?.value || "casual",
      from_date: today,
      to_date: today,
      reason: "",
    });
  };

  const hasOverlap = useMemo(() => {
    if (!form.from_date || !form.to_date) return false;
    const requestedFrom = normalizeDateOnly(form.from_date);
    const requestedTo = normalizeDateOnly(form.to_date);
    if (!requestedFrom || !requestedTo) return false;

    return leaves.some((r) => {
      if (r.status !== "approved") return false;
      const existingFrom = normalizeDateOnly(r.from || r.from_date);
      const existingTo = normalizeDateOnly(r.to || r.to_date);
      return (
        existingFrom &&
        existingTo &&
        existingFrom <= requestedTo &&
        existingTo >= requestedFrom
      );
    });
  }, [form.from_date, form.to_date, leaves]);

  const handleSubmit = async (e, confirmedInsufficient = false) => {
    e?.preventDefault?.();

    if (!form.reason.trim()) {
      showPopup("Please enter a reason for leave", "warning");
      return;
    }

    if (form.to_date < form.from_date) {
      showPopup("To date cannot be earlier than from date", "warning");
      return;
    }

    setSubmitting(true);

    try {
      const payload = {
        leave_type: form.leave_type,
        from_date: form.from_date,
        to_date: form.to_date,
        reason: form.reason.trim(),
        confirm_insufficient_balance: confirmedInsufficient,
        ...(confirmedInsufficient ? {
          confirmed_available_balance: Number(insufficientWarning?.current_available_balance),
          confirmed_projected_balance: Number(insufficientWarning?.projected_balance),
          confirmed_balance_snapshot: insufficientWarning?.confirmation_snapshot,
        } : {}),
      };

      const res = await API.post("/leave/apply/", payload);
      showPopup(res.data.message || "Leave applied successfully", "success");
      resetForm();
      setCurrentPage(1);
      fetchLeaves(false, 1, pageSize);
    } catch (err) {
      console.error("Leave apply error:", err.response?.data || err.message);

      if (err.response?.status === 409 && err.response?.data?.code === "INSUFFICIENT_LEAVE_BALANCE") {
        setInsufficientWarning(err.response.data);
        return;
      }

      const apiError =
        err.response?.data?.error ||
        Object.values(err.response?.data || {})[0];

      showPopup(apiError || "Unable to apply leave", "error");
    } finally {
      setSubmitting(false);
    }
  };


  return (
    <Layout loading={loading} refreshing={refreshing}>
      <PageError message={pageError} onRetry={() => fetchLeaves()} />
      <div className="space-y-6">
        <section className="relative overflow-hidden rounded-3xl bg-[linear-gradient(135deg,#0f172a_0%,#1e293b_45%,#14532d_100%)] px-8 py-8 text-white shadow-xl">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_left,_rgba(255,255,255,0.16),_transparent_28%),radial-gradient(circle_at_bottom_right,_rgba(134,239,172,0.18),_transparent_30%)]" />
          <div className="relative flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
            <div className="max-w-xl">
              <p className="mb-3 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium uppercase tracking-[0.24em] text-emerald-100">
                <CalendarCheck2 size={14} />
                Leave Management
              </p>
              <h1 className="text-3xl font-bold tracking-tight">
                Plan and track leave requests from one workspace
              </h1>
              <p className="mt-3 text-sm text-slate-200">
                Submit leave requests, monitor approvals, and keep your leave
                timeline organized with a cleaner employee experience.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5 shrink-0">
              <MetricCard
                icon={<FileText size={18} />}
                label="Allotted"
                value={summary.leaveAllotted}
              />
              <MetricCard
                icon={<ShieldCheck size={18} />}
                label="Used"
                value={summary.leavesTaken}
              />
              <MetricCard
                icon={<Clock3 size={18} />}
                label="Balance"
                value={summary.leaveBalance}
              />
              <MetricCard
                icon={<CalendarCheck2 size={18} />}
                label="Concession"
                value={leaveSummary.management_concession || 0}
              />
              <MetricCard
                icon={<CalendarCheck2 size={18} />}
                label="Pending days"
                value={leaveSummary.pending_leave_days || 0}
              />
            </div>
          </div>
        </section>

        {canManagePolicy && <div className="flex gap-2 border-b border-slate-200">
          <button type="button" onClick={() => setActiveTab("leave")} className={`border-b-2 px-4 py-3 text-sm font-semibold ${activeTab === "leave" ? "border-emerald-600 text-emerald-700" : "border-transparent text-slate-500"}`}>My Leave</button>
          <button type="button" onClick={() => setActiveTab("policy")} className={`border-b-2 px-4 py-3 text-sm font-semibold ${activeTab === "policy" ? "border-emerald-600 text-emerald-700" : "border-transparent text-slate-500"}`}>Company Leave Policy</button>
        </div>}

        {activeTab === "policy" && canManagePolicy ? <CompanyLeavePolicy /> : <div className="grid gap-6 xl:grid-cols-[1.05fr_1.4fr]">
          <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-xl font-semibold text-slate-900">
                  Apply for Leave
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Create a leave request with dates and a short explanation.
                </p>
              </div>

              <div className="rounded-2xl bg-emerald-50 p-3 text-emerald-700">
                <Plus size={20} />
              </div>
            </div>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <label className="block">
                <span className="text-sm font-medium text-slate-700">
                  Leave Type
                </span>
                <select
                  value={form.leave_type}
                  onChange={(e) => handleChange("leave_type", e.target.value)}
                  className="mt-2 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-emerald-400 focus:bg-white"
                >
                  {availableLeaveTypes.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid gap-4 md:grid-cols-2">
                <label className="block">
                  <span className="text-sm font-medium text-slate-700">
                    From Date
                  </span>
                  <input
                    type="date"
                    value={form.from_date}
                    min={today}
                    onChange={(e) => handleChange("from_date", e.target.value)}
                    className="mt-2 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-emerald-400 focus:bg-white"
                  />
                </label>

                <label className="block">
                  <span className="text-sm font-medium text-slate-700">
                    To Date
                  </span>
                  <input
                    type="date"
                    value={form.to_date}
                    min={form.from_date}
                    onChange={(e) => handleChange("to_date", e.target.value)}
                    className="mt-2 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-emerald-400 focus:bg-white"
                  />
                </label>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Requested Duration
                </p>
                <p className="mt-2 text-lg font-semibold text-slate-900">
                  {dayDifference(form.from_date, form.to_date)} day
                  {dayDifference(form.from_date, form.to_date) === 1 ? "" : "s"}
                </p>
              </div>

              <label className="block">
                <span className="text-sm font-medium text-slate-700">
                  Reason
                </span>
                <textarea
                  rows="5"
                  value={form.reason}
                  onChange={(e) => handleChange("reason", e.target.value)}
                  placeholder="Write a short and clear reason for your leave request"
                  className="mt-2 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-emerald-400 focus:bg-white"
                />
              </label>

              {hasOverlap && (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 flex items-center gap-2">
                  <XCircle size={16} className="text-rose-500 shrink-0" />
                  <span>Selected dates overlap with an already approved leave request. Please choose different dates.</span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="submit"
                  disabled={submitting || hasOverlap}
                  className="inline-flex items-center gap-2 rounded-2xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-70"
                >
                  <Send size={16} />
                  {submitting ? "Submitting..." : "Submit Request"}
                </button>

                <button
                  type="button"
                  onClick={resetForm}
                  className="rounded-2xl border border-slate-200 px-5 py-3 text-sm font-semibold text-slate-600 transition hover:bg-slate-50"
                >
                  Reset Form
                </button>
              </div>
            </form>
          </section>

          <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-col gap-4 border-b border-slate-200 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-xl font-semibold text-slate-900">
                  My Leave Requests
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  View the latest approval status of your submitted leave.
                </p>
              </div>

              <button
                onClick={() => fetchLeaves(false)}
                className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-50"
              >
                <RefreshCw size={16} className={refreshing ? "animate-spin" : ""} />
                Refresh
              </button>
            </div>

            {!loading && !pageError && leaves.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                  <CalendarCheck2 size={28} />
                </div>
                <h3 className="mt-4 text-lg font-semibold text-slate-900">
                  No leave requests yet
                </h3>
                <p className="mt-2 text-sm text-slate-500">
                  Your leave applications will appear here after submission.
                </p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-6 py-4 font-semibold">Type</th>
                        <th className="px-6 py-4 font-semibold">From</th>
                        <th className="px-6 py-4 font-semibold">To</th>
                        <th className="px-6 py-4 font-semibold">Days</th>
                        <th className="px-6 py-4 font-semibold">Reason</th>
                        <th className="px-6 py-4 font-semibold">Status</th>
                        <th className="px-6 py-4 font-semibold">Decision By</th>
                      </tr>
                    </thead>
                    <tbody>

                      {(loading && leaves.length === 0 ? Array.from({ length: 5 }, (_, id) => ({ id, leave_type: "casual", from_date: "2000-01-01", to_date: "2000-01-02", reason: "Leave request reason", status: "pending" })) : leaves).map((item) => (
                        <tr data-skeleton={loading || undefined} inert={loading || undefined} aria-hidden={loading || undefined}
                          key={item.id}
                          className="border-t border-slate-100 transition hover:bg-slate-50/80"
                        >
                          <td className="px-6 py-4 font-medium capitalize text-slate-900">
                            {item.type}
                          </td>
                          <td className="px-6 py-4 text-slate-700">
                            {formatDate(item.from)}
                          </td>
                          <td className="px-6 py-4 text-slate-700">
                            {formatDate(item.to)}
                          </td>
                          <td className="px-6 py-4 text-slate-700">
                            {dayDifference(item.from, item.to)}
                          </td>
                          <td className="max-w-xs px-6 py-4 text-slate-600">
                            <span className="line-clamp-2">{item.reason}</span>
                          </td>
                          <td className="px-6 py-4">
                            <span
                              className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold capitalize ring-1 ${
                                statusStyles[item.status] || "bg-slate-100 text-slate-700 ring-slate-200"
                              }`}
                            >
                              {item.status === "approved" && <ShieldCheck size={14} />}
                              {item.status === "pending" && <Clock3 size={14} />}
                              {item.status === "rejected" && <XCircle size={14} />}
                              {item.status}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-slate-700">
                            {item.status === "pending" ? (
                              <div>
                                <div className="font-medium text-amber-700">
                                  Waiting for review
                                </div>
                                <div className="mt-1 text-xs text-slate-500">
                                  Route: {item.approval_route || "--"}
                                </div>
                              </div>
                            ) : (
                              <div>
                                <div className="font-medium text-slate-900">
                                  {item.action_by_name || "Unknown reviewer"}
                                </div>
                                <div className="mt-1 text-xs text-slate-500">
                                  {formatDateTime(item.action_at)}
                                </div>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    
</tbody>
                  </table>
                </div>

                <Pagination
                  page={currentPage}
                  setPage={setCurrentPage}
                  pageSize={pageSize}
                  changePageSize={(size) => {
                    const newSize = Number(size);
                    setPageSize(newSize);
                    setCurrentPage(1);
                  }}
                  total={totalRecords}
                  pageCount={totalPages}
                  itemLabel="leave requests"
                />
              </>
            )}
          </section>
        </div>}
      </div>
      {insufficientWarning && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/50 p-4" role="presentation">
          <section role="alertdialog" aria-modal="true" aria-labelledby="leave-balance-warning-title" className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl">
            <h2 id="leave-balance-warning-title" className="text-xl font-bold text-rose-700">Insufficient Leave Balance</h2>
            <p className="mt-3 text-sm leading-6 text-slate-700">
              Your available leave balance is {insufficientWarning.current_available_balance} days, but you are requesting {insufficientWarning.requested_days} days of leave. Submitting this application will result in a projected negative leave balance of {insufficientWarning.projected_balance} days.
            </p>
            <div className="mt-4 grid grid-cols-3 gap-3 rounded-2xl bg-rose-50 p-4 text-center text-sm">
              <div><div className="text-xs text-slate-500">Available</div><strong>{insufficientWarning.current_available_balance} days</strong></div>
              <div><div className="text-xs text-slate-500">Requested</div><strong>{insufficientWarning.requested_days} days</strong></div>
              <div><div className="text-xs text-slate-500">Projected</div><strong className="text-rose-700">{insufficientWarning.projected_balance} days</strong></div>
            </div>
            {insufficientWarning.year_balances?.length > 1 && <div className="mt-3 space-y-1 text-xs text-slate-600">{insufficientWarning.year_balances.map((year) => <p key={year.financial_year_start}>{year.financial_year_start}: {year.current_available_balance} available − {year.requested_days} requested = {year.projected_balance}</p>)}</div>}
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={() => setInsufficientWarning(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700">Cancel Application</button>
              <button type="button" disabled={submitting} onClick={() => { setInsufficientWarning(null); handleSubmit(null, true); }} className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">Continue &amp; Submit</button>
            </div>
          </section>
        </div>
      )}
    </Layout>
  );
}

function MetricCard({ icon, label, value }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/10 px-4 py-3 backdrop-blur-sm">
      <div className="flex items-center gap-2 text-emerald-100">
        {icon}
        <span className="text-xs uppercase tracking-wide">{label}</span>
      </div>
      <p className="mt-2 text-2xl font-semibold text-white"><LoadingValue>{value}</LoadingValue></p>
    </div>
  );
}
