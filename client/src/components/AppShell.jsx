import { useCallback, useEffect, useState } from "react";
import {
  Building2,
  Bell,
  CalendarCheck2,
  BookOpenCheck,
  ClipboardCheck,
  GraduationCap,
  LayoutDashboard,
  Megaphone,
  Menu,
  MessageSquareText,
  Moon,
  Network,
  Sun,
  UserRoundCog,
  UsersRound,
  X,
  FileText,
  HeartPulse,
} from "lucide-react";
import { NavLink } from "react-router-dom";
import { navigationItems } from "../navigation.js";
import HealthStatus from "./HealthStatus.jsx";
import { managementRequest } from "../api.js";
import BrandLogo from "./BrandLogo.jsx";

const adminNavigationItems = [
  { label: "Admin overview", path: "/admin/dashboard", icon: LayoutDashboard },
  { label: "Departments", path: "/admin/departments", icon: Building2 },
  { label: "Accounts", path: "/admin/users", icon: UsersRound },
  { label: "Academic settings", path: "/admin/academic-settings", icon: CalendarCheck2 },
  { label: "Attendance & academics", path: "/academic-management", icon: BookOpenCheck },
  { label: "Students", path: "/students", icon: GraduationCap },
  { label: "Faculty & mentors", path: "/faculty", icon: UserRoundCog },
  { label: "Mentor assignments", path: "/mentor-assignments", icon: Network },
  { label: "Support dashboard", path: "/support", icon: CalendarCheck2 },
  { label: "Feedback", path: "/feedback", icon: MessageSquareText },
  { label: "Reports", path: "/reports", icon: FileText },
  { label: "Audit logs", path: "/admin/audit-logs", icon: ClipboardCheck },
];

function Sidebar({ isOpen, onNavigate, user }) {
  const items = user?.role === "Admin"
    ? adminNavigationItems
    : user?.role === "Student"
      ? [
          { label: "Dashboard", path: "/student/dashboard", icon: LayoutDashboard },
          { label: "My Profile", path: "/student/profile", icon: GraduationCap },
          { label: "My Attendance", path: "/student/attendance", icon: CalendarCheck2 },
          { label: "Academic records", path: "/student/academic-records", icon: BookOpenCheck },
          { label: "My Mentor", path: "/student/mentor", icon: UserRoundCog },
          { label: "Mentoring history", path: "/student/mentoring-history", icon: CalendarCheck2 },
          { label: "Risk explanation", path: "/student/risk-explanation", icon: HeartPulse },
          { label: "My requests", path: "/student/requests", icon: MessageSquareText },
          { label: "Feedback", path: "/student/feedback", icon: MessageSquareText },
          { label: "Notifications", path: "/student/notifications", icon: Bell },
          { label: "Department announcements", path: "/announcements", icon: Megaphone },
        ]
    : user?.role === "HOD"
      ? [
          ...navigationItems.filter((item) => item.path !== "/reports"),
          { label: "HOD dashboard", path: "/hod/dashboard", icon: LayoutDashboard },
          { label: "Attendance & academics", path: "/academic-management", icon: BookOpenCheck },
          { label: "Mentoring sessions", path: "/mentoring-sessions", icon: CalendarCheck2 },
          { label: "Student requests", path: "/requests", icon: MessageSquareText },
          { label: "Department announcements", path: "/announcements", icon: Megaphone },
          { label: "Feedback", path: "/feedback", icon: MessageSquareText },
          { label: "Reports", path: "/reports", icon: FileText },
        ]
      : user?.role === "Principal"
        ? [
            { label: "Support trends", path: "/principal/dashboard", icon: LayoutDashboard },
            { label: "Attendance & academics", path: "/academic-management", icon: BookOpenCheck },
            { label: "Feedback analytics", path: "/feedback", icon: MessageSquareText },
            { label: "Reports", path: "/reports", icon: FileText },
            { label: "Institutional announcements", path: "/announcements", icon: Megaphone },
            { label: "Audit logs", path: "/admin/audit-logs", icon: ClipboardCheck },
          ]
        : [
            { label: "Support dashboard", path: "/mentor/dashboard", icon: LayoutDashboard },
            { label: "Attendance & academics", path: "/academic-management", icon: BookOpenCheck },
            { label: "Mentoring sessions", path: "/mentoring-sessions", icon: CalendarCheck2 },
            { label: "Student requests", path: "/requests", icon: MessageSquareText },
            { label: "Department announcements", path: "/announcements", icon: Megaphone },
            { label: "Feedback trends", path: "/feedback", icon: MessageSquareText },
            { label: "Reports", path: "/reports", icon: FileText },
          ];
  return (
    <>
      {isOpen && (
        <button
          aria-label="Close navigation"
          className="sidebar-backdrop"
          onClick={onNavigate}
          type="button"
        />
      )}
      <aside
        aria-label="Main sidebar"
        className={`sidebar${isOpen ? " sidebar--open" : ""}`}
      >
        <BrandLogo className="brand" />

        <div className="sidebar-section-label">WORKSPACE</div>
        <nav aria-label="Primary navigation" className="sidebar-nav">
          {items.map(({ label, path, icon: Icon }) => (
            <NavLink
              end={path === "/"}
              key={path}
              onClick={onNavigate}
              className={({ isActive }) =>
                `nav-link${isActive ? " nav-link--active" : ""}`
              }
              to={path}
            >
              <Icon aria-hidden="true" size={18} strokeWidth={1.8} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

      </aside>
    </>
  );
}

function Topbar({ currentPage, darkMode, onToggleTheme, onOpenMenu, onLogout, user }) {
  const [profileOpen, setProfileOpen] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationError, setNotificationError] = useState("");

  const loadNotifications = useCallback(async () => {
    try {
      const result = await managementRequest("get", "/notifications");
      setNotifications(result.notifications ?? []);
      setUnreadCount(result.unreadCount ?? 0);
      setNotificationError("");
    } catch (requestError) {
      setNotificationError(requestError.response?.data?.message ?? "Could not load notifications.");
    }
  }, []);

  useEffect(() => {
    if (user.role !== "Principal") loadNotifications();
  }, [loadNotifications, user.id, user.role]);

  async function markNotificationRead(notification) {
    try {
      const result = await managementRequest("patch", `/notifications/${notification.id}/read`, {});
      setNotifications((current) => current.map((item) =>
        item.id === notification.id ? result.notification : item));
      setUnreadCount((count) => Math.max(0, count - (notification.readAt ? 0 : 1)));
    } catch (requestError) {
      setNotificationError(requestError.response?.data?.message ?? "Could not update notification.");
    }
  }

  async function markAllNotificationsRead() {
    try {
      await managementRequest("patch", "/notifications/read-all", {});
      const now = new Date().toISOString();
      setNotifications((current) => current.map((item) => ({ ...item, readAt: item.readAt ?? now })));
      setUnreadCount(0);
    } catch (requestError) {
      setNotificationError(requestError.response?.data?.message ?? "Could not mark notifications as read.");
    }
  }

  async function handleLogout() {
    setLogoutError("");
    try {
      await onLogout();
    } catch {
      setLogoutError("Could not end the session. Check your connection and try again.");
    }
  }

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          aria-label="Open navigation"
          className="icon-button mobile-menu-button"
          onClick={onOpenMenu}
          type="button"
        >
          <Menu aria-hidden="true" size={20} />
        </button>
        <div className="breadcrumb">
          <span>Workspace</span>
          <span aria-hidden="true" className="breadcrumb-divider">/</span>
          <strong>{currentPage}</strong>
        </div>
      </div>
      <div className="topbar-actions">
        <HealthStatus />
        <span aria-hidden="true" className="topbar-separator" />
        {user.role !== "Principal" && (
          <div className="notification-wrap">
            <button
              aria-expanded={notificationsOpen}
              aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
              className="icon-button notification-button"
              onClick={() => setNotificationsOpen((open) => !open)}
              type="button"
            >
              <Bell aria-hidden="true" size={18} />
              {unreadCount > 0 && <span className="notification-count">{unreadCount > 99 ? "99+" : unreadCount}</span>}
            </button>
            {notificationsOpen && (
              <section aria-label="Notifications" className="notification-popover">
                <div className="notification-popover-heading">
                  <strong>Notifications</strong>
                  <button disabled={!unreadCount} onClick={markAllNotificationsRead} type="button">Mark all read</button>
                </div>
                {notificationError && <p className="notification-error" role="alert">{notificationError}</p>}
                {notifications.length === 0
                  ? <div className="notification-empty">You’re all caught up.</div>
                  : notifications.map((item) => (
                      <article className={`notification-item${item.readAt ? "" : " notification-item--unread"}`} key={item.id}>
                        <div><strong>{item.title}</strong><p>{item.message}</p><time>{new Date(item.createdAt).toLocaleString()}</time></div>
                        {!item.readAt && <button aria-label={`Mark ${item.title} as read`} onClick={() => markNotificationRead(item)} type="button">Read</button>}
                      </article>
                    ))}
              </section>
            )}
          </div>
        )}
        <button
          aria-label={`Switch to ${darkMode ? "light" : "dark"} mode`}
          className="icon-button"
          onClick={onToggleTheme}
          type="button"
        >
          {darkMode ? (
            <Sun aria-hidden="true" size={18} />
          ) : (
            <Moon aria-hidden="true" size={18} />
          )}
        </button>
        <div className="profile-wrap">
          <button
            aria-expanded={profileOpen}
            aria-haspopup="true"
            className="profile-button"
            onClick={() => setProfileOpen((open) => !open)}
            type="button"
          >
            <span className="profile-avatar">
              <UsersRound aria-hidden="true" size={17} />
            </span>
            <span className="profile-label">Account</span>
            {profileOpen ? (
              <X aria-hidden="true" className="profile-chevron" size={14} />
            ) : (
              <Menu aria-hidden="true" className="profile-chevron" size={14} />
            )}
          </button>
          {profileOpen && (
            <div className="profile-popover">
              <strong>{user.name}</strong>
              <span>{user.email}</span>
              <span className="profile-role">{user.role}</span>
              {logoutError && <span role="alert">{logoutError}</span>}
              <button className="profile-logout" onClick={handleLogout} type="button">
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

export default function AppShell({
  children,
  currentPage,
  darkMode,
  onToggleTheme,
  onLogout,
  user,
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className="app-shell">
      <Sidebar
        isOpen={sidebarOpen}
        onNavigate={() => setSidebarOpen(false)}
        user={user}
      />
      <div className="main-column">
        <Topbar
          currentPage={currentPage}
          darkMode={darkMode}
          onOpenMenu={() => setSidebarOpen(true)}
          onLogout={onLogout}
          onToggleTheme={onToggleTheme}
          user={user}
        />
        <main className={`page-content${currentPage === "My Profile" ? " page-content--profile" : ""}`}>
          {children}
        </main>
      </div>
    </div>
  );
}
