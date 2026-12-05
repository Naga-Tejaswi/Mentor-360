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
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  MessageSquareText,
  Search,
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
  const [hodMonitoring, setHodMonitoring] = useState(null);
  const [hodMonitoringError, setHodMonitoringError] = useState("");
  const [hodMonitoringLoading, setHodMonitoringLoading] = useState(true);
  const [studentFilters, setStudentFilters] = useState({
    search: "",
    academicYear: "",
    section: "",
    mentorId: "",
    supportStatus: "",
    sortBy: "fullName",
    sortOrder: "asc",
  });
  const [studentPage, setStudentPage] = useState(1);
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

  useEffect(() => {
    if (principalView) return undefined;
    let active = true;
    setHodMonitoringLoading(true);
    setHodMonitoringError("");
    managementRequest("get", "/dashboard/hod/monitoring", {
      from: filters.from,
      to: filters.to,
      page: studentPage,
      pageSize: 15,
      ...Object.fromEntries(Object.entries(studentFilters).filter(([, value]) => value !== "")),
    })
      .then((response) => {
        if (active) setHodMonitoring(response);
      })
      .catch((requestError) => {
        if (active) {
          setHodMonitoringError(requestError.response?.data?.message ?? "Could not load department monitoring details.");
        }
      })
      .finally(() => {
        if (active) setHodMonitoringLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filters.from, filters.to, principalView, studentFilters, studentPage]);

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

  function updateStudentFilter(event) {
    const { name, value } = event.target;
    setStudentFilters((current) => ({ ...current, [name]: value }));
    setStudentPage(1);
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
    : hodMonitoring?.department
      ? [
          { label: "Total students", value: hodMonitoring.department.totalStudents, caption: "Active department profiles", icon: GraduationCap },
          { label: "Mentors & faculty", value: hodMonitoring.department.totalFaculty, caption: "Active faculty profiles", icon: UsersRound },
          { label: "Active student accounts", value: hodMonitoring.department.activeStudentAccounts, caption: "Linked accounts currently active", icon: CheckCircle2 },
          { label: "Average attendance", value: percentage(hodMonitoring.department.averageAttendancePercentage), caption: `Minimum required ${percentage(hodMonitoring.department.attendanceThresholdPercentage)}`, icon: CalendarDays },
          { label: "Attendance shortage", value: hodMonitoring.department.attendanceShortageStudents, caption: "Students below the configured threshold", icon: AlertTriangle },
          { label: "Average academic performance", value: percentage(hodMonitoring.department.averageAcademicPerformance), caption: "Latest recorded semester percentage", icon: BarChart3 },
          { label: "Students with backlogs", value: hodMonitoring.department.studentsWithBacklogs, caption: "From verified academic records", icon: ClipboardList },
          { label: "Requiring academic support", value: hodMonitoring.department.studentsRequiringAcademicSupport, caption: "High or very high available support indicators", icon: AlertTriangle },
          { label: "Pending support requests", value: hodMonitoring.department.pendingSupportRequests, caption: "Open or in progress", icon: MessageSquareText },
          { label: "Completed mentoring sessions", value: hodMonitoring.department.completedMentoringSessions, caption: `Of ${hodMonitoring.department.totalMentoringSessions} in the selected period`, icon: CheckCircle2 },
          { label: "No completed session in period", value: hodMonitoring.department.studentsWithoutCompletedMentoringInPeriod, caption: "A follow-up flag, not a policy-based risk rating", icon: CalendarDays },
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
  const sectionAttendance = (hodMonitoring?.reports?.sectionAttendance ?? []).map((row) => ({
    ...row,
    label: `Year ${row.academicYear} · ${row.section}`,
  }));

  return (
    <div className="admin-page leadership-dashboard">
      <div className="admin-page-heading">
        <div>
          <div className="eyebrow eyebrow--muted">{principalView ? "INSTITUTION OVERVIEW" : "DEPARTMENT OVERVIEW"}</div>
          <h1>{principalView ? "Principal dashboard" : "HOD dashboard"}</h1>
          <p>{principalView
            ? "Institution-level indicators and department comparisons. Individual student records and confidential notes are not shown."
            : hodMonitoring?.department
              ? `${hodMonitoring.department.departmentName} (${hodMonitoring.department.departmentCode}) · Department-scoped student support, mentor workload, attendance, and request indicators.`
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
      {hodMonitoringError && <div className="form-message form-message--error" role="alert">{hodMonitoringError}</div>}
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
                  <div className="panel-heading"><div><div className="eyebrow eyebrow--muted">MENTOR MONITORING</div><h2>Department mentors and faculty</h2></div></div>
                  {hodMonitoringLoading && !hodMonitoring
                    ? <div className="loading-panel" role="status">Loading mentor monitoring…</div>
                    : hodMonitoring?.mentors?.length
                    ? <div className="table-scroll">
                        <table className="management-table">
                          <thead><tr><th>Mentor</th><th>Faculty ID</th><th>Designation</th><th>Institutional email</th><th>Assigned students</th><th>Sessions completed</th><th>Sessions pending</th><th>Pending requests</th><th>Recent activity</th><th>Profile</th></tr></thead>
                          <tbody>{hodMonitoring.mentors.map((mentor) => (
                            <tr key={mentor.mentorId}>
                              <td>{mentor.mentorName}</td>
                              <td>{mentor.facultyId ?? "—"}</td>
                              <td>{mentor.designation ?? "—"}</td>
                              <td>{mentor.email ?? "—"}</td>
                              <td>{mentor.activeMentees}</td>
                              <td>{mentor.completedSessions}</td>
                              <td>{mentor.pendingSessions}</td>
                              <td>{mentor.pendingRequests}</td>
                              <td>{mentor.lastActivityAt ? new Date(mentor.lastActivityAt).toLocaleDateString() : "No activity in period"}</td>
                              <td><Link to={`/faculty/${mentor.facultyProfileId}`}>Review profile</Link></td>
                            </tr>
                          ))}</tbody>
                        </table>
                      </div>
                    : dashboard?.mentorWorkload?.length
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
                <section className="leadership-chart-grid" aria-label="Department reports">
                  <TrendPanel
                    data={hodMonitoring?.reports?.yearWiseStrength ?? []}
                    emptyText="Student strength will appear when active students are recorded."
                    eyebrow="STUDENT STRENGTH"
                    title="Year-wise student strength"
                  >
                    <ResponsiveContainer height="100%" width="100%">
                      <BarChart data={hodMonitoring?.reports?.yearWiseStrength ?? []}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="academicYear" />
                        <YAxis allowDecimals={false} />
                        <Tooltip />
                        <Bar dataKey="students" name="Students" fill="var(--primary)" />
                      </BarChart>
                    </ResponsiveContainer>
                  </TrendPanel>
                  <TrendPanel
                    data={sectionAttendance}
                    emptyText="Section attendance will appear when attendance is recorded in the selected date range."
                    eyebrow="SECTION ATTENDANCE"
                    title="Attendance by year and section"
                  >
                    <ResponsiveContainer height="100%" width="100%">
                      <BarChart data={sectionAttendance}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="label" />
                        <YAxis domain={[0, 100]} />
                        <Tooltip formatter={(value) => `${value}%`} />
                        <Bar dataKey="percentage" name="Attendance" fill="var(--green)" />
                      </BarChart>
                    </ResponsiveContainer>
                  </TrendPanel>
                  <TrendPanel
                    data={hodMonitoring?.reports?.subjectAttendance ?? []}
                    emptyText="Subject attendance will appear when class sessions are recorded in the selected date range."
                    eyebrow="SUBJECT ATTENDANCE"
                    title="Subject attendance overview"
                  >
                    <ResponsiveContainer height="100%" width="100%">
                      <BarChart data={hodMonitoring?.reports?.subjectAttendance ?? []}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="code" />
                        <YAxis domain={[0, 100]} />
                        <Tooltip formatter={(value) => `${value}%`} />
                        <Bar dataKey="percentage" name="Attendance" fill="var(--primary)" />
                      </BarChart>
                    </ResponsiveContainer>
                  </TrendPanel>
                  <TrendPanel
                    data={hodMonitoring?.reports?.academicPerformanceTrends ?? []}
                    emptyText="Semester results will appear when verified academic results are available."
                    eyebrow="ACADEMIC PERFORMANCE"
                    title="Academic performance trends"
                  >
                    <ResponsiveContainer height="100%" width="100%">
                      <LineChart data={hodMonitoring?.reports?.academicPerformanceTrends ?? []}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="label" />
                        <YAxis domain={[0, 100]} />
                        <Tooltip />
                        <Legend />
                        <Line dataKey="averagePercentage" name="Average percentage" stroke="var(--primary)" strokeWidth={2} />
                      </LineChart>
                    </ResponsiveContainer>
                  </TrendPanel>
                  <TrendPanel
                    data={hodMonitoring?.reports?.backlogStatistics ?? []}
                    emptyText="Backlog statistics will appear when academic records are available."
                    eyebrow="ACADEMIC SUPPORT"
                    title="Students with backlogs by year"
                  >
                    <ResponsiveContainer height="100%" width="100%">
                      <BarChart data={hodMonitoring?.reports?.backlogStatistics ?? []}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="academicYear" />
                        <YAxis allowDecimals={false} />
                        <Tooltip />
                        <Bar dataKey="studentsWithBacklogs" name="Students with backlogs" fill="var(--warning)" />
                      </BarChart>
                    </ResponsiveContainer>
                  </TrendPanel>
                  <section className="management-panel leadership-chart-panel">
                    <div className="panel-heading"><div><div className="eyebrow eyebrow--muted">STUDENT SUPPORT</div><h2>Risk indicators and requests</h2></div></div>
                    <div className="table-scroll">
                      <table className="management-table">
                        <thead><tr><th>Category / status</th><th>Students / requests</th></tr></thead>
                        <tbody>
                          {(hodMonitoring?.reports?.studentSupport?.riskCategories ?? []).map((row) => (
                            <tr key={`risk-${row.category}`}><td>{row.category}</td><td>{row.students}</td></tr>
                          ))}
                          {(hodMonitoring?.reports?.studentSupport?.requestsByStatus ?? []).map((row) => (
                            <tr key={`request-${row.status}`}><td>{row.status} requests</td><td>{row.count}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {!hodMonitoring?.reports?.studentSupport?.riskCategories?.length &&
                      !hodMonitoring?.reports?.studentSupport?.requestsByStatus?.length && (
                        <div className="empty-state"><MessageSquareText size={22} /><strong>No support data recorded</strong><span>Risk assessments and student requests will appear here when available.</span></div>
                      )}
                  </section>
                </section>
                <section className="management-panel">
                  <div className="panel-heading">
                    <div><div className="eyebrow eyebrow--muted">STUDENT MONITORING</div><h2>Department students</h2></div>
                    <span>{hodMonitoring?.pagination?.total ?? 0} matching records</span>
                  </div>
                  <div className="leadership-filters leadership-student-filters">
                    <label className="leadership-search"><span>Search students</span><div><Search size={16} /><input aria-label="Search students" name="search" onChange={updateStudentFilter} placeholder="Name, registration number, or email" value={studentFilters.search} /></div></label>
                    <label>Year of study
                      <select aria-label="Filter by year" name="academicYear" onChange={updateStudentFilter} value={studentFilters.academicYear}>
                        <option value="">All years</option>
                        {(hodMonitoring?.filters?.academicYears ?? []).map((year) => <option key={year} value={year}>Year {year}</option>)}
                      </select>
                    </label>
                    <label>Section
                      <select aria-label="Filter by section" name="section" onChange={updateStudentFilter} value={studentFilters.section}>
                        <option value="">All sections</option>
                        {(hodMonitoring?.filters?.sections ?? []).map((section) => <option key={section} value={section}>{section}</option>)}
                      </select>
                    </label>
                    <label>Mentor
                      <select aria-label="Filter by mentor" name="mentorId" onChange={updateStudentFilter} value={studentFilters.mentorId}>
                        <option value="">All mentors</option>
                        {(hodMonitoring?.filters?.mentors ?? []).map((mentor) => <option key={mentor.mentorId} value={mentor.mentorId}>{mentor.mentorName}</option>)}
                      </select>
                    </label>
                    <label>Support status
                      <select aria-label="Filter by support status" name="supportStatus" onChange={updateStudentFilter} value={studentFilters.supportStatus}>
                        <option value="">All statuses</option>
                        {(hodMonitoring?.filters?.supportStatuses ?? []).map((status) => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}
                      </select>
                    </label>
                    <label>Sort by
                      <select aria-label="Sort students by" name="sortBy" onChange={updateStudentFilter} value={studentFilters.sortBy}>
                        <option value="fullName">Name</option><option value="studentId">Registration number</option><option value="academicYear">Year</option><option value="section">Section</option>
                      </select>
                    </label>
                    <label>Order
                      <select aria-label="Sort order" name="sortOrder" onChange={updateStudentFilter} value={studentFilters.sortOrder}>
                        <option value="asc">Ascending</option><option value="desc">Descending</option>
                      </select>
                    </label>
                  </div>
                  {hodMonitoringLoading
                    ? <div className="loading-panel" role="status">Loading department students…</div>
                    : hodMonitoring?.students?.length
                      ? <>
                          <div className="table-scroll">
                            <table className="management-table">
                              <thead><tr><th>Student</th><th>Registration no.</th><th>Email</th><th>Year / Section</th><th>Semester</th><th>Mentor</th><th>Attendance</th><th>Academic performance</th><th>Backlogs</th><th>Mentoring in period</th><th>Support status</th><th>Account</th></tr></thead>
                              <tbody>{hodMonitoring.students.map((student) => (
                                <tr key={student.id}>
                                  <td><Link to={`/students/${student.id}`}>{student.name}</Link></td>
                                  <td>{student.studentId}</td>
                                  <td>{student.institutionalEmail}</td>
                                  <td>{student.academicYear} / {student.section ?? "—"}</td>
                                  <td>{student.semester ?? "—"}</td>
                                  <td>{student.assignedMentor?.name ?? "Unassigned"}</td>
                                  <td>{percentage(student.attendance.percentage)}{student.attendance.eligibilityStatus === "shortage" ? " · Shortage" : ""}</td>
                                  <td>{student.academicPerformance ? `${percentage(student.academicPerformance.percentage)} · SGPA ${student.academicPerformance.sgpa ?? "—"}` : "No results"}</td>
                                  <td>{student.backlogCount ?? "Not recorded"}</td>
                                  <td>
                                    {student.mentoring.completedSessionsInPeriod} completed
                                    {student.mentoring.lastSessionAtInPeriod
                                      ? ` · last ${new Date(student.mentoring.lastSessionAtInPeriod).toLocaleDateString()}`
                                      : " · no completed session in period"}
                                  </td>
                                  <td>{student.supportStatus}</td>
                                  <td>{student.accountStatus}</td>
                                </tr>
                              ))}</tbody>
                            </table>
                          </div>
                          <div className="leadership-pagination">
                            <span>Page {hodMonitoring.pagination.page} of {Math.max(hodMonitoring.pagination.totalPages, 1)}</span>
                            <div>
                              <button aria-label="Previous page" className="button button--secondary" disabled={studentPage <= 1 || hodMonitoringLoading} onClick={() => setStudentPage((page) => page - 1)} type="button"><ChevronLeft size={16} /> Previous</button>
                              <button aria-label="Next page" className="button button--secondary" disabled={studentPage >= hodMonitoring.pagination.totalPages || hodMonitoringLoading} onClick={() => setStudentPage((page) => page + 1)} type="button">Next <ChevronRight size={16} /></button>
                            </div>
                          </div>
                        </>
                      : <div className="empty-state"><GraduationCap size={22} /><strong>No students match these filters</strong><span>Try changing the search or filters, or add active student profiles to this department.</span></div>}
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
                    <Link className="button button--secondary" to="/announcements">Announcements &amp; observations</Link>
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
