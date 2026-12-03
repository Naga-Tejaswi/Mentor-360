import { useEffect, useState } from "react";
import {
  Activity,
  ArrowRight,
  BookOpenCheck,
  Building2,
  CalendarCheck2,
  ClipboardCheck,
  FileText,
  Network,
  UserRoundCog,
  UsersRound,
} from "lucide-react";
import { Link } from "react-router-dom";
import { managementRequest } from "../api.js";

const metricCards = [
  { key: "students", label: "Students", icon: UsersRound, tone: "blue" },
  { key: "faculty", label: "Faculty & mentors", icon: BookOpenCheck, tone: "violet" },
  { key: "departments", label: "Departments", icon: Building2, tone: "green" },
  { key: "activeAccounts", label: "Active accounts", icon: ClipboardCheck, tone: "amber" },
  { key: "activeMentorAssignments", label: "Active mentor assignments", icon: Activity, tone: "rose" },
  { key: "studentsWithoutMentors", label: "Students without mentors", icon: UsersRound, tone: "amber" },
  { key: "accountsRequiringAttention", label: "Inactive accounts", icon: UserRoundCog, tone: "rose" },
];

const adminModules = [
  { label: "Students", detail: "Profiles, attendance, and academic records", to: "/students", icon: UsersRound },
  { label: "Faculty", detail: "Faculty profiles and workload", to: "/faculty", icon: BookOpenCheck },
  { label: "Departments", detail: "Department and HOD settings", to: "/admin/departments", icon: Building2 },
  { label: "Accounts", detail: "Provision and manage sign-in accounts", to: "/admin/users", icon: UserRoundCog },
  { label: "Mentor assignments", detail: "Assign, reassign, and review capacity", to: "/mentor-assignments", icon: Network },
  { label: "Attendance & academics", detail: "Open a student profile to review records", to: "/students", icon: CalendarCheck2 },
  { label: "Reports", detail: "Filter and export authorized records", to: "/reports", icon: FileText },
  { label: "Audit logs", detail: "Review important administrative activity", to: "/admin/audit-logs", icon: ClipboardCheck },
];

function formatTime(value) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export default function AdminDashboard() {
  const [dashboard, setDashboard] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    managementRequest("get", "/admin/dashboard")
      .then((data) => {
        if (active) setDashboard(data);
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.message ?? "Could not load dashboard data.");
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="admin-page admin-dashboard-page">
      <div className="admin-page-heading">
        <div>
          <div className="eyebrow eyebrow--muted">ADMINISTRATION</div>
          <h1>Institution overview</h1>
          <p>Live counts from your institution records.</p>
        </div>
        <span className="data-source-label"><Activity size={14} /> LIVE DATA</span>
      </div>

      {error && <div className="form-message form-message--error" role="alert">{error}</div>}
      {!dashboard && !error && <div className="loading-panel" role="status">Loading dashboard data…</div>}

      {dashboard && (
        <>
          <section aria-label="Institution counts" className="admin-metric-grid">
            {metricCards.map(({ key, label, icon: Icon, tone }) => (
              <article className="admin-metric-card" key={key}>
                <span className={`admin-metric-icon admin-metric-icon--${tone}`}>
                  <Icon aria-hidden="true" size={19} />
                </span>
                <span className="admin-metric-label">{label}</span>
                <strong>{(dashboard.counts[key] ?? 0).toLocaleString()}</strong>
                <span className="admin-metric-caption">Current database count</span>
              </article>
            ))}
          </section>

          <section aria-labelledby="admin-modules-heading" className="admin-module-section">
            <div className="panel-heading">
              <div><div className="eyebrow eyebrow--muted">MANAGEMENT</div><h2 id="admin-modules-heading">Administrative workspaces</h2></div>
            </div>
            <div className="admin-module-grid">
              {adminModules.map(({ label, detail, to, icon: Icon }) => (
                <Link className="admin-module-card" key={label} to={to}>
                  <span><Icon aria-hidden="true" size={18} /></span>
                  <strong>{label}</strong>
                  <small>{detail}</small>
                  <ArrowRight aria-hidden="true" className="admin-module-arrow" size={15} />
                </Link>
              ))}
            </div>
          </section>

          <section aria-labelledby="admin-activity-heading" className="management-panel">
            <div className="panel-heading">
              <div>
                <div className="eyebrow eyebrow--muted">AUDIT TRAIL</div>
                <h2 id="admin-activity-heading">Recent administrative activity</h2>
              </div>
              <Link className="text-link" to="/admin/users">Manage accounts <ArrowRight size={14} /></Link>
            </div>
            {dashboard.recentActivity.length === 0 ? (
              <div className="empty-state">
                <Activity aria-hidden="true" size={23} />
                <strong>No administrative activity yet</strong>
                <span>Department and account changes will appear here.</span>
              </div>
            ) : (
              <div className="activity-list">
                {dashboard.recentActivity.map((event) => (
                  <article className="activity-row" key={event.id}>
                    <span className="activity-icon"><Activity aria-hidden="true" size={16} /></span>
                    <div className="activity-description">
                      <strong>{event.summary}</strong>
                      <span>{event.actor ? `${event.actor.name} · ${event.actor.role}` : "Former account"} · {event.action}</span>
                    </div>
                    <time dateTime={event.createdAt}>{formatTime(event.createdAt)}</time>
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
