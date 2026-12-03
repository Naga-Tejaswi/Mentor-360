import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Building2,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Download,
  GraduationCap,
  MessageSquareText,
  UsersRound,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Link } from "react-router-dom";
import { managementRequest } from "../api.js";

function dateInputValue(date) {
  return date.toISOString().slice(0, 10);
}

function initialFilters() {
  const today = new Date();
  const from = new Date(today);
  from.setDate(from.getDate() - 29);
  return { from: dateInputValue(from), to: dateInputValue(today), departmentId: "" };
}

function percentage(value) {
  return value == null ? "Not available" : `${value}%`;
}

function combineTrends(departments, key) {
  const points = new Map();
  for (const department of departments) {
    for (const row of department[key]?.trends ?? []) {
      const current = points.get(row.date) ?? { date: row.date };
      if (key === "attendance") {
        current.conducted = (current.conducted ?? 0) + row.conducted;
        current.attended = (current.attended ?? 0) + row.attended;
      } else {
        current.total = (current.total ?? 0) + row.total;
        current.completed = (current.completed ?? 0) + row.completed;
      }
      points.set(row.date, current);
    }
  }
  return [...points.values()].sort((left, right) => left.date.localeCompare(right.date));
}

function MetricCard({ label, value, caption, icon: Icon }) {
  return (
    <article className="admin-metric-card">
      <span className="admin-metric-icon admin-metric-icon--blue"><Icon size={18} /></span>
      <span className="admin-metric-label">{label}</span>
      <strong>{value}</strong>
      <span className="admin-metric-caption">{caption}</span>
    </article>
  );
}

function TrendPanel({ title, eyebrow, data, children, emptyText }) {
  return (
    <section className="management-panel leadership-chart-panel">
      <div className="panel-heading">
        <div><div className="eyebrow eyebrow--muted">{eyebrow}</div><h2>{title}</h2></div>
      </div>
      {data.length === 0
        ? <div className="empty-state"><BarChart3 size={22} /><strong>No trend data yet</strong><span>{emptyText}</span></div>
        : <div className="leadership-chart">{children}</div>}
    </section>
  );
}

export default function LeadershipDashboard({ principalView = false }) {
  const [filters, setFilters] = useState(initialFilters);
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reporting, setReporting] = useState(false);

  const loadDashboard = useCallback(async (nextFilters) => {
    setLoading(true);
    setError("");
    try {
      const endpoint = principalView ? "/dashboard/principal" : "/dashboard/hod";
      const response = await managementRequest("get", endpoint, {
        from: nextFilters.from,
        to: nextFilters.to,
        ...(principalView && nextFilters.departmentId
          ? { departmentId: nextFilters.departmentId }
          : {}),
      });
      setDashboard(response);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load the dashboard.");
    } finally {
      setLoading(false);
    }
  }, [principalView]);

  useEffect(() => {
    loadDashboard(filters);
  }, [filters, loadDashboard]);

  const departmentSummaries = useMemo(() => dashboard?.departmentSummaries ?? [], [dashboard]);
  const overall = dashboard?.overall;
  const attendanceTrends = useMemo(
    () => combineTrends(departmentSummaries, "attendance"),
    [departmentSummaries],
  );
  const mentoringTrends = useMemo(
    () => combineTrends(departmentSummaries, "mentoring"),
    [departmentSummaries],
  );
  const feedbackPeriods = useMemo(
    () => departmentSummaries.flatMap((department) =>
      department.feedback.trends.map((period) => ({
        ...period,
        label: `${department.departmentName} · ${period.academicYear} · ${period.semester}`,
      })),
    ),
    [departmentSummaries],
  );

  function updateFilter(event) {
    const { name, value } = event.target;
    setFilters((current) => ({ ...current, [name]: value }));
  }

  async function downloadReport() {
    setReporting(true);
    setError("");
    try {
      const csv = await managementRequest("get", "/dashboard/hod/report", {
        from: filters.from,
        to: filters.to,
      });
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `department-report-${filters.from}-to-${filters.to}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not generate the department report.");
    } finally {
      setReporting(false);
    }
  }

  const cards = principalView
    ? [
        { label: "Students", value: overall?.totals.students, caption: "Active student profiles", icon: GraduationCap },
        { label: "Faculty", value: overall?.totals.faculty, caption: "Active faculty profiles", icon: UsersRound },
        { label: "Departments", value: overall?.totals.departments, caption: "Departments in this view", icon: Building2 },
        { label: "Students requiring support", value: overall?.support.requiringAcademicSupport, caption: "Available high or very high indicators", icon: AlertTriangle },
        { label: "Open requests", value: overall?.requests.open, caption: "Created within the selected period", icon: MessageSquareText },
        { label: "Unresolved requests", value: overall?.requests.unresolved, caption: "Open or in progress", icon: ClipboardList },
        { label: "Mentoring completion", value: percentage(overall?.mentoring.completionRate), caption: `${overall?.mentoring.completed ?? 0} completed of ${overall?.mentoring.total ?? 0} sessions`, icon: CheckCircle2 },
        { label: "Attendance", value: percentage(overall?.attendance.percentage), caption: `${overall?.attendance.attendedSessions ?? 0} attended of ${overall?.attendance.conductedSessions ?? 0} sessions`, icon: CalendarDays },
      ]
    : [
        { label: "Students", value: overall?.totals.students, caption: "Active department profiles", icon: GraduationCap },
        { label: "Faculty", value: overall?.totals.faculty, caption: "Active department profiles", icon: UsersRound },
        { label: "Active mentor assignments", value: overall?.totals.activeMentorAssignments, caption: "Current assignments in this department", icon: Activity },
        { label: "Students requiring support", value: overall?.support.requiringAcademicSupport, caption: "Available high or very high indicators", icon: AlertTriangle },
        { label: "Open requests", value: overall?.requests.open, caption: "Created within the selected period", icon: MessageSquareText },
        { label: "Unresolved requests", value: overall?.requests.unresolved, caption: "Open or in progress", icon: ClipboardList },
        { label: "Overdue follow-ups", value: overall?.overdueFollowUps, caption: "Follow-ups currently past due", icon: CalendarDays },
        { label: "Mentoring completion", value: percentage(overall?.mentoring.completionRate), caption: `${overall?.mentoring.completed ?? 0} completed of ${overall?.mentoring.total ?? 0} sessions`, icon: CheckCircle2 },
        { label: "Attendance", value: percentage(overall?.attendance.percentage), caption: `${overall?.attendance.attendedSessions ?? 0} attended of ${overall?.attendance.conductedSessions ?? 0} sessions`, icon: CalendarDays },
      ];

  return (
    <div className="admin-page leadership-dashboard">
      <div className="admin-page-heading">
        <div>
          <div className="eyebrow eyebrow--muted">{principalView ? "INSTITUTION OVERVIEW" : "DEPARTMENT OVERVIEW"}</div>
          <h1>{principalView ? "Principal dashboard" : "HOD dashboard"}</h1>
          <p>{principalView
            ? "Institution-level indicators and department comparisons. Individual student records and confidential notes are not shown."
            : "Department-scoped student support, mentor workload, attendance, and request indicators."}</p>
        </div>
        <span className="data-source-label"><Activity size={14} /> LIVE DATABASE DATA</span>
      </div>

      <form className="leadership-filters management-panel" onSubmit={(event) => {
        event.preventDefault();
        loadDashboard(filters);
      }}>
        <label>From<input aria-label="From date" name="from" onChange={updateFilter} required type="date" value={filters.from} /></label>
        <label>To<input aria-label="To date" name="to" onChange={updateFilter} required type="date" value={filters.to} /></label>
        {principalView && (
          <label>Department
            <select aria-label="Department filter" name="departmentId" onChange={updateFilter} value={filters.departmentId}>
              <option value="">All departments</option>
              {(dashboard?.departmentOptions ?? departmentSummaries).map((department) => (
                <option key={department.departmentId} value={department.departmentId}>{department.departmentName}</option>
              ))}
            </select>
          </label>
        )}
        <button className="button button--primary" disabled={loading} type="submit">{loading ? "Updating…" : "Apply filters"}</button>
        {!principalView && (
          <button className="button button--secondary" disabled={reporting || loading} onClick={downloadReport} type="button">
            <Download size={16} /> {reporting ? "Generating…" : "Export department report"}
          </button>
        )}
      </form>

      {error && <div className="form-message form-message--error" role="alert">{error}</div>}
      {loading && !dashboard
        ? <div className="loading-panel" role="status">Loading dashboard…</div>
        : (
          <>
            <section aria-label={principalView ? "Institution summary" : "Department summary"} className="admin-metric-grid leadership-metrics">
              {cards.map((card) => <MetricCard key={card.label} {...card} />)}
            </section>

            <div className="leadership-chart-grid">
              <TrendPanel
                data={attendanceTrends}
                emptyText="Attendance records in this period will appear here."
                eyebrow="ATTENDANCE"
                title="Attendance trend"
              >
                <ResponsiveContainer height="100%" width="100%">
                  <LineChart data={attendanceTrends}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="date" />
                    <YAxis allowDecimals={false} />
                    <Tooltip />
                    <Legend />
                    <Line dataKey="attended" name="Attended sessions" stroke="var(--primary)" strokeWidth={2} />
                    <Line dataKey="conducted" name="Conducted sessions" stroke="var(--text-muted)" strokeWidth={2} />
                  </LineChart>
                </ResponsiveContainer>
              </TrendPanel>
              <TrendPanel
                data={mentoringTrends}
                emptyText="Mentoring sessions in this period will appear here."
                eyebrow="MENTORING"
                title="Mentoring activity"
              >
                <ResponsiveContainer height="100%" width="100%">
                  <LineChart data={mentoringTrends}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="date" />
                    <YAxis allowDecimals={false} />
                    <Tooltip />
                    <Legend />
                    <Line dataKey="total" name="Sessions" stroke="var(--primary)" strokeWidth={2} />
                    <Line dataKey="completed" name="Completed" stroke="var(--green)" strokeWidth={2} />
                  </LineChart>
                </ResponsiveContainer>
              </TrendPanel>
            </div>
            <TrendPanel
              data={feedbackPeriods}
              emptyText={`Only academic periods with at least ${overall?.feedback.minimumResponses ?? 5} responses are shown. Confidential comments are not included.`}
              eyebrow="AGGREGATED FEEDBACK"
              title="Feedback rating trend"
            >
              <ResponsiveContainer height="100%" width="100%">
                <BarChart data={feedbackPeriods}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="label" />
                  <YAxis domain={[0, 5]} />
                  <Tooltip />
                  <Bar dataKey="averageRating" name="Average rating" fill="var(--primary)" />
                </BarChart>
              </ResponsiveContainer>
            </TrendPanel>

            {principalView ? (
              <section className="management-panel leadership-chart-panel">
                <div className="panel-heading"><div><div className="eyebrow eyebrow--muted">DEPARTMENT COMPARISON</div><h2>Support and workload overview</h2></div></div>
                {departmentSummaries.length === 0
                  ? <div className="empty-state"><Building2 size={22} /><strong>No active departments</strong><span>Department comparisons will appear when departments have active records.</span></div>
                  : <div className="leadership-chart leadership-chart--wide">
                      <ResponsiveContainer height="100%" width="100%">
                        <BarChart data={departmentSummaries}>
                          <CartesianGrid strokeDasharray="3 3" />
                          <XAxis dataKey="departmentName" />
                          <YAxis allowDecimals={false} />
                          <Tooltip />
                          <Legend />
                          <Bar dataKey="totals.students" name="Students" fill="var(--primary)" />
                          <Bar dataKey="support.requiringAcademicSupport" name="Requiring support" fill="var(--warning)" />
                          <Bar dataKey="requests.unresolved" name="Unresolved requests" fill="var(--error)" />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>}
                <p className="leadership-privacy-note">Feedback analytics are withheld until at least {overall?.feedback.minimumResponses ?? 5} responses are available. Confidential comments and individual records are not included.</p>
                <div className="table-scroll">
                  <table className="management-table">
                    <thead><tr><th>Department</th><th>Students</th><th>Faculty</th><th>Assignments</th><th>Support needed</th><th>Attendance</th><th>Feedback</th></tr></thead>
                    <tbody>{departmentSummaries.map((department) => (
                      <tr key={department.departmentId}>
                        <td>{department.departmentName}</td>
                        <td>{department.totals.students}</td>
                        <td>{department.totals.faculty}</td>
                        <td>{department.totals.activeMentorAssignments}</td>
                        <td>{department.support.requiringAcademicSupport}</td>
                        <td>{percentage(department.attendance.percentage)}</td>
                        <td>{department.feedback.insufficientResponses
                          ? `Insufficient responses (${department.feedback.responseCount}/${department.feedback.minimumResponses})`
                          : `${department.feedback.averageRating}/5 (${department.feedback.responseCount})`}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </section>
            ) : (
              <>
                <section className="management-panel">
                  <div className="panel-heading"><div><div className="eyebrow eyebrow--muted">MENTOR ACTIVITY</div><h2>Workload and recent activity</h2></div></div>
                  {dashboard?.mentorWorkload?.length
                    ? <div className="table-scroll">
                        <table className="management-table">
                          <thead><tr><th>Mentor</th><th>Designation</th><th>Active mentees</th><th>Capacity</th><th>Sessions</th><th>Completed</th><th>Last activity</th></tr></thead>
                          <tbody>{dashboard.mentorWorkload.map((mentor) => (
                            <tr key={mentor.mentorId}><td>{mentor.mentorName}</td><td>{mentor.designation}</td><td>{mentor.activeMentees}</td><td>{mentor.maximumMentees}</td><td>{mentor.sessions}</td><td>{mentor.completedSessions}</td><td>{mentor.lastActivityAt ? new Date(mentor.lastActivityAt).toLocaleDateString() : "No activity in period"}</td></tr>
                          ))}</tbody>
                        </table>
                      </div>
                    : <div className="empty-state"><UsersRound size={22} /><strong>No active faculty records</strong><span>Mentor workload will appear when faculty profiles are active.</span></div>}
                </section>
                <section className="management-panel">
                  <div className="panel-heading"><div><div className="eyebrow eyebrow--muted">FOLLOW-UP QUEUE</div><h2>Overdue follow-ups</h2></div></div>
                  {dashboard?.overdueFollowUps?.length
                    ? <div className="phase6-card-list">{dashboard.overdueFollowUps.map((followUp, index) => (
                        <article className="phase6-compact-row" key={`${followUp.followUpDate}-${index}`}>
                          <CalendarDays size={17} />
                          <div>
                            <strong>{followUp.studentName}</strong>
                            <span>{followUp.type} · Mentor {followUp.mentorName} · Due {new Date(followUp.followUpDate).toLocaleDateString()}</span>
                          </div>
                        </article>
                      ))}</div>
                    : <div className="empty-state"><CheckCircle2 size={22} /><strong>No overdue follow-ups</strong><span>Past-due mentoring actions will appear here.</span></div>}
                  {(overall?.overdueFollowUps ?? 0) > (dashboard?.overdueFollowUps?.length ?? 0) && (
                    <p className="leadership-privacy-note">Showing the 50 most overdue items; {overall.overdueFollowUps} are currently overdue.</p>
                  )}
                </section>
                <section className="management-panel">
                  <div className="panel-heading"><div><div className="eyebrow eyebrow--muted">DEPARTMENT WORKSPACE</div><h2>Manage department activity</h2></div></div>
                  <div className="leadership-shortcuts">
                    <Link className="button button--secondary" to="/students">View students</Link>
                    <Link className="button button--secondary" to="/faculty">View faculty</Link>
                    <Link className="button button--secondary" to="/mentor-assignments">Monitor assignments</Link>
                    <Link className="button button--secondary" to="/requests">Review requests</Link>
                  </div>
                </section>
                <section className="management-panel">
                  <div className="panel-heading"><div><div className="eyebrow eyebrow--muted">AGGREGATED FEEDBACK</div><h2>Department feedback trend</h2></div></div>
                  {departmentSummaries[0]?.feedback.insufficientResponses
                    ? <div className="empty-state"><MessageSquareText size={22} /><strong>Insufficient response count</strong><span>{departmentSummaries[0].feedback.responseCount} responses; at least {departmentSummaries[0].feedback.minimumResponses} are required before showing an average.</span></div>
                    : <p className="leadership-feedback-summary">Average rating: {departmentSummaries[0]?.feedback.averageRating}/5 from {departmentSummaries[0]?.feedback.responseCount} responses. Ratings support reflection and are not definitive staff-performance measures.</p>}
                </section>
              </>
            )}
          </>
        )}
    </div>
  );
}
