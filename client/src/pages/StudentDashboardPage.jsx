import { useEffect, useState } from "react";
import {
  Bell,
  BookOpenCheck,
  CalendarCheck2,
  ClipboardList,
  HeartPulse,
} from "lucide-react";
import { Link } from "react-router-dom";
import { managementRequest } from "../api.js";

function attendanceLabel(value) {
  return value == null ? "Not available" : `${Number(value).toFixed(1)}%`;
}

export default function StudentDashboardPage() {
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    managementRequest("get", "/student/dashboard")
      .then(({ dashboard: result }) => {
        if (!active) return;
        if (!result?.profile) {
          setError("Your student dashboard data is incomplete. Contact your department administrator.");
          return;
        }
        setDashboard(result);
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.message ?? "Could not load your student dashboard.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) return <div className="loading-panel" role="status">Loading your student dashboard…</div>;
  if (error) return <div className="form-message form-message--error" role="alert">{error}</div>;
  if (!dashboard) return <div className="form-message form-message--error" role="alert">Your student dashboard could not be displayed.</div>;

  const { profile, attendanceSummary, latestAcademic, pendingRequestCount, unreadNotificationCount, riskAssessment } = dashboard;
  const recentAcademicRecords = [...(dashboard.academicRecords ?? [])]
    .sort((left, right) => new Date(right.updatedAt ?? 0) - new Date(left.updatedAt ?? 0))
    .slice(0, 3);
  const average = latestAcademic?.percentage;
  const academicResult = latestAcademic?.sgpa == null
    ? average == null ? "Not available" : `${Number(average).toFixed(1)}%`
    : `${Number(latestAcademic.sgpa).toFixed(2)} SGPA`;

  return (
    <div className="student-dashboard">
      <section className="student-welcome-banner">
        <div className="student-welcome-person">
          {profile.profilePhotoUrl
            ? <img alt={`${profile.fullName} profile`} className="student-profile-photo" src={profile.profilePhotoUrl} />
            : <span aria-hidden="true" className="student-profile-photo student-profile-photo--initials">{profile.fullName?.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase()}</span>}
          <div>
          <span className="student-welcome-eyebrow">MY STUDENT PORTAL</span>
          <h1>Welcome back, {profile.fullName}</h1>
          <p>Here’s your current academic and mentoring snapshot.</p>
          </div>
        </div>
        <div className="student-welcome-id">
          <span>STUDENT ID</span>
          <strong>{profile.studentId}</strong>
          <small>{profile.department?.name ?? "Department not assigned"}</small>
        </div>
      </section>

      <section aria-label="My profile summary" className="student-profile-summary">
        <div className="student-profile-summary-item">
          <span>Institutional email</span>
          <strong>{profile.institutionalEmail || "Not available"}</strong>
        </div>
        <div className="student-profile-summary-item">
          <span>Academic year</span>
          <strong>{profile.academicYear ?? "Not available"}</strong>
        </div>
        <div className="student-profile-summary-item">
          <span>Semester</span>
          <strong>{profile.semester ?? "Not available"}</strong>
        </div>
        <div className="student-profile-summary-item">
          <span>Section</span>
          <strong>{profile.section || "Not available"}</strong>
        </div>
      </section>

      <section aria-label="My academic and support summary" className="student-dashboard-metrics">
        <article className="student-dashboard-metric">
          <span className="student-dashboard-metric-icon student-dashboard-metric-icon--blue"><CalendarCheck2 size={19} /></span>
          <span>Overall attendance</span>
          <strong>{attendanceLabel(attendanceSummary?.percentage)}</strong>
          <small>{attendanceSummary?.conductedSessions == null
            ? "Session count not available"
            : attendanceSummary.conductedSessions === 0
              ? "No attendance records available"
              : `${attendanceSummary.conductedSessions} sessions recorded`}</small>
        </article>
        <article className="student-dashboard-metric">
          <span className="student-dashboard-metric-icon student-dashboard-metric-icon--violet"><BookOpenCheck size={19} /></span>
          <span>Latest semester result</span>
          <strong>{academicResult}</strong>
          <small>{latestAcademic
            ? `Year ${latestAcademic.academicYear}, semester ${latestAcademic.semester}${latestAcademic.cgpa == null ? "" : ` · CGPA ${Number(latestAcademic.cgpa).toFixed(2)}`}`
            : "No semester result entered"}</small>
        </article>
        <article className="student-dashboard-metric">
          <span className="student-dashboard-metric-icon student-dashboard-metric-icon--amber"><ClipboardList size={19} /></span>
          <span>Pending requests</span>
          <strong>{pendingRequestCount == null ? "Not available" : pendingRequestCount}</strong>
          <small>Open or in progress</small>
        </article>
        <article className="student-dashboard-metric">
          <span className="student-dashboard-metric-icon student-dashboard-metric-icon--green"><Bell size={19} /></span>
          <span>Unread notifications</span>
          <strong>{unreadNotificationCount == null ? "Not available" : unreadNotificationCount}</strong>
          <small>Updates for your account</small>
        </article>
        <Link aria-label="View support-risk explanation" className="student-dashboard-metric student-dashboard-risk-link" to="/student/risk-explanation">
          <span className="student-dashboard-metric-icon student-dashboard-metric-icon--violet"><HeartPulse size={19} /></span>
          <span>Support assessment</span>
          <strong>{riskAssessment?.score == null || riskAssessment.maximumScore == null
            ? "Not available"
            : `${riskAssessment.score}/${riskAssessment.maximumScore}`}</strong>
          <small>{riskAssessment?.category ?? "Assessment not available"} · View explanation</small>
        </Link>
      </section>

      <section aria-labelledby="student-dashboard-academics-heading" className="academic-panel student-dashboard-academics">
        <div className="academic-panel-heading academic-panel-heading--compact">
          <div>
            <h2 id="student-dashboard-academics-heading">Recent subject assessments</h2>
            <p>Assessment data most recently updated by your institution.</p>
          </div>
          <Link className="text-link" to="/student/academic-records">View academic records</Link>
        </div>
        {recentAcademicRecords.length === 0 ? (
          <div className="academic-empty-state">No subject assessment marks have been recorded yet.</div>
        ) : (
          <div className="academic-table-scroll">
            <table className="academic-results-table">
              <thead>
                <tr><th scope="col">Subject</th><th scope="col">Semester</th><th scope="col">Internal</th><th scope="col">Assignment marks</th><th scope="col">Practical / lab</th><th scope="col">Academic guidance</th></tr>
              </thead>
              <tbody>
                {recentAcademicRecords.map((record) => (
                  <tr key={record.id}>
                    <td><strong>{record.subject?.code ?? "Subject"}</strong><span>{record.subject?.name ?? "Name unavailable"}</span></td>
                    <td>{record.semester}</td>
                    <td>{record.internalMarks == null || record.maxMarks == null ? "Not recorded" : `${record.internalMarks} / ${record.maxMarks}`}</td>
                    <td>{record.assignmentMarks == null || record.assignmentMaxMarks == null ? "Not recorded" : `${record.assignmentMarks} / ${record.assignmentMaxMarks}`}</td>
                    <td>{record.practicalMarks == null || record.practicalMaxMarks == null ? "Not recorded" : `${record.practicalMarks} / ${record.practicalMaxMarks}`}</td>
                    <td>{record.improvementRecommendations || record.academicRemarks || "No guidance recorded"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
