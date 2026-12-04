import { LoadingValue, LoadingRows } from "../../components/common/PageLoading";
import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Clock3,
  FileText,
  Timer,
} from "lucide-react";
import Layout from "../../components/layout/Layout";

import Pagination from "../../components/common/Pagination";
import { usePagination } from "../../hooks/usePagination";
import API from "../../api/axios";
import { useRealtime } from "../../context/RealtimeContext";
import { formatCompanyDate } from "../../utils/date";

const formatTimelineDate = (value) => formatCompanyDate(value);

function getTimelineStatusBadge(status) {
  const normalized = (status || "").toLowerCase().trim();
  switch (normalized) {
    case "approved":
    case "present":
      return (
        <span className="inline-flex items-center rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
          Approved
        </span>
      );
    case "pending":
      return (
        <span className="inline-flex items-center rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700 ring-1 ring-amber-200">
          Pending Review
        </span>
      );
    case "rejected":
      return (
        <span className="inline-flex items-center rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
          Rejected
        </span>
      );
    case "half_day":
      return (
        <span className="inline-flex items-center rounded-full bg-purple-50 px-3 py-1 text-xs font-semibold text-purple-700 ring-1 ring-purple-200">
          Half Day
        </span>
      );
    case "leave":
      return (
        <span className="inline-flex items-center rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 ring-1 ring-blue-200">
          Leave
        </span>
      );
    case "logged":
      return (
        <span className="inline-flex items-center rounded-full bg-cyan-50 px-3 py-1 text-xs font-semibold text-cyan-700 ring-1 ring-cyan-200">
          Logged
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-200">
          {normalized ? normalized.charAt(0).toUpperCase() + normalized.slice(1) : "Logged"}
        </span>
      );
  }
}

export default function EmployeeDashboard() {
  const [loadedData, setData] = useState(null);
  const data = loadedData || {};
  const [error, setError] = useState("");
  const loading = !loadedData && !error;

  const loadData = () => {
    API.get("/attendance/dashboard/")
      .then((res) => {
        setData(res.data);
        setError("");
      })
      .catch((err) => {
        console.error("Dashboard load error:", err);
        setError(err?.response?.data?.detail || err?.response?.data?.error || "Failed to load dashboard data.");
      });
  };

  useEffect(() => {
    loadData();
  }, []);

  useRealtime("attendance_update", loadData);
  useRealtime("leave_update", loadData);

  const weeklyAverage = useMemo(() => {
    if (!data?.daily_work?.length) return "0.00";

    const total = data.daily_work.reduce(
      (sum, item) => sum + Number(item.work_hours || 0),
      0
    );

    return (total / data.daily_work.length).toFixed(2);
  }, [data]);
  const timelinePagination = usePagination(data?.daily_work || []);

  if (error && !loadedData) {
    return (
      <Layout loading={loading}>
        <div className="flex flex-col items-center justify-center p-12 text-center">
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-rose-800 max-w-md">
            <h3 className="font-semibold text-base mb-2">Unable to load dashboard</h3>
            <p className="text-sm text-rose-600 mb-4">{error}</p>
            <button
              onClick={loadData}
              className="px-4 py-2 bg-rose-600 text-white rounded-xl text-sm font-medium hover:bg-rose-700 transition"
            >
              Retry
            </button>
          </div>
        </div>
      </Layout>
    );
  }


  return (
    <Layout loading={loading}>
      <div className="space-y-6">
        <section className="relative overflow-hidden rounded-3xl bg-[linear-gradient(135deg,#0f172a_0%,#1e293b_48%,#0f766e_100%)] px-8 py-8 text-white shadow-xl">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_left,_rgba(255,255,255,0.16),_transparent_28%),radial-gradient(circle_at_bottom_right,_rgba(45,212,191,0.20),_transparent_32%)]" />
          <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl">
              <p className="mb-3 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium uppercase tracking-[0.24em] text-cyan-100">
                <CalendarDays size={14} />
                Employee Overview
              </p>
              <h1 className="text-3xl font-bold tracking-tight">
                A sharper view of your workday performance
              </h1>
              <p className="mt-3 text-sm text-slate-200">
                Review working hours, leave balance, approval status, and your recent attendance trend from one cleaner dashboard.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <HeroCard
                icon={<Clock3 size={18} />}
                label="Weekly Hours"
                value={Number(data.total_working_hours || 0).toFixed(2)}
              />
              <HeroCard
                icon={<Timer size={18} />}
                label="Daily Avg"
                value={weeklyAverage}
              />
              <HeroCard
                icon={<FileText size={18} />}
                label="Leave Balance"
                value={data.leave_balance}
              />
              <HeroCard
                icon={<AlertCircle size={18} />}
                label="Pending"
                value={data.pending_approvals}
              />
            </div>
          </div>
        </section>

        <section className="grid gap-5 md:grid-cols-2 xl:grid-cols-5">
          <MetricCard
            title="Total Hours"
            value={`${Number(data.total_working_hours || 0).toFixed(2)} hrs`}
            icon={<Clock3 size={20} />}
            tone="cyan"
          />
          <MetricCard
            title="Leave Balance"
            value={data.leave_balance}
            icon={<FileText size={20} />}
            tone="emerald"
          />
          <MetricCard
            title="Leaves Taken"
            value={data.leaves_taken}
            icon={<CheckCircle2 size={20} />}
            tone="amber"
          />
          <MetricCard
            title="Allotted Leave"
            value={data.total_leaves_allocated}
            icon={<CalendarDays size={20} />}
            tone="violet"
          />
          <MetricCard
            title="Pending Approvals"
            value={data.pending_approvals}
            icon={<AlertCircle size={20} />}
            tone="rose"
          />
        </section>

        <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-200 px-6 py-5">
            <div>
              <h2 className="text-xl font-semibold text-slate-900">Daily Work Timeline</h2>
              <p className="mt-1 text-sm text-slate-500">
                Your recent punch activity and tracked working hours.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-6 py-4 font-semibold">Date</th>
                  <th className="px-6 py-4 font-semibold">Punch In</th>
                  <th className="px-6 py-4 font-semibold">Punch Out</th>
                  <th className="px-6 py-4 font-semibold">Work Hours</th>
                  <th className="px-6 py-4 font-semibold">Status</th>
                </tr>
              </thead>

              <tbody>
<LoadingRows loading={loading} columns={5} cellClassName="px-6 py-4">
                {timelinePagination.pageItems.map((item, index) => (
                  <tr
                    key={`${item.date}-${index}`}
                    className="border-t border-slate-100 transition hover:bg-slate-50/80"
                  >
                    <td className="px-6 py-4 font-medium text-slate-900">{formatTimelineDate(item.date)}</td>
                    <td className="px-6 py-4 text-slate-700">{item.punch_in || "--"}</td>
                    <td className="px-6 py-4 text-slate-700">
                      {item.punch_out === "Pending" ? (
                        <span className="font-medium text-amber-600">Pending</span>
                      ) : (
                        item.punch_out || "--"
                      )}
                    </td>
                    <td className="px-6 py-4 text-slate-700">
                      {Number(item.work_hours || 0).toFixed(2)} hrs
                    </td>
                    <td className="px-6 py-4">
                      {getTimelineStatusBadge(item.status)}
                    </td>
                  </tr>
                ))}
                {(data.daily_work || []).length === 0 && (
                  <tr><td colSpan="5" className="px-6 py-8 text-center text-slate-500">No recent work timeline records.</td></tr>
                )}
              
</LoadingRows></tbody>
            </table>
          </div>
          {(data.daily_work || []).length > 0 && <Pagination {...timelinePagination} itemLabel="days" />}
        </section>
      </div>
    </Layout>
  );
}

function HeroCard({ icon, label, value }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/10 px-4 py-3 backdrop-blur-sm">
      <div className="flex items-center gap-2 text-cyan-100">
        {icon}
        <span className="text-xs uppercase tracking-wide">{label}</span>
      </div>
      <p className="mt-2 text-2xl font-semibold text-white"><LoadingValue>{value}</LoadingValue></p>
    </div>
  );
}

function MetricCard({ title, value, icon, tone }) {
  const toneClasses = {
    cyan: "bg-cyan-50 text-cyan-700",
    emerald: "bg-emerald-50 text-emerald-700",
    amber: "bg-amber-50 text-amber-700",
    violet: "bg-violet-50 text-violet-700",
    rose: "bg-rose-50 text-rose-700",
  };

  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm text-slate-500">{title}</p>
          <h3 className="mt-2 text-2xl font-bold text-slate-900"><LoadingValue>{value}</LoadingValue></h3>
        </div>
        <div className={`rounded-2xl p-3 ${toneClasses[tone]}`}>{icon}</div>
      </div>
    </div>
  );
}
