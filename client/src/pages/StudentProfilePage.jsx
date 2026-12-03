import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowLeft,
  BookOpenCheck,
  CalendarCheck2,
  ClipboardList,
  FileText,
  GraduationCap,
  HeartPulse,
  MessageSquareText,
  Upload,
} from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { managementRequest } from "../api.js";
import MentoringSessionsPage from "./MentoringSessionsPage.jsx";
import StudentRequestsPage from "./StudentRequestsPage.jsx";
import FeedbackPage from "./FeedbackPage.jsx";

const AttendanceTrendChart = lazy(() => import("../components/AttendanceTrendChart.jsx"));

const tabDefinitions = [
  { id: "overview", label: "Overview", icon: Activity },
  { id: "attendance", label: "Attendance", icon: CalendarCheck2 },
  { id: "academics", label: "Academic Records", icon: BookOpenCheck },
  { id: "mentoring", label: "Mentoring History", icon: GraduationCap },
  { id: "requests", label: "Requests", icon: ClipboardList },
  { id: "feedback", label: "Feedback", icon: MessageSquareText },
  { id: "risk", label: "Risk Explanation", icon: HeartPulse },
];

function percentage(value) {
  return value == null ? "Not available" : `${Number(value).toFixed(1)}%`;
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString();
}

function emptyMessage(title, detail) {
  return (
    <div className="empty-state">
      <FileText aria-hidden="true" size={23} />
      <strong>{title}</strong>
      <span>{detail}</span>
    </div>
  );
}

function subjectIdFor(record) {
  return record.subjectId ?? record.subject?.id ?? record.subject?._id ?? record.subject ?? "";
}

function subjectNameFor(record) {
  return record.subject?.name ?? record.subjectName ?? record.subject?.code ?? "Subject";
}

export default function StudentProfilePage({ ownProfile = false, initialTab = "overview" }) {
  const { id: routeId } = useParams();
  const { user } = useAuth();
  const studentId = ownProfile ? user?.id : routeId;
  const [profile, setProfile] = useState(null);
  const [activeTab, setActiveTab] = useState(initialTab);
  const [attendance, setAttendance] = useState(null);
  const [attendanceCorrections, setAttendanceCorrections] = useState({});
  const [academics, setAcademics] = useState(null);
  const [subjects, setSubjects] = useState([]);
  const [attendanceFilter, setAttendanceFilter] = useState({ subjectId: "", from: "", to: "" });
  const [attendanceForm, setAttendanceForm] = useState({ subjectId: "", sessionDate: "", attended: "true" });
  const [attendanceCsv, setAttendanceCsv] = useState("");
  const [academicForm, setAcademicForm] = useState({
    subjectId: "",
    semester: "",
    internalMarks: "",
    maxMarks: "",
    assignmentsCompleted: "",
    assignmentsTotal: "",
    backlog: false,
    resultSemester: "",
    academicYear: "",
    percentage: "",
    result: "",
    backlogCount: "",
  });
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const subjectDepartmentId = profile?.student?.departmentId
    ?? profile?.student?.department?.id
    ?? profile?.student?.department?._id
    ?? profile?.student?.departmentInfo?.id
    ?? profile?.student?.departmentInfo?._id;

  const loadProfile = useCallback(async () => {
    if (!studentId) return;
    setLoading(true);
    setError("");
    try {
      const response = await managementRequest("get", `/students/${studentId}/360`);
      setProfile(response.data);
      setActiveTab((current) => response.data.availableTabs?.includes(current)
        ? current
        : response.data.availableTabs?.[0] ?? "overview");
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load the student profile.");
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!subjectDepartmentId) return;
    managementRequest("get", "/subjects", { departmentId: subjectDepartmentId })
      .then((response) => setSubjects(response.data ?? response.subjects ?? []))
      .catch((requestError) => {
        setError(requestError.response?.data?.message ?? "Could not load subjects.");
      });
  }, [subjectDepartmentId]);

  useEffect(() => {
    if (!studentId || activeTab !== "attendance") return;
    let active = true;
    managementRequest("get", `/students/${studentId}/attendance`, {
      ...(attendanceFilter.subjectId ? { subjectId: attendanceFilter.subjectId } : {}),
      ...(attendanceFilter.from ? { from: attendanceFilter.from } : {}),
      ...(attendanceFilter.to ? { to: attendanceFilter.to } : {}),
    })
      .then((response) => {
        if (active) setAttendance(response);
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.message ?? "Could not load attendance.");
      });
    return () => {
      active = false;
    };
  }, [activeTab, attendanceFilter, studentId]);

  useEffect(() => {
    if (!studentId || activeTab !== "academics") return;
    let active = true;
    managementRequest("get", `/students/${studentId}/academics`)
      .then((response) => {
        if (active) setAcademics(response.data);
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.message ?? "Could not load academic records.");
      });
    return () => {
      active = false;
    };
  }, [activeTab, studentId]);

  const student = profile?.student;
  const tabs = useMemo(
    () => tabDefinitions.filter((tab) => profile?.availableTabs?.includes(tab.id)),
    [profile?.availableTabs],
  );
  const attendanceRecords = attendance?.data ?? [];
  const chartRecords = [...attendanceRecords]
    .reverse()
    .map((record) => ({
      date: formatDate(record.sessionDate),
      attended: record.attended ? 100 : 0,
    }));
  const academicRecords = academics?.records ?? profile?.academicSummary?.records ?? [];
  const semesterResults = academics?.semesterResults ?? profile?.academicSummary?.semesterResults ?? [];

  function updateAcademicField(event) {
    const { name, value, type, checked } = event.target;
    setAcademicForm((current) => ({ ...current, [name]: type === "checkbox" ? checked : value }));
  }

  async function saveAttendance(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await managementRequest("post", `/students/${studentId}/attendance`, {
        subjectId: attendanceForm.subjectId,
        sessionDate: attendanceForm.sessionDate,
        attended: attendanceForm.attended === "true",
      });
      setMessage("Attendance record saved.");
      setAttendanceForm({ subjectId: "", sessionDate: "", attended: "true" });
      const response = await managementRequest("get", `/students/${studentId}/attendance`, attendanceFilter);
      setAttendance(response);
      await loadProfile();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not save attendance.");
    } finally {
      setSaving(false);
    }
  }

  async function importAttendance(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await managementRequest("post", `/students/${studentId}/attendance/import`, { csv: attendanceCsv });
      setMessage(`${response.imported ?? response.data?.length ?? 0} attendance records imported.`);
      setAttendanceCsv("");
      const refreshed = await managementRequest("get", `/students/${studentId}/attendance`, attendanceFilter);
      setAttendance(refreshed);
      await loadProfile();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Attendance import failed. Review the CSV and try again.");
    } finally {
      setSaving(false);
    }
  }

  async function correctAttendance(record) {
    const recordId = record.id ?? record._id;
    const attended = attendanceCorrections[recordId];
    if (attended === undefined || attended === String(record.attended)) return;
    const nextAttended = attended === "true";
    if (!window.confirm("Save this attendance correction? The change will be recorded in the audit trail.")) {
      return;
    }
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await managementRequest("patch", `/students/${studentId}/attendance/${recordId}`, {
        attended: nextAttended,
      });
      setMessage("Attendance correction saved and recorded.");
      const refreshed = await managementRequest("get", `/students/${studentId}/attendance`, attendanceFilter);
      setAttendance(refreshed);
      setAttendanceCorrections((current) => {
        const next = { ...current };
        delete next[recordId];
        return next;
      });
      await loadProfile();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not correct attendance.");
    } finally {
      setSaving(false);
    }
  }

  async function saveAcademicRecord(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const existingRecords = academicRecords.map((record) => ({
        subjectId: subjectIdFor(record),
        semester: record.semester,
        internalMarks: record.internalMarks ?? null,
        maxMarks: record.maxMarks ?? null,
        assignmentsCompleted: record.assignmentsCompleted ?? null,
        assignmentsTotal: record.assignmentsTotal ?? null,
        backlog: record.backlog == null ? null : Boolean(record.backlog),
      }));
      const existingResults = semesterResults.map((result) => ({
        semester: result.semester,
        academicYear: result.academicYear,
        percentage: result.percentage ?? null,
        result: result.result ?? null,
      }));
      const nextRecord = {
        subjectId: academicForm.subjectId,
        semester: Number(academicForm.semester),
        internalMarks: academicForm.internalMarks === "" ? null : Number(academicForm.internalMarks),
        maxMarks: academicForm.maxMarks === "" ? null : Number(academicForm.maxMarks),
        assignmentsCompleted: academicForm.assignmentsCompleted === "" ? null : Number(academicForm.assignmentsCompleted),
        assignmentsTotal: academicForm.assignmentsTotal === "" ? null : Number(academicForm.assignmentsTotal),
        backlog: academicForm.backlog,
      };
      const nextResult = academicForm.resultSemester ? {
        semester: Number(academicForm.resultSemester),
        academicYear: academicForm.academicYear === "" ? null : Number(academicForm.academicYear),
        percentage: academicForm.percentage === "" ? null : Number(academicForm.percentage),
        result: academicForm.result,
      } : null;
      const backlogCount = academicForm.backlogCount === ""
        ? academics?.backlogCount ?? profile.academicSummary?.backlogCount
        : Number(academicForm.backlogCount);
      const response = await managementRequest("put", `/students/${studentId}/academics`, {
        records: [...existingRecords, nextRecord],
        semesterResults: nextResult ? [...existingResults, nextResult] : existingResults,
        ...(backlogCount == null ? {} : { backlogCount }),
      });
      setAcademics(response.data);
      setAcademicForm((current) => ({
        ...current,
        subjectId: "",
        internalMarks: "",
        maxMarks: "",
        assignmentsCompleted: "",
        assignmentsTotal: "",
        backlog: false,
        resultSemester: "",
        academicYear: "",
        percentage: "",
        result: "",
      }));
      setMessage("Academic record saved and added to the audit trail.");
      await loadProfile();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not save academic record.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="loading-panel" role="status">Loading student profile…</div>;
  }

  if (!profile || !student) {
    return (
      <div className="admin-page">
        {!ownProfile && <Link className="text-link" to="/students"><ArrowLeft size={15} /> Back to students</Link>}
        {error && <div className="form-message form-message--error" role="alert">{error}</div>}
      </div>
    );
  }

  const studentName = student.fullName ?? student.name ?? "Student";
  const department = student.departmentInfo?.name ?? student.department?.name ?? student.departmentName ?? "Department not provided";
  const selectedTab = tabs.some((tab) => tab.id === activeTab) ? activeTab : tabs[0]?.id;

  return (
    <div className="admin-page student-360-page">
      {!ownProfile && <Link className="text-link" to="/students"><ArrowLeft size={15} /> Back to students</Link>}
      <div className="admin-page-heading">
        <div>
          <div className="eyebrow eyebrow--muted">STUDENT 360° PROFILE</div>
          <h1>{studentName}</h1>
          <p>{student.studentId} · {student.institutionalEmail ?? student.email} · {department}</p>
        </div>
        <span className="data-source-label"><Activity size={14} /> LIVE ACADEMIC DATA</span>
      </div>

      {error && <div className="form-message form-message--error" role="alert">{error}</div>}
      {message && <div className="form-message form-message--success" role="status">{message}</div>}

      <div aria-label="Student profile sections" className="student-360-tabs" role="tablist">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            aria-selected={selectedTab === id}
            className={`student-360-tab${selectedTab === id ? " student-360-tab--active" : ""}`}
            id={`tab-${id}`}
            key={id}
            onClick={() => {
              setActiveTab(id);
              setError("");
              setMessage("");
            }}
            role="tab"
            type="button"
          >
            <Icon aria-hidden="true" size={16} />
            {label}
          </button>
        ))}
      </div>

      {selectedTab === "overview" && (
        <section aria-labelledby="tab-overview" className="student-360-content" role="tabpanel">
          <div className="student-360-summary-grid">
            <article className="student-summary-card">
              <span>Attendance</span>
              <strong>{percentage(profile.attendanceSummary?.percentage)}</strong>
              <small>
                {profile.attendanceSummary?.attendedSessions ?? 0} attended of{" "}
                {profile.attendanceSummary?.conductedSessions ?? 0} conducted sessions
              </small>
            </article>
            <article className="student-summary-card">
              <span>Academic records</span>
              <strong>{profile.academicSummary?.records?.length ?? 0}</strong>
              <small>{profile.academicSummary?.backlogCount == null ? "Backlog data not entered" : `${profile.academicSummary.backlogCount} backlogs`}</small>
            </article>
            <article className="student-summary-card">
              <span>Mentoring history</span>
              <strong>{profile.mentoringHistory?.length ?? 0}</strong>
              <small>Recorded mentor assignments</small>
            </article>
          </div>
          {profile.attendanceSummary?.missingData && (
            <div className="data-note">Attendance data is incomplete or has not been entered for all conducted sessions.</div>
          )}
          <section aria-label="Student profile details" className="management-panel profile-panel">
            <dl className="details-list">
              <div><dt>Department</dt><dd>{department}</dd></div>
              <div><dt>Academic year</dt><dd>{student.academicYear ?? "Not provided"}</dd></div>
              <div><dt>Semester</dt><dd>{student.semester ?? "Not provided"}</dd></div>
              <div><dt>Section</dt><dd>{student.section ?? "Not provided"}</dd></div>
              <div><dt>Enrollment status</dt><dd>{student.enrollmentStatus ?? "Not provided"}</dd></div>
              <div><dt>Account status</dt><dd>{student.status ?? "Not provided"}</dd></div>
            </dl>
          </section>
          {profile.riskAssessment && (
            <section aria-label="Support-risk summary" className="student-support-risk-summary management-panel">
              <div>
                <span className="eyebrow eyebrow--muted">EARLY SUPPORT INDICATOR</span>
                <h2>{profile.riskAssessment.category}</h2>
                <p>
                  {profile.riskAssessment.score == null
                    ? "Insufficient verified information to calculate a score."
                    : profile.riskAssessment.maximumScore == null
                      ? "Score maximum is not available."
                      : `Support-risk score: ${profile.riskAssessment.score} / ${profile.riskAssessment.maximumScore}`}
                </p>
              </div>
              <span className="support-risk-score">{profile.riskAssessment.score ?? "—"}</span>
            </section>
          )}
        </section>
      )}

      {selectedTab === "attendance" && (
        <section aria-labelledby="tab-attendance" className="student-360-content" role="tabpanel">
          <div className="student-360-toolbar">
            <label>Subject
              <select aria-label="Filter by subject" value={attendanceFilter.subjectId} onChange={(event) => setAttendanceFilter((current) => ({ ...current, subjectId: event.target.value }))}>
                <option value="">All subjects</option>
                {subjects.map((subject) => <option key={subject.id ?? subject._id} value={subject.id ?? subject._id}>{subject.name ?? subject.code}</option>)}
              </select>
            </label>
            <label>From
              <input aria-label="Attendance from date" type="date" value={attendanceFilter.from} onChange={(event) => setAttendanceFilter((current) => ({ ...current, from: event.target.value }))} />
            </label>
            <label>To
              <input aria-label="Attendance to date" type="date" value={attendanceFilter.to} onChange={(event) => setAttendanceFilter((current) => ({ ...current, to: event.target.value }))} />
            </label>
          </div>
          <div className="student-360-summary-grid">
            <article className="student-summary-card"><span>Attendance percentage</span><strong>{percentage(attendance?.summary?.percentage ?? profile.attendanceSummary?.percentage)}</strong><small>Attended / conducted sessions</small></article>
            <article className="student-summary-card"><span>Conducted sessions</span><strong>{attendance?.summary?.conductedSessions ?? profile.attendanceSummary?.conductedSessions ?? 0}</strong><small>Within selected filters</small></article>
            <article className="student-summary-card"><span>Low attendance</span><strong>{attendance?.summary?.lowAttendance == null ? "Not available" : attendance.summary.lowAttendance ? "Review" : "No indicator"}</strong><small>Based on recorded attendance</small></article>
          </div>
          {attendance?.summary?.missingData && (
            <div className="data-note">Attendance data is missing or incomplete for the selected filters. A percentage is shown only when conducted sessions are known.</div>
          )}
          {chartRecords.length > 0 && (
            <section aria-label="Attendance history chart" className="management-panel student-chart-panel">
              <h2>Attendance history</h2>
              <div className="student-chart">
                <Suspense fallback={<div className="loading-panel" role="status">Loading attendance chart…</div>}>
                  <AttendanceTrendChart data={chartRecords} dataLabel="Session attended" />
                </Suspense>
              </div>
            </section>
          )}
          <section className="management-panel">
            <h2>Session records</h2>
            {attendanceRecords.length === 0 ? emptyMessage("No attendance records", "Attendance will appear after sessions are recorded.") : (
              <div className="table-scroll">
                <table className="management-table">
                  <thead><tr><th>Date</th><th>Subject</th><th>Status</th><th>Recorded by</th>{profile.permissions?.canRecordAttendance && <th>Correction</th>}</tr></thead>
                  <tbody>{attendanceRecords.map((record) => {
                    const recordId = record.id ?? record._id;
                    return <tr key={recordId}><td>{formatDate(record.sessionDate)}</td><td>{subjectNameFor(record)}</td><td>{record.attended ? "Attended" : "Absent"}</td><td>{record.recorder?.name ?? record.recordedBy?.name ?? "—"}</td>{profile.permissions?.canRecordAttendance && <td className="attendance-correction-cell"><select aria-label={`Correct attendance for ${formatDate(record.sessionDate)}`} value={attendanceCorrections[recordId] ?? String(record.attended)} onChange={(event) => setAttendanceCorrections((current) => ({ ...current, [recordId]: event.target.value }))}><option value="true">Attended</option><option value="false">Absent</option></select><button className="button button--secondary" disabled={saving || (attendanceCorrections[recordId] ?? String(record.attended)) === String(record.attended)} onClick={() => correctAttendance(record)} type="button">Save</button></td>}</tr>;
                  })}</tbody>
                </table>
              </div>
            )}
          </section>
          {profile.permissions?.canRecordAttendance && (
            <>
              <form className="management-panel student-entry-form" onSubmit={saveAttendance}>
                <h2>Record attendance</h2>
                <label>Subject
                  <select required value={attendanceForm.subjectId} onChange={(event) => setAttendanceForm((current) => ({ ...current, subjectId: event.target.value }))}>
                    <option value="">Select a subject</option>
                    {subjects.map((subject) => <option key={subject.id ?? subject._id} value={subject.id ?? subject._id}>{subject.name ?? subject.code}</option>)}
                  </select>
                </label>
                <label>Session date<input required type="date" value={attendanceForm.sessionDate} onChange={(event) => setAttendanceForm((current) => ({ ...current, sessionDate: event.target.value }))} /></label>
                <label>Attendance
                  <select value={attendanceForm.attended} onChange={(event) => setAttendanceForm((current) => ({ ...current, attended: event.target.value }))}>
                    <option value="true">Attended</option><option value="false">Absent</option>
                  </select>
                </label>
                <button className="button button--primary" disabled={saving} type="submit">{saving ? "Saving…" : "Save attendance"}</button>
              </form>
              <form className="management-panel student-entry-form student-csv-form" onSubmit={importAttendance}>
                <h2><Upload aria-hidden="true" size={17} /> Import attendance CSV</h2>
                <p>Required columns: <code>subjectCode,sessionDate,attended</code>.</p>
                <label>CSV data<textarea required value={attendanceCsv} onChange={(event) => setAttendanceCsv(event.target.value)} placeholder={"subjectCode,sessionDate,attended\nCS101,2026-10-30,true"} rows={5} /></label>
                <button className="button button--secondary" disabled={saving} type="submit">{saving ? "Importing…" : "Import CSV"}</button>
              </form>
            </>
          )}
        </section>
      )}

      {selectedTab === "academics" && (
        <section aria-labelledby="tab-academics" className="student-360-content" role="tabpanel">
          <section className="management-panel">
            <h2>Subject-wise academic records</h2>
            {academicRecords.length === 0 ? emptyMessage("No academic records yet", "Marks and assignment completion will appear when entered by an authorized staff member.") : (
              <div className="table-scroll">
                <table className="management-table">
                  <thead><tr><th>Subject</th><th>Semester</th><th>Internal marks</th><th>Assignments</th><th>Backlog</th></tr></thead>
                  <tbody>{academicRecords.map((record, index) => <tr key={record.id ?? record._id ?? `${subjectIdFor(record)}-${record.semester}-${index}`}><td>{subjectNameFor(record)}</td><td>{record.semester ?? "—"}</td><td>{record.internalMarks == null || record.maxMarks == null ? "Not entered" : `${record.internalMarks} / ${record.maxMarks}`}</td><td>{record.assignmentsCompleted == null || record.assignmentsTotal == null ? "Not entered" : `${record.assignmentsCompleted} / ${record.assignmentsTotal}`}</td><td>{record.backlog == null ? "Not entered" : record.backlog ? "Yes" : "No"}</td></tr>)}</tbody>
                </table>
              </div>
            )}
          </section>
          <section className="management-panel">
            <div className="panel-heading"><h2>Semester results</h2><span>Backlog count: {academics?.backlogCount ?? profile.academicSummary?.backlogCount ?? "Not entered"}</span></div>
            {semesterResults.length === 0 ? emptyMessage("No semester results", "Previous academic performance has not been entered.") : (
              <div className="table-scroll">
                <table className="management-table">
                  <thead><tr><th>Academic year</th><th>Semester</th><th>Percentage</th><th>Result</th></tr></thead>
                  <tbody>{semesterResults.map((result, index) => <tr key={result.id ?? result._id ?? `${result.semester}-${index}`}><td>{result.academicYear ?? "—"}</td><td>{result.semester}</td><td>{percentage(result.percentage)}</td><td>{result.result ?? "Not entered"}</td></tr>)}</tbody>
                </table>
              </div>
            )}
          </section>
          {profile.permissions?.canEditAcademic && (
            <form className="management-panel student-entry-form" onSubmit={saveAcademicRecord}>
              <h2>Add academic data</h2>
              <div className="student-entry-grid">
                <label>Subject<select required name="subjectId" value={academicForm.subjectId} onChange={updateAcademicField}><option value="">Select a subject</option>{subjects.map((subject) => <option key={subject.id ?? subject._id} value={subject.id ?? subject._id}>{subject.name ?? subject.code}</option>)}</select></label>
                <label>Subject semester<input required min="1" name="semester" type="number" value={academicForm.semester} onChange={updateAcademicField} /></label>
                <label>Internal marks<input min="0" name="internalMarks" required type="number" value={academicForm.internalMarks} onChange={updateAcademicField} /></label>
                <label>Maximum marks<input min="0" name="maxMarks" required type="number" value={academicForm.maxMarks} onChange={updateAcademicField} /></label>
                <label>Assignments completed<input min="0" name="assignmentsCompleted" type="number" value={academicForm.assignmentsCompleted} onChange={updateAcademicField} /></label>
                <label>Total assignments<input min="0" name="assignmentsTotal" type="number" value={academicForm.assignmentsTotal} onChange={updateAcademicField} /></label>
                <label className="student-checkbox-label"><input checked={academicForm.backlog} name="backlog" onChange={updateAcademicField} type="checkbox" /> Backlog for this subject</label>
                <label>Backlog count<input min="0" name="backlogCount" type="number" value={academicForm.backlogCount} onChange={updateAcademicField} placeholder="Leave blank if unknown" /></label>
                <label>Result semester<input min="1" name="resultSemester" type="number" value={academicForm.resultSemester} onChange={updateAcademicField} /></label>
                <label>Academic year<input min="1" name="academicYear" type="number" value={academicForm.academicYear} onChange={updateAcademicField} /></label>
                <label>Semester percentage<input max="100" min="0" name="percentage" type="number" value={academicForm.percentage} onChange={updateAcademicField} /></label>
                <label>Semester result<input maxLength="40" name="result" value={academicForm.result} onChange={updateAcademicField} placeholder="e.g. Pass" /></label>
              </div>
              <button className="button button--primary" disabled={saving} type="submit">{saving ? "Saving…" : "Save academic data"}</button>
            </form>
          )}
        </section>
      )}

      {selectedTab === "mentoring" && (
        <section aria-labelledby="tab-mentoring" className="student-360-content" role="tabpanel">
          <h2 className="student-360-section-heading">Mentoring session history</h2>
          <MentoringSessionsPage embedded />
        </section>
      )}

      {selectedTab === "requests" && (
        <section aria-labelledby="tab-requests" className="student-360-content" role="tabpanel">
          <h2 className="student-360-section-heading">Support requests</h2>
          <StudentRequestsPage embedded />
        </section>
      )}

      {selectedTab === "feedback" && (
        <section aria-labelledby="tab-feedback" className="student-360-content" role="tabpanel">
          <FeedbackPage embedded />
        </section>
      )}

      {selectedTab === "risk" && (
        <section aria-labelledby="tab-risk" className="student-360-content management-panel" role="tabpanel">
          <div className="support-risk-heading">
            <div>
              <span className="eyebrow eyebrow--muted">EXPLAINABLE RULE-BASED SCORE</span>
              <h2>{profile.riskAssessment?.category ?? "Insufficient Data"}</h2>
              <p>{profile.riskAssessment?.score == null
                ? "No score is calculated when any required source measure is unavailable."
                : profile.riskAssessment.maximumScore == null
                  ? "Score maximum is not available."
                  : `Score: ${profile.riskAssessment.score} / ${profile.riskAssessment.maximumScore}`}</p>
            </div>
            <span className="support-risk-version">
              Rule {profile.riskAssessment?.ruleVersion ?? "—"} · Updated {formatDate(profile.riskAssessment?.calculatedAt)}
            </span>
          </div>
          {profile.riskAssessment?.status === "insufficient" && (
            <div className="data-note">
              Insufficient data for a complete assessment. Missing measures:{" "}
              {(profile.riskAssessment.missingComponents ?? []).join(", ") || "required academic or attendance records"}.
              Missing information is not treated as zero risk.
            </div>
          )}
          <div className="support-risk-factors">
            {(profile.riskAssessment?.contributingFactors ?? []).map((factor) => (
              <article className="support-risk-factor" key={factor.component}>
                <div className="support-risk-factor-heading">
                  <strong>{factor.label}</strong>
                  <span>{factor.value == null ? "Not available" : `${factor.value}${factor.unit}`} · {factor.points == null ? "Not scored" : `${factor.points} points`}</span>
                </div>
                <p>{factor.explanation}</p>
                <ul>{factor.suggestions.map((suggestion) => <li key={suggestion}>{suggestion}</li>)}</ul>
              </article>
            ))}
          </div>
          <section aria-label="Scoring algorithm" className="support-risk-algorithm">
            <h3>How the score is calculated</h3>
            <p>Attendance contributes 0–40 points; internal assessment 0–30; assignment completion 0–15; and backlogs 0–10. Component points are added and capped at 100.</p>
            <p>Categories are Low (0–20), Moderate (21–45), High (46–70), and Very High Support Need (71–100).</p>
            <p>This explainable, rule-based score is an early-support indicator, not a prediction or a scientifically validated measure. It must not be used to punish students or make high-stakes decisions. Authorized staff can correct inaccurate attendance and academic source records.</p>
          </section>
        </section>
      )}
    </div>
  );
}
