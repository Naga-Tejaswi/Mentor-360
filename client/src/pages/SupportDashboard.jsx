import { useCallback, useEffect, useState } from "react";
import { Activity, Bell, CalendarClock, CircleAlert, ClipboardList, Check } from "lucide-react";
import { managementRequest } from "../api.js";

const emptyDashboard = {
  upcomingSessions: [],
  pendingRequests: [],
  overdueFollowUps: [],
  recentActivity: [],
  counts: {},
  trends: [],
};

function displayDate(value) {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "—" : parsed.toLocaleString();
}

export default function SupportDashboard({ principalView = false }) {
  const [dashboard, setDashboard] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [riskAssessments, setRiskAssessments] = useState([]);
  const [error, setError] = useState("");

  const loadData = useCallback(async () => {
    setError("");
    try {
      const [dashboardResponse, notificationResponse, riskResponse] = await Promise.all([
        managementRequest("get", "/support/dashboard"),
        principalView ? Promise.resolve({ data: [] }) : managementRequest("get", "/notifications"),
        principalView
          ? Promise.resolve({ data: [] })
          : managementRequest("get", "/support/risk-assessments"),
      ]);
      setDashboard({ ...emptyDashboard, ...(dashboardResponse.data ?? dashboardResponse) });
      setNotifications(notificationResponse.notifications ?? []);
      setRiskAssessments(riskResponse.data ?? []);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load support dashboard.");
    }
  }, [principalView]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function markRead(notification) {
    const id = notification.id ?? notification._id;
    try {
      await managementRequest("patch", `/notifications/${id}/read`, {});
      setNotifications((current) => current.map((item) =>
        (item.id ?? item._id) === id ? { ...item, readAt: new Date().toISOString(), read: true } : item));
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not mark notification as read.");
    }
  }

  if (!dashboard && !error) {
    return <div className="loading-panel" role="status">Loading support dashboard…</div>;
  }

  const counts = dashboard?.counts ?? {};
  const summaryCards = [
    { key: "pendingRequests", label: "Pending requests", icon: ClipboardList },
    { key: "overdueFollowups", label: "Overdue follow-ups", icon: CircleAlert },
    { key: "upcomingSessions", label: "Upcoming sessions", icon: CalendarClock },
  ];
  const principalCountCards = [
    ...Object.entries(counts.sessions ?? {}).map(([status, value]) => ({ key: `session-${status}`, label: `Sessions · ${status}`, value })),
    ...Object.entries(counts.requests ?? {}).map(([status, value]) => ({ key: `request-${status}`, label: `Requests · ${status}`, value })),
  ];
  const principalTrends = [
    ...(dashboard?.trends?.sessions ?? []).map((item) => ({ ...item, series: "Sessions" })),
    ...(dashboard?.trends?.requests ?? []).map((item) => ({ ...item, series: "Requests" })),
  ];

  return (
    <div className="admin-page phase6-page">
      <div className="admin-page-heading"><div><div className="eyebrow eyebrow--muted">{principalView ? "INSTITUTION OVERVIEW" : "STUDENT SUPPORT"}</div><h1>{principalView ? "Support trends" : "Support dashboard"}</h1><p>{principalView ? "Aggregated request trends without individual student records." : "Upcoming sessions, pending requests, and follow-up work."}</p></div><span className="data-source-label"><Activity size={14} /> LIVE DATA</span></div>
      {error && <div className="form-message form-message--error" role="alert">{error}</div>}

      <section aria-label="Support summary counts" className="admin-metric-grid phase6-metrics">
        {principalView
          ? principalCountCards.map(({ key, label, value }) => (
              <article className="admin-metric-card" key={key}><span className="admin-metric-icon admin-metric-icon--blue"><Activity size={18} /></span><span className="admin-metric-label">{label}</span><strong>{value}</strong><span className="admin-metric-caption">Aggregated institutional count</span></article>
            ))
          : summaryCards.map(({ key, label, icon: Icon }) => (
              <article className="admin-metric-card" key={key}><span className="admin-metric-icon admin-metric-icon--blue"><Icon size={18} /></span><span className="admin-metric-label">{label}</span><strong>{counts[key] ?? "—"}</strong><span className="admin-metric-caption">Current database count</span></article>
            ))}
      </section>

      {principalView && <section className="management-panel"><div className="panel-heading"><div><div className="eyebrow eyebrow--muted">30-DAY TREND</div><h2>Aggregated activity by day</h2></div></div>{principalTrends.length === 0 ? <div className="empty-state"><Activity size={22} /><strong>No trend data yet</strong><span>Aggregated session and request activity will appear here.</span></div> : <div className="table-scroll"><table className="management-table"><thead><tr><th>Date</th><th>Activity</th><th>Total</th></tr></thead><tbody>{principalTrends.map((item) => <tr key={`${item.series}-${item.date}`}><td>{item.date}</td><td>{item.series}</td><td>{item.count}</td></tr>)}</tbody></table></div>}</section>}

      {!principalView && (
        <>
          <div className="phase6-dashboard-grid">
            <section className="management-panel"><div className="panel-heading"><div><div className="eyebrow eyebrow--muted">SCHEDULE</div><h2>Upcoming mentoring meetings</h2></div></div>{dashboard?.upcomingSessions?.length ? <div className="phase6-card-list">{dashboard.upcomingSessions.map((session) => <article className="phase6-compact-row" key={session.id ?? session._id}><CalendarClock size={17} /><div><strong>{session.student?.name ?? session.studentName ?? "Student"}</strong><span>{session.type} · {displayDate(session.sessionDate)}</span></div></article>)}</div> : <div className="empty-state"><CalendarClock size={22} /><strong>No upcoming meetings</strong><span>Scheduled sessions will appear here.</span></div>}</section>
            <section className="management-panel"><div className="panel-heading"><div><div className="eyebrow eyebrow--muted">NEEDS ATTENTION</div><h2>Overdue follow-ups</h2></div></div>{dashboard?.overdueFollowups?.length ? <div className="phase6-card-list">{dashboard.overdueFollowups.map((item) => <article className="phase6-compact-row" key={item.sessionId}><CircleAlert size={17} /><div><strong>{item.student?.name ?? item.studentName ?? "Student"}</strong><span>Follow-up required · Due {displayDate(item.followUpDate)}</span></div></article>)}</div> : <div className="empty-state"><Check size={22} /><strong>No overdue follow-ups</strong><span>Overdue follow-up work will appear here.</span></div>}</section>
            <section className="management-panel"><div className="panel-heading"><div><div className="eyebrow eyebrow--muted">REQUEST QUEUE</div><h2>Pending requests</h2></div></div>{dashboard?.pendingRequests?.length ? <div className="phase6-card-list">{dashboard.pendingRequests.map((item) => <article className="phase6-compact-row" key={item.id ?? item._id}><ClipboardList size={17} /><div><strong>{item.subject}</strong><span>{item.student?.name ?? item.studentName ?? "Student"} · {item.status}</span></div></article>)}</div> : <div className="empty-state"><ClipboardList size={22} /><strong>No pending requests</strong><span>New assigned requests will appear here.</span></div>}</section>
              <section className="management-panel support-risk-dashboard">
                <div className="panel-heading"><div><div className="eyebrow eyebrow--muted">EARLY SUPPORT INDICATORS</div><h2>Student support needs</h2></div></div>
                <p className="support-risk-dashboard-note">Rule-based indicators to guide check-ins, not predictions or punitive decisions.</p>
                {riskAssessments.length === 0
                  ? <div className="empty-state"><Activity size={22} /><strong>No students in your authorized scope</strong><span>Risk assessments appear here only for students you are authorized to support.</span></div>
                  : <div className="support-risk-dashboard-list">{riskAssessments.map(({ student, assessment }) => (
                      <article className="support-risk-dashboard-row" key={student.id}>
                        <div><strong>{student.fullName}</strong><span>{student.studentId} · {assessment.category}</span></div>
                        <strong aria-label={assessment.score == null || assessment.maximumScore == null
                          ? "Insufficient Data"
                          : `Support-risk score ${assessment.score} out of ${assessment.maximumScore}`}>
                          {assessment.score == null || assessment.maximumScore == null
                            ? "—"
                            : `${assessment.score}/${assessment.maximumScore}`}
                        </strong>
                        <span>{assessment.status === "insufficient"
                          ? "Insufficient Data"
                          : assessment.contributingFactors.find((factor) => factor.points > 0)?.suggestions?.[0] ?? "Continue periodic support check-ins."}</span>
                      </article>
                    ))}</div>}
              </section>
              <section className="management-panel"><div className="panel-heading"><div><div className="eyebrow eyebrow--muted">ACTIVITY</div><h2>Recent support activity</h2></div></div>{dashboard?.recentActivity?.length ? <div className="activity-list">{dashboard.recentActivity.map((item) => <article className="activity-row" key={item.id ?? item._id}><span className="activity-icon"><Activity size={15} /></span><div className="activity-description"><strong>{item.title}</strong><span>{item.message}</span></div><time>{displayDate(item.createdAt)}</time></article>)}</div> : <div className="empty-state"><Activity size={22} /><strong>No recent activity</strong><span>Mentoring and request updates will appear here.</span></div>}</section>
          </div>
          <section className="management-panel"><div className="panel-heading"><div><div className="eyebrow eyebrow--muted">IN-APP</div><h2>Notifications</h2></div></div>{notifications.length === 0 ? <div className="empty-state"><Bell size={22} /><strong>No notifications</strong><span>Updates about your students and requests will appear here.</span></div> : <div className="activity-list">{notifications.map((item) => <article className="activity-row phase6-notification" key={item.id ?? item._id}><span className="activity-icon"><Bell size={15} /></span><div className="activity-description"><strong>{item.title}</strong><span>{item.message}</span><time>{displayDate(item.createdAt)}</time></div>{!item.read && !item.readAt && <button aria-label="Mark notification as read" className="table-icon-button" onClick={() => markRead(item)} type="button"><Check size={15} /></button>}</article>)}</div>}</section>
        </>
      )}
    </div>
  );
}
