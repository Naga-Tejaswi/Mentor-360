import { useEffect, useState } from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import { AuthProvider, landingPathForRole, useAuth } from "./auth/AuthContext.jsx";
import { GuestOnly, RequireAuth } from "./auth/RequireAuth.jsx";
import AppShell from "./components/AppShell.jsx";
import { ForbiddenPage, UnauthorizedPage } from "./pages/AccessPage.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import OverviewPage from "./pages/OverviewPage.jsx";
import AdminDashboard from "./pages/AdminDashboard.jsx";
import DepartmentManagement from "./pages/DepartmentManagement.jsx";
import UserManagement from "./pages/UserManagement.jsx";
import AcademicSettingsPage from "./pages/AcademicSettingsPage.jsx";
import PasswordSetupPage from "./pages/PasswordSetupPage.jsx";
import StudentManagement from "./pages/StudentManagement.jsx";
import FacultyManagement from "./pages/FacultyManagement.jsx";
import MentorAssignmentManagement from "./pages/MentorAssignmentManagement.jsx";
import StudentProfilePage from "./pages/StudentProfilePage.jsx";
import StudentAttendancePage from "./pages/StudentAttendancePage.jsx";
import StudentAcademicRecordsPage from "./pages/StudentAcademicRecordsPage.jsx";
import AcademicManagementPage from "./pages/AcademicManagementPage.jsx";
import StudentAccountProfilePage from "./pages/StudentAccountProfilePage.jsx";
import FacultyProfilePage from "./pages/FacultyProfilePage.jsx";
import MentoringSessionsPage from "./pages/MentoringSessionsPage.jsx";
import StudentRequestsPage from "./pages/StudentRequestsPage.jsx";
import SupportDashboard from "./pages/SupportDashboard.jsx";
import MentorDashboardPage from "./pages/MentorDashboardPage.jsx";
import LeadershipDashboard from "./pages/LeadershipDashboard.jsx";
import DepartmentAnnouncementsPage from "./pages/DepartmentAnnouncementsPage.jsx";
import ReportsPage from "./pages/ReportsPage.jsx";
import AuditLogsPage from "./pages/AuditLogsPage.jsx";
import FeedbackPage from "./pages/FeedbackPage.jsx";
import PortalLandingPage from "./pages/PortalLandingPage.jsx";
import StudentDashboardPage from "./pages/StudentDashboardPage.jsx";
import StudentNotificationsPage from "./pages/StudentNotificationsPage.jsx";
import StudentMentorPage from "./pages/StudentMentorPage.jsx";
import StudentMentoringHistoryPage from "./pages/StudentMentoringHistoryPage.jsx";
import StudentRiskExplanationPage from "./pages/StudentRiskExplanationPage.jsx";
import NotFoundPage from "./pages/NotFoundPage.jsx";
import ForgotPasswordPage from "./pages/ForgotPasswordPage.jsx";
import { navigationItems } from "./navigation.js";

function Workspace({ title, children }) {
  const { user, signOut } = useAuth();
  const [darkMode, setDarkMode] = useState(
    () => window.localStorage.getItem("mentor-theme") === "dark",
  );
  const location = useLocation();

  useEffect(() => {
    document.documentElement.dataset.theme = darkMode ? "dark" : "light";
    window.localStorage.setItem("mentor-theme", darkMode ? "dark" : "light");
  }, [darkMode]);

  const currentPage =
    title ??
    navigationItems.find((item) => item.path === location.pathname)?.label ??
    "Overview";

  return (
    <AppShell
      currentPage={currentPage}
      darkMode={darkMode}
      onLogout={signOut}
      onToggleTheme={() => setDarkMode((enabled) => !enabled)}
      user={user}
    >
      {children}
    </AppShell>
  );
}

function ProtectedWorkspace({ roles, title, children }) {
  return (
    <RequireAuth roles={roles}>
      <Workspace title={title}>{children}</Workspace>
    </RequireAuth>
  );
}

function WorkspaceHomeRedirect() {
  const { user } = useAuth();
  return <Navigate replace to={landingPathForRole(user.role)} />;
}

function RoutedApp() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <GuestOnly>
            <LoginPage roleMode="institutional" />
          </GuestOnly>
        }
      />
      <Route
        path="/student-login"
        element={<GuestOnly><LoginPage roleMode="student" /></GuestOnly>}
      />
      <Route
        path="/admin-login"
        element={<GuestOnly><LoginPage roleMode="institutional" /></GuestOnly>}
      />
      <Route
        path="/administrator-login"
        element={<GuestOnly><LoginPage roleMode="admin" /></GuestOnly>}
      />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/set-password" element={<PasswordSetupPage />} />
      <Route path="/unauthorized" element={<UnauthorizedPage />} />
      <Route
        path="/forbidden"
        element={
          <RequireAuth>
            <ForbiddenPage />
          </RequireAuth>
        }
      />
      <Route
        path="/"
        element={<PortalLandingPage />}
      />
      <Route
        path="/admin/dashboard"
        element={
          <ProtectedWorkspace roles={["Admin"]} title="Admin dashboard">
            <AdminDashboard />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/admin"
        element={
          <ProtectedWorkspace roles={["Admin"]} title="Admin workspace">
            <AdminDashboard />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/admin/departments"
        element={
          <ProtectedWorkspace roles={["Admin"]} title="Departments">
            <DepartmentManagement />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/admin/users"
        element={
          <ProtectedWorkspace roles={["Admin"]} title="Accounts">
            <UserManagement />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/admin/academic-settings"
        element={
          <ProtectedWorkspace roles={["Admin"]} title="Academic settings">
            <AcademicSettingsPage />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/academic-management"
        element={
          <ProtectedWorkspace roles={["Admin", "Principal", "HOD", "Faculty/Mentor"]} title="Attendance & academics">
            <AcademicManagementPage />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/admin/audit-logs"
        element={
          <ProtectedWorkspace roles={["Admin", "Principal"]} title="Audit logs">
            <AuditLogsPage />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/reports"
        element={
          <ProtectedWorkspace roles={["Admin", "Principal", "HOD", "Faculty/Mentor", "Student"]} title="Reports">
            <ReportsPage />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/announcements"
        element={
          <ProtectedWorkspace roles={["Principal", "HOD", "Faculty/Mentor", "Student"]} title="Announcements">
            <DepartmentAnnouncementsPage />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/students"
        element={
          <ProtectedWorkspace roles={["Admin", "HOD"]} title="Students">
            <StudentManagement />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/faculty"
        element={
          <ProtectedWorkspace roles={["Admin", "HOD"]} title="Faculty & mentors">
            <FacultyManagement />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/mentor-assignments"
        element={
          <ProtectedWorkspace roles={["Admin", "HOD"]} title="Mentor assignments">
            <MentorAssignmentManagement />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/mentoring-sessions"
        element={
          <ProtectedWorkspace roles={["HOD", "Faculty/Mentor", "Student"]} title="Mentoring sessions">
            <MentoringSessionsPage />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/requests"
        element={
          <ProtectedWorkspace roles={["Student", "Faculty/Mentor", "HOD"]} title="Student requests">
            <StudentRequestsPage />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/support"
        element={
          <ProtectedWorkspace roles={["Admin", "Faculty/Mentor", "HOD"]} title="Support dashboard">
            <SupportDashboard />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/feedback"
        element={
          <ProtectedWorkspace roles={["Admin", "Principal", "HOD", "Faculty/Mentor", "Student"]} title="Feedback">
            <FeedbackPage />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/students/:id"
        element={
          <ProtectedWorkspace roles={["Admin", "Principal", "HOD", "Faculty/Mentor", "Student"]} title="Student 360° profile">
            <StudentProfilePage />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/faculty/:id"
        element={
          <ProtectedWorkspace roles={["Admin", "HOD"]} title="Faculty profile">
            <FacultyProfilePage />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/principal"
        element={
          <ProtectedWorkspace roles={["Principal"]} title="Principal workspace">
            <LeadershipDashboard principalView />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/principal/dashboard"
        element={
          <ProtectedWorkspace roles={["Principal"]} title="Principal dashboard">
            <LeadershipDashboard principalView />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/hod"
        element={
          <ProtectedWorkspace roles={["HOD"]} title="HOD workspace">
            <LeadershipDashboard />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/hod/dashboard"
        element={
          <ProtectedWorkspace roles={["HOD"]} title="HOD dashboard">
            <LeadershipDashboard />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/mentor"
        element={
          <ProtectedWorkspace roles={["Faculty/Mentor"]} title="Mentor workspace">
            <SupportDashboard />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/mentor/dashboard"
        element={
          <ProtectedWorkspace roles={["Faculty/Mentor"]} title="Mentor dashboard">
            <MentorDashboardPage />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/student/dashboard"
        element={
          <ProtectedWorkspace roles={["Student"]} title="Student dashboard">
            <StudentDashboardPage />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/student/profile"
        element={
          <ProtectedWorkspace roles={["Student"]} title="My Profile">
            <StudentAccountProfilePage />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/student/attendance"
        element={
          <ProtectedWorkspace roles={["Student"]} title="My attendance">
            <StudentAttendancePage />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/student/academic-records"
        element={
          <ProtectedWorkspace roles={["Student"]} title="Academic records">
            <StudentAcademicRecordsPage />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/student/academics"
        element={<Navigate replace to="/student/academic-records" />}
      />
      <Route
        path="/student/mentor"
        element={
          <ProtectedWorkspace roles={["Student"]} title="My Mentor">
            <StudentMentorPage />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/student/mentoring-history"
        element={
          <ProtectedWorkspace roles={["Student"]} title="Mentoring history">
            <StudentMentoringHistoryPage />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/student/risk-explanation"
        element={
          <ProtectedWorkspace roles={["Student"]} title="Risk explanation">
            <StudentRiskExplanationPage />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/student/feedback"
        element={
          <ProtectedWorkspace roles={["Student"]} title="My feedback">
            <FeedbackPage />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/student/notifications"
        element={
          <ProtectedWorkspace roles={["Student"]} title="Notifications">
            <StudentNotificationsPage />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/student"
        element={
          <ProtectedWorkspace roles={["Student"]} title="My 360° profile">
            <StudentProfilePage ownProfile />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/student/requests"
        element={
          <ProtectedWorkspace roles={["Student"]} title="My support requests">
            <StudentRequestsPage />
          </ProtectedWorkspace>
        }
      />
      <Route
        path="/overview"
        element={
          <ProtectedWorkspace title="Overview">
            <OverviewPage />
          </ProtectedWorkspace>
        }
      />
      {["/mentors", "/mentees", "/check-ins", "/support-plans"].map((path) => (
        <Route
          element={<RequireAuth><WorkspaceHomeRedirect /></RequireAuth>}
          key={path}
          path={path}
        />
      ))}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <RoutedApp />
      </AuthProvider>
    </BrowserRouter>
  );
}
