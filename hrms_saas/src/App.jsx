import { Suspense, lazy, useEffect } from "react";
import { BrowserRouter, Routes, Route, useLocation } from "react-router-dom";
import Login from "./pages/Login";
import NotFound from "./pages/NotFound";
import ProtectedRoute from "./routes/ProtectedRoute";
import { AuthProvider } from "./context/AuthContext";
import { NotificationProvider } from "./context/NotificationContext";
import { SiteProvider } from "./context/SiteContext";
import { ApprovalCountsProvider } from "./context/ApprovalCountsContext";
import ErrorBoundary from "./components/common/ErrorBoundary";

const Dashboard = lazy(() => import("./pages/Dashboard"));
const Attendance = lazy(() => import("./pages/Attendance"));
const AttendanceHistory = lazy(() => import("./pages/AttendanceHistory"));
const Leave = lazy(() => import("./pages/Leave"));
const Documents = lazy(() => import("./pages/Documents"));
const Employees = lazy(() => import("./pages/Employees"));
const EmployeeDocuments = lazy(() => import("./pages/EmployeeDocuments"));
const LeaveApprovals = lazy(() => import("./pages/LeaveApprovals"));
const AttendanceApprovals = lazy(() => import("./pages/AttendanceApprovals"));
const TeamDashboard = lazy(() => import("./pages/TeamDashboard"));
const TeamAttendance = lazy(() => import("./pages/TeamAttendance"));
const TeamAnalytics = lazy(() => import("./pages/TeamAnalytics"));
const HRDashboard = lazy(() => import("./pages/dashboard/HRDashboard"));
const Reports = lazy(() => import("./pages/Reports"));
const AuditLogs = lazy(() => import("./pages/AuditLogs"));
const Shifts = lazy(() => import("./pages/Shifts"));
const Roster = lazy(() => import("./pages/Roster"));
const CompanyHolidayCalendar = lazy(() => import("./pages/CompanyHolidayCalendar"));
const SiteManagement = lazy(() => import("./pages/SiteManagement"));
const MonthlyRegister = lazy(() => import("./pages/MonthlyRegister"));
const Notifications = lazy(() => import("./pages/Notifications"));

function RouteFallback() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500 text-sm">
      Loading...
    </div>
  );
}

function ScrollToTop() {
  const { pathname, search } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [pathname, search]);
  return null;
}

export default function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <ErrorBoundary>
        <AuthProvider>
          <NotificationProvider>
            <SiteProvider>
              <ApprovalCountsProvider>
              <Suspense fallback={<RouteFallback />}>
            <Routes>
              <Route path="/" element={<Login />} />
              <Route
                path="/dashboard"
                element={
                  <ProtectedRoute>
                    <Dashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/attendance"
                element={
                  <ProtectedRoute>
                    <Attendance />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/history"
                element={
                  <ProtectedRoute>
                    <AttendanceHistory />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/monthly-register"
                element={
                  <ProtectedRoute>
                    <MonthlyRegister />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/leave"
                element={
                  <ProtectedRoute>
                    <Leave />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/documents"
                element={
                  <ProtectedRoute>
                    <Documents />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/employees"
                element={
                  <ProtectedRoute allowedRoles={["admin", "hr", "superadmin"]}>
                    <Employees />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/employee-documents"
                element={
                  <ProtectedRoute allowedRoles={["admin", "hr", "superadmin"]}>
                    <EmployeeDocuments />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/attendance-approvals"
                element={
                  <ProtectedRoute allowedRoles={["manager", "hr", "admin", "superadmin"]}>
                    <AttendanceApprovals />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/team-attendance-approvals"
                element={
                  <ProtectedRoute allowedRoles={["manager", "hr", "admin", "superadmin"]}>
                    <AttendanceApprovals />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/leave-approvals"
                element={
                  <ProtectedRoute allowedRoles={["manager", "hr", "admin", "superadmin"]}>
                    <LeaveApprovals />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/team-leave-approvals"
                element={
                  <ProtectedRoute allowedRoles={["manager", "hr", "admin", "superadmin"]}>
                    <LeaveApprovals />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/team-dashboard"
                element={
                  <ProtectedRoute allowedRoles={["manager", "superadmin"]}>
                    <TeamDashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/team-attendance"
                element={
                  <ProtectedRoute allowedRoles={["manager", "hr", "admin", "superadmin"]}>
                    <TeamAttendance />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/team-analytics"
                element={
                  <ProtectedRoute allowedRoles={["manager", "hr", "admin", "superadmin"]}>
                    <TeamAnalytics />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/hr-dashboard"
                element={
                  <ProtectedRoute allowedRoles={["hr", "admin", "superadmin"]}>
                    <HRDashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/reports"
                element={
                  <ProtectedRoute allowedRoles={["manager", "hr", "admin", "superadmin"]}>
                    <Reports />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/audit-logs"
                element={
                  <ProtectedRoute allowedRoles={["superadmin"]}>
                    <AuditLogs />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/shifts"
                element={
                  <ProtectedRoute allowedRoles={["admin", "hr", "superadmin"]}>
                    <Shifts />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/roster"
                element={
                  <ProtectedRoute>
                    <Roster />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/holidays"
                element={
                  <ProtectedRoute>
                    <CompanyHolidayCalendar />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/site-management"
                element={
                  <ProtectedRoute allowedRoles={["admin", "superadmin"]}>
                    <SiteManagement />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/sites"
                element={
                  <ProtectedRoute allowedRoles={["admin", "superadmin"]}>
                    <SiteManagement />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/notifications"
                element={
                  <ProtectedRoute>
                    <Notifications />
                  </ProtectedRoute>
                }
              />
              <Route path="*" element={<NotFound />} />
            </Routes>
              </Suspense>
              </ApprovalCountsProvider>
            </SiteProvider>
          </NotificationProvider>
        </AuthProvider>
      </ErrorBoundary>
    </BrowserRouter>
  );
}
