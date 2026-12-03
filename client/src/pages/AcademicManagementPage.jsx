import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BookOpenCheck,
  CalendarCheck2,
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from "lucide-react";
import { managementRequest } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";

const pageSize = 20;
const rosterPageSize = 100;
const today = new Date();
const localToday = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

function messageFrom(error, fallback) {
  return error.response?.data?.message ?? fallback;
}

function numberField(value) {
  return value === "" || value == null ? null : Number(value);
}

function blankAcademicRecord() {
  return {
    subjectId: "",
    semester: "",
    internalMarks: "",
    maxMarks: "",
    assignmentMarks: "",
    assignmentMaxMarks: "",
    assignmentsCompleted: "",
    assignmentsTotal: "",
    practicalMarks: "",
    practicalMaxMarks: "",
    backlog: "",
    academicRemarks: "",
    improvementRecommendations: "",
    previousPerformance: null,
  };
}

function blankSemesterResult() {
  return {
    semester: "",
    academicYear: "",
    percentage: "",
    result: "",
    sgpa: "",
    cgpa: "",
    remarks: "",
  };
}

function academicRecordForm(record) {
  return {
    ...record,
    subjectId: record.subject?.id ?? record.subjectId ?? "",
    semester: String(record.semester ?? ""),
    internalMarks: record.internalMarks == null ? "" : String(record.internalMarks),
    maxMarks: record.maxMarks == null ? "" : String(record.maxMarks),
    assignmentMarks: record.assignmentMarks == null ? "" : String(record.assignmentMarks),
    assignmentMaxMarks: record.assignmentMaxMarks == null ? "" : String(record.assignmentMaxMarks),
    assignmentsCompleted: record.assignmentsCompleted == null ? "" : String(record.assignmentsCompleted),
    assignmentsTotal: record.assignmentsTotal == null ? "" : String(record.assignmentsTotal),
    practicalMarks: record.practicalMarks == null ? "" : String(record.practicalMarks),
    practicalMaxMarks: record.practicalMaxMarks == null ? "" : String(record.practicalMaxMarks),
    backlog: record.backlog == null ? "" : String(record.backlog),
    academicRemarks: record.academicRemarks ?? "",
    improvementRecommendations: record.improvementRecommendations ?? "",
  };
}

function semesterResultForm(result) {
  return {
    ...result,
    semester: String(result.semester ?? ""),
    academicYear: String(result.academicYear ?? ""),
    percentage: result.percentage == null ? "" : String(result.percentage),
    sgpa: result.sgpa == null ? "" : String(result.sgpa),
    cgpa: result.cgpa == null ? "" : String(result.cgpa),
    result: result.result ?? "",
    remarks: result.remarks ?? "",
  };
}

function Pager({ page, pages, onChange, label }) {
  if (!pages || pages <= 1) return null;
  return (
    <div aria-label={label} className="academic-management-pager">
      <button disabled={page <= 1} onClick={() => onChange(page - 1)} type="button">
        <ChevronLeft aria-hidden="true" size={16} /> Previous
      </button>
      <span>Page {page} of {pages}</span>
      <button disabled={page >= pages} onClick={() => onChange(page + 1)} type="button">
        Next <ChevronRight aria-hidden="true" size={16} />
      </button>
    </div>
  );
}

export default function AcademicManagementPage() {
  const { user } = useAuth();
  const canManageAttendance = ["Admin", "HOD", "Faculty/Mentor"].includes(user.role);
  const canEditAcademics = ["Admin", "HOD", "Faculty/Mentor"].includes(user.role);
  const [activeTab, setActiveTab] = useState("attendance");
  const [departments, setDepartments] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [roster, setRoster] = useState([]);
  const [rosterOptions, setRosterOptions] = useState({ academicYears: [], sections: [] });
  const [rosterPagination, setRosterPagination] = useState(null);
  const [rosterPage, setRosterPage] = useState(1);
  const [departmentId, setDepartmentId] = useState(user.department ?? "");
  const [academicYear, setAcademicYear] = useState("");
  const [section, setSection] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [sessionDate, setSessionDate] = useState(localToday);
  const [sessionCode, setSessionCode] = useState("");
  const [sessionFilter, setSessionFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [studentFilter, setStudentFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [selectedAttendance, setSelectedAttendance] = useState({});
  const [attendanceResult, setAttendanceResult] = useState({ data: [], summary: null, pagination: null });
  const [attendancePage, setAttendancePage] = useState(1);
  const [editingAttendance, setEditingAttendance] = useState(null);
  const [academicStudentId, setAcademicStudentId] = useState("");
  const [academicRecords, setAcademicRecords] = useState([]);
  const [semesterResults, setSemesterResults] = useState([]);
  const [backlogCount, setBacklogCount] = useState("");
  const [loadingDepartments, setLoadingDepartments] = useState(true);
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [loadingAttendance, setLoadingAttendance] = useState(false);
  const [loadingAcademics, setLoadingAcademics] = useState(false);
  const [savingAttendance, setSavingAttendance] = useState(false);
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [savingAcademics, setSavingAcademics] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [optionsReloadKey, setOptionsReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoadingDepartments(true);
    const request = ["Admin", "Principal"].includes(user.role)
      ? managementRequest("get", "/departments", { status: "active", limit: 100 })
      : managementRequest("get", `/departments/${user.department}`);
    request
      .then((response) => {
        if (!active) return;
        const values = response.items ?? response.data ?? (response.department ? [response.department] : []);
        setDepartments(values);
      })
      .catch((requestError) => {
        if (active) setError(messageFrom(requestError, "Could not load department options."));
      })
      .finally(() => {
        if (active) setLoadingDepartments(false);
      });
    return () => {
      active = false;
    };
  }, [optionsReloadKey, user.department, user.role]);

  useEffect(() => {
    let active = true;
    setSubjects([]);
    if (!departmentId) return undefined;
    managementRequest("get", "/subjects", { departmentId })
      .then((response) => {
        if (active) setSubjects(response.data ?? []);
      })
      .catch((requestError) => {
        if (active) setError(messageFrom(requestError, "Could not load subject options."));
      });
    return () => {
      active = false;
    };
  }, [departmentId, optionsReloadKey]);

  useEffect(() => {
    let active = true;
    if (!departmentId) {
      setRoster([]);
      setRosterOptions({ academicYears: [], sections: [] });
      setRosterPagination(null);
      return undefined;
    }
    setLoadingRoster(true);
    managementRequest("get", "/attendance/management/students", {
      departmentId,
      page: rosterPage,
      pageSize: rosterPageSize,
      ...(academicYear ? { academicYear } : {}),
      ...(section ? { section } : {}),
    })
      .then((response) => {
        if (!active) return;
        setRoster(response.data ?? []);
        setRosterOptions(response.options ?? { academicYears: [], sections: [] });
        setRosterPagination(response.pagination ?? null);
      })
      .catch((requestError) => {
        if (active) setError(messageFrom(requestError, "Could not load the student roster."));
      })
      .finally(() => {
        if (active) setLoadingRoster(false);
      });
    return () => {
      active = false;
    };
  }, [academicYear, departmentId, optionsReloadKey, rosterPage, section]);

  const loadAttendance = useCallback(async () => {
    if (!departmentId) return;
    setLoadingAttendance(true);
    try {
      const response = await managementRequest("get", "/attendance/management", {
        departmentId,
        page: attendancePage,
        pageSize,
        ...(academicYear ? { academicYear } : {}),
        ...(section ? { section } : {}),
        ...(subjectId ? { subjectId } : {}),
        ...(sessionFilter ? { sessionCode: sessionFilter } : {}),
        ...(studentFilter ? { studentId: studentFilter } : {}),
        ...(fromDate ? { from: fromDate } : {}),
        ...(toDate ? { to: toDate } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
      });
      setAttendanceResult(response);
    } catch (requestError) {
      setError(messageFrom(requestError, "Could not load attendance records."));
    } finally {
      setLoadingAttendance(false);
    }
  }, [
    academicYear,
    attendancePage,
    departmentId,
    fromDate,
    section,
    sessionFilter,
    statusFilter,
    studentFilter,
    subjectId,
    toDate,
  ]);

  useEffect(() => {
    loadAttendance();
  }, [loadAttendance, reloadKey]);

  useEffect(() => {
    let active = true;
    if (!academicStudentId) {
      setAcademicRecords([]);
      setSemesterResults([]);
      setBacklogCount("");
      setLoadingAcademics(false);
      return undefined;
    }
    setLoadingAcademics(true);
    setError("");
    managementRequest("get", `/students/${academicStudentId}/academics`)
      .then((response) => {
        if (!active) return;
        const data = response.data ?? {};
        setAcademicRecords((data.records ?? []).map(academicRecordForm));
        setSemesterResults((data.semesterResults ?? []).map(semesterResultForm));
        setBacklogCount(data.backlogCount == null ? "" : String(data.backlogCount));
      })
      .catch((requestError) => {
        if (active) setError(messageFrom(requestError, "Could not load this student's academic records."));
      })
      .finally(() => {
        if (active) setLoadingAcademics(false);
      });
    return () => {
      active = false;
    };
  }, [academicStudentId, canEditAcademics]);

  const currentStudent = useMemo(
    () => roster.find((student) => student.id === academicStudentId),
    [academicStudentId, roster],
  );

  function changeCohort(field, value) {
    setError("");
    setSuccess("");
    setRosterPage(1);
    setAttendancePage(1);
    setStudentFilter("");
    if (field === "departmentId") {
      setDepartmentId(value);
      setAcademicYear("");
      setSection("");
      setRosterPage(1);
      setAttendancePage(1);
      setAcademicStudentId("");
      setSelectedAttendance({});
      setSubjectId("");
    } else if (field === "academicYear") {
      setAcademicYear(value);
      setSelectedAttendance({});
      setAcademicStudentId("");
    } else {
      setSection(value);
      setSelectedAttendance({});
      setAcademicStudentId("");
    }
  }

  function updateAttendanceSelection(studentId, attended) {
    setSelectedAttendance((current) => ({ ...current, [studentId]: attended }));
  }

  async function submitAttendance(event) {
    event.preventDefault();
    setError("");
    setSuccess("");
    const records = Object.entries(selectedAttendance).map(([studentId, attended]) => ({
      studentId,
      attended,
    }));
    if (!academicYear || !section || !subjectId || !sessionDate || records.length === 0) {
      setError("Choose a department, year, section, subject, date, and at least one student.");
      return;
    }
    setSavingAttendance(true);
    try {
      const response = await managementRequest("post", "/attendance/management", {
        departmentId,
        academicYear: Number(academicYear),
        section,
        subjectId,
        sessionDate,
        sessionCode: sessionCode.trim(),
        records,
      });
      setSelectedAttendance({});
      setSuccess(`Attendance saved for ${response.created} student${response.created === 1 ? "" : "s"}.`);
      setReloadKey((current) => current + 1);
    } catch (requestError) {
      setError(messageFrom(requestError, "Could not save attendance."));
    } finally {
      setSavingAttendance(false);
    }
  }

  async function saveCorrection(event) {
    event.preventDefault();
    if (!editingAttendance) return;
    setError("");
    setSuccess("");
    setSavingCorrection(true);
    try {
      await managementRequest(
        "patch",
        `/students/${editingAttendance.studentId}/attendance/${editingAttendance.id}`,
        {
          attended: editingAttendance.attended,
          subjectId: editingAttendance.subjectId,
          sessionDate: editingAttendance.sessionDate,
          sessionCode: editingAttendance.sessionCode,
        },
      );
      setEditingAttendance(null);
      setSuccess("Attendance correction saved.");
      setReloadKey((current) => current + 1);
    } catch (requestError) {
      setError(messageFrom(requestError, "Could not correct this attendance record."));
    } finally {
      setSavingCorrection(false);
    }
  }

  function updateRecord(index, field, value) {
    setAcademicRecords((current) => current.map((record, itemIndex) =>
      itemIndex === index ? { ...record, [field]: value } : record));
  }

  function updateSemesterResult(index, field, value) {
    setSemesterResults((current) => current.map((result, itemIndex) =>
      itemIndex === index ? { ...result, [field]: value } : result));
  }

  async function saveAcademicRecords(event) {
    event.preventDefault();
    if (!academicStudentId) return;
    setError("");
    setSuccess("");
    const nonEmptyResults = semesterResults.filter((result) =>
      Object.entries(result).some(([field, value]) => field !== "id" && String(value ?? "").trim() !== ""));
    const payload = {
      records: academicRecords.map((record) => ({
        subjectId: record.subjectId,
        semester: Number(record.semester),
        internalMarks: numberField(record.internalMarks),
        maxMarks: numberField(record.maxMarks),
        assignmentMarks: numberField(record.assignmentMarks),
        assignmentMaxMarks: numberField(record.assignmentMaxMarks),
        assignmentsCompleted: numberField(record.assignmentsCompleted),
        assignmentsTotal: numberField(record.assignmentsTotal),
        practicalMarks: numberField(record.practicalMarks),
        practicalMaxMarks: numberField(record.practicalMaxMarks),
        backlog: record.backlog === "" ? null : record.backlog === "true",
        academicRemarks: record.academicRemarks.trim() || null,
        improvementRecommendations: record.improvementRecommendations.trim() || null,
        ...(record.previousPerformance !== undefined
          ? { previousPerformance: record.previousPerformance }
          : {}),
      })),
      semesterResults: nonEmptyResults.map((result) => ({
        semester: Number(result.semester),
        academicYear: Number(result.academicYear),
        percentage: numberField(result.percentage),
        result: result.result.trim() || null,
        sgpa: numberField(result.sgpa),
        cgpa: numberField(result.cgpa),
        remarks: result.remarks.trim() || null,
      })),
      backlogCount: numberField(backlogCount),
    };
    if (payload.records.some((record) => !record.subjectId || !Number.isInteger(record.semester))) {
      setError("Choose a subject and semester for every subject record.");
      return;
    }
    if (payload.semesterResults.some((result) =>
      !Number.isInteger(result.semester) || !Number.isInteger(result.academicYear))) {
      setError("Enter both the academic year and semester for every result.");
      return;
    }
    setSavingAcademics(true);
    try {
      const response = await managementRequest(
        "put",
        `/students/${academicStudentId}/academics`,
        payload,
      );
      const data = response.data ?? {};
      setAcademicRecords((data.records ?? []).map(academicRecordForm));
      setSemesterResults((data.semesterResults ?? []).map(semesterResultForm));
      setBacklogCount(data.backlogCount == null ? "" : String(data.backlogCount));
      setSuccess("Academic records saved and synchronized with the student portal.");
    } catch (requestError) {
      setError(messageFrom(requestError, "Could not save academic records."));
    } finally {
      setSavingAcademics(false);
    }
  }

  const selectedCount = Object.keys(selectedAttendance).length;
  const summary = attendanceResult.summary;
  const subjectSummary = attendanceResult.subjectSummary ?? [];
  const attendancePageCount = attendanceResult.pagination?.totalPages ?? 0;

  return (
    <div className="admin-page academic-management-page">
      <header className="admin-page-heading">
        <div>
          <div className="eyebrow eyebrow--muted">ACADEMIC SERVICES</div>
          <h1>Attendance &amp; academic records</h1>
          <p>{user.role === "Faculty/Mentor"
            ? "Manage class attendance and verified academic records for students assigned to you."
            : "Record class attendance and maintain verified academic information for student portal access."}</p>
        </div>
        <span className="data-source-label"><CalendarCheck2 aria-hidden="true" size={14} /> MongoDB records</span>
      </header>

      {success && <div className="form-message form-message--success" role="status">{success}</div>}
      {error && (
        <div className="form-message form-message--error" role="alert">
          <span>{error}</span>
          <button className="button button--secondary" onClick={() => {
            setError("");
            setOptionsReloadKey((value) => value + 1);
            setReloadKey((value) => value + 1);
          }} type="button">
            Retry
          </button>
        </div>
      )}

      <div aria-label="Academic management sections" className="academic-management-tabs" role="tablist">
        <button
          aria-selected={activeTab === "attendance"}
          className={activeTab === "attendance" ? "academic-management-tab academic-management-tab--active" : "academic-management-tab"}
          onClick={() => setActiveTab("attendance")}
          role="tab"
          type="button"
        >
          <CalendarCheck2 aria-hidden="true" size={16} /> Attendance
        </button>
        <button
          aria-selected={activeTab === "academics"}
          className={activeTab === "academics" ? "academic-management-tab academic-management-tab--active" : "academic-management-tab"}
          onClick={() => setActiveTab("academics")}
          role="tab"
          type="button"
        >
          <BookOpenCheck aria-hidden="true" size={16} /> Academic records
        </button>
      </div>

      <section aria-label="Student cohort filters" className="academic-management-panel">
        <div className="academic-management-filters">
          {["Admin", "Principal"].includes(user.role) && (
            <label>
              Department
              <select
                disabled={loadingDepartments}
                onChange={(event) => changeCohort("departmentId", event.target.value)}
                value={departmentId}
              >
                <option value="">Select department</option>
                {departments.map((department) => (
                  <option key={department.id} value={department.id}>{department.code} · {department.name}</option>
                ))}
              </select>
            </label>
          )}
          <label>
            Year of study
            <select onChange={(event) => changeCohort("academicYear", event.target.value)} value={academicYear}>
              <option value="">All years</option>
              {rosterOptions.academicYears.map((year) => <option key={year} value={year}>Year {year}</option>)}
            </select>
          </label>
          <label>
            Section
            <select onChange={(event) => changeCohort("section", event.target.value)} value={section}>
              <option value="">All sections</option>
              {rosterOptions.sections.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          </label>
          <label>
            Subject
            <select disabled={!departmentId} onChange={(event) => {
              setSubjectId(event.target.value);
              setAttendancePage(1);
            }} value={subjectId}>
              <option value="">All subjects</option>
              {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.code} · {subject.name}</option>)}
            </select>
          </label>
        </div>
      </section>

      {activeTab === "attendance" ? (
        <>
          <section aria-label="Attendance summary" className="academic-management-summary">
            <article><span>Total recorded classes</span><strong>{summary?.totalClasses ?? 0}</strong></article>
            <article><span>Classes attended</span><strong>{summary?.attendedClasses ?? 0}</strong></article>
            <article><span>Classes absent</span><strong>{summary?.absentClasses ?? 0}</strong></article>
            <article><span>Attendance rate</span><strong>{summary?.percentage == null ? "Not available" : `${summary.percentage.toFixed(1)}%`}</strong></article>
            <article><span>Eligibility</span><strong>{summary?.eligibilityStatus === "eligible" ? "Eligible" : summary?.eligibilityStatus === "shortage" ? "Shortage" : summary?.eligibilityStatus === "unconfigured" ? "Rule not configured" : "No records"}</strong></article>
          </section>

          <section aria-labelledby="managed-subject-summary-heading" className="management-panel">
            <div className="panel-heading">
              <div><div className="eyebrow eyebrow--muted">SUBJECT BREAKDOWN</div><h2 id="managed-subject-summary-heading">Subject-wise attendance</h2></div>
            </div>
            {subjectSummary.length === 0 ? (
              <div className="empty-state">Subject attendance summaries will appear when matching records are available.</div>
            ) : (
              <div className="table-scroll">
                <table className="management-table">
                  <thead><tr><th scope="col">Subject</th><th scope="col">Classes conducted</th><th scope="col">Attended</th><th scope="col">Absent</th><th scope="col">Attendance</th><th scope="col">Eligibility</th></tr></thead>
                  <tbody>
                    {subjectSummary.map((item) => (
                      <tr key={item.subjectId}>
                        <td><strong>{item.subject?.code ?? "Subject unavailable"}</strong><span className="table-subtext">{item.subject?.name ?? ""}</span></td>
                        <td>{item.totalClasses}</td>
                        <td>{item.attendedClasses}</td>
                        <td>{item.absentClasses}</td>
                        <td>{item.percentage == null ? "Not available" : `${item.percentage.toFixed(1)}%`}</td>
                        <td>{item.eligibilityStatus === "eligible" ? "Eligible" : item.eligibilityStatus === "shortage" ? "Shortage" : item.eligibilityStatus === "unconfigured" ? "Rule not configured" : "No records"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {canManageAttendance && <section aria-labelledby="attendance-entry-heading" className="management-panel">
            <div className="panel-heading">
              <div>
                <div className="eyebrow eyebrow--muted">CLASS SESSION</div>
                <h2 id="attendance-entry-heading">Record attendance</h2>
              </div>
              <span className="table-subtext">{selectedCount} selected</span>
            </div>
            <div className="academic-management-filters academic-management-filters--session">
              <label>
                Session date
                <input max={localToday} onChange={(event) => setSessionDate(event.target.value)} type="date" value={sessionDate} />
              </label>
              <label>
                Class session
                <input maxLength="40" onChange={(event) => setSessionCode(event.target.value)} placeholder="e.g. Lecture 1" required value={sessionCode} />
              </label>
              <label>
                Student record filter
                <select onChange={(event) => {
                  setStudentFilter(event.target.value);
                  setAttendancePage(1);
                }} value={studentFilter}>
                  <option value="">Entire selected cohort</option>
                  {roster.map((student) => <option key={student.id} value={student.id}>{student.studentId} · {student.name}</option>)}
                </select>
              </label>
            </div>
            <form onSubmit={submitAttendance}>
              {loadingRoster ? (
                <div className="loading-panel" role="status">Loading enrolled students…</div>
              ) : !departmentId ? (
                <div className="empty-state">Select a department to load the student roster.</div>
              ) : roster.length === 0 ? (
                <div className="empty-state">No active enrolled students match this department and cohort.</div>
              ) : (
                <>
                  <div className="table-scroll">
                    <table className="management-table academic-roster-table">
                      <thead><tr><th scope="col">Student</th><th scope="col">Year / section</th><th scope="col">Attendance</th></tr></thead>
                      <tbody>
                        {roster.map((student) => (
                          <tr key={student.id}>
                            <td><strong>{student.name}</strong><span className="table-subtext">{student.studentId}</span></td>
                            <td>Year {student.academicYear} · Section {student.section || "—"}</td>
                            <td>
                              <label className="academic-attendance-choice">
                                <input
                                  aria-label={`Include ${student.name} in this attendance session`}
                                  checked={Object.hasOwn(selectedAttendance, student.id)}
                                  onChange={(event) => {
                                    if (!event.target.checked) {
                                      setSelectedAttendance((current) => {
                                        const next = { ...current };
                                        delete next[student.id];
                                        return next;
                                      });
                                    } else {
                                      updateAttendanceSelection(student.id, true);
                                    }
                                  }}
                                  type="checkbox"
                                />
                                <span>Include</span>
                                {Object.hasOwn(selectedAttendance, student.id) && (
                                  <select
                                    aria-label={`${student.name} attendance status`}
                                    onChange={(event) => updateAttendanceSelection(student.id, event.target.value === "present")}
                                    value={selectedAttendance[student.id] ? "present" : "absent"}
                                  >
                                    <option value="present">Present</option>
                                    <option value="absent">Absent</option>
                                  </select>
                                )}
                              </label>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <Pager
                    label="Student roster pages"
                    onChange={setRosterPage}
                    page={rosterPagination?.page ?? 1}
                    pages={rosterPagination?.totalPages ?? 0}
                  />
                </>
              )}
              <div className="academic-management-actions">
                <span>Only Present and Absent are supported by the current attendance model.</span>
                <button className="primary-button" disabled={savingAttendance || loadingRoster || selectedCount === 0 || !subjectId || !sessionCode.trim() || !academicYear || !section} type="submit">
                  <Save aria-hidden="true" size={15} /> {savingAttendance ? "Saving attendance…" : "Save attendance"}
                </button>
              </div>
            </form>
          </section>}

          <section aria-labelledby="attendance-history-heading" className="management-panel">
            <div className="panel-heading">
              <div><div className="eyebrow eyebrow--muted">DATABASE HISTORY</div><h2 id="attendance-history-heading">Attendance records</h2></div>
              <button className="button button--secondary" disabled={loadingAttendance} onClick={loadAttendance} type="button">
                <RefreshCw aria-hidden="true" size={14} /> Refresh
              </button>
            </div>
            <div className="academic-management-filters">
              <label>From<input onChange={(event) => { setFromDate(event.target.value); setAttendancePage(1); }} type="date" value={fromDate} /></label>
              <label>To<input onChange={(event) => { setToDate(event.target.value); setAttendancePage(1); }} type="date" value={toDate} /></label>
              <label>Filter by class session<input maxLength="40" onChange={(event) => { setSessionFilter(event.target.value); setAttendancePage(1); }} placeholder="Lecture 1" value={sessionFilter} /></label>
              <label>Status
                <select onChange={(event) => { setStatusFilter(event.target.value); setAttendancePage(1); }} value={statusFilter}>
                  <option value="">All statuses</option><option value="present">Present</option><option value="absent">Absent</option>
                </select>
              </label>
            </div>
            {loadingAttendance ? (
              <div className="loading-panel" role="status">Loading attendance records…</div>
            ) : attendanceResult.data.length === 0 ? (
              <div className="empty-state">No attendance records match the selected filters.</div>
            ) : (
              <div className="table-scroll">
                <table className="management-table">
                  <thead><tr><th scope="col">Student</th><th scope="col">Subject</th><th scope="col">Class session</th><th scope="col">Session date</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
                  <tbody>
                    {attendanceResult.data.map((record) => (
                      <tr key={record.id}>
                        <td><strong>{record.student?.name ?? "Student unavailable"}</strong><span className="table-subtext">{record.student?.studentId ?? ""}</span></td>
                        <td>{record.subject?.code ?? "—"} · {record.subject?.name ?? "Subject unavailable"}</td>
                        <td>{record.sessionCode ?? "DEFAULT"}</td>
                        <td>{record.sessionDate}</td>
                        <td><span className={`academic-status-badge academic-status-badge--${record.status}`}>{record.status}</span></td>
                        <td>
                          {canManageAttendance ? (
                          <button
                            className="button button--secondary"
                            onClick={() => setEditingAttendance({
                              id: record.id,
                              studentId: record.studentId,
                              attended: record.attended,
                              subjectId: record.subjectId,
                              sessionDate: record.sessionDate,
                              sessionCode: record.sessionCode ?? "DEFAULT",
                            })}
                            type="button"
                          >
                            Correct
                          </button>
                          ) : <span className="table-subtext">View only</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pager
              label="Attendance record pages"
              onChange={setAttendancePage}
              page={attendanceResult.pagination?.page ?? attendancePage}
              pages={attendancePageCount}
            />
          </section>
        </>
      ) : (
        <section aria-labelledby="academic-editor-heading" className="management-panel">
          <div className="panel-heading">
            <div><div className="eyebrow eyebrow--muted">AUTHORIZED ACADEMIC ENTRY</div><h2 id="academic-editor-heading">Student academic record</h2></div>
          </div>
          <div className="academic-management-filters">
            <label>
              Student
              <select
                disabled={loadingRoster || roster.length === 0}
                onChange={(event) => {
                  setError("");
                  setSuccess("");
                  setAcademicStudentId(event.target.value);
                }}
                value={academicStudentId}
              >
                <option value="">Select an enrolled student</option>
                {roster.map((student) => <option key={student.id} value={student.id}>{student.studentId} · {student.name}</option>)}
              </select>
            </label>
            {currentStudent && <span className="academic-selected-student">Year {currentStudent.academicYear} · Semester {currentStudent.semester} · {currentStudent.section}</span>}
          </div>
          {!academicStudentId ? (
            <div className="empty-state">Select a student to view or update their academic records.</div>
          ) : loadingAcademics ? (
            <div className="loading-panel" role="status">Loading the student's official academic records…</div>
          ) : !canEditAcademics ? (
            <div className="academic-read-only-records">
              <p className="academic-data-note">Institutional results are read-only for your role.</p>
              {academicRecords.length === 0 && semesterResults.length === 0 ? (
                <div className="empty-state">No academic records are available for this student.</div>
              ) : (
                <>
                  {academicRecords.length > 0 && (
                    <div className="table-scroll">
                      <table className="management-table">
                        <thead><tr><th>Subject</th><th>Semester</th><th>Internal</th><th>Assignment marks</th><th>Assignments</th><th>Practical / lab</th><th>Backlog</th><th>Academic remarks</th><th>Recommendations</th></tr></thead>
                        <tbody>{academicRecords.map((record) => (
                          <tr key={record.id}>
                            <td>{record.subject?.code ?? "—"} · {record.subject?.name ?? "Subject unavailable"}</td>
                            <td>{record.semester}</td>
                            <td>{record.internalMarks == null || record.maxMarks == null ? "Not recorded" : `${record.internalMarks} / ${record.maxMarks}`}</td>
                            <td>{record.assignmentMarks == null || record.assignmentMaxMarks == null ? "Not recorded" : `${record.assignmentMarks} / ${record.assignmentMaxMarks}`}</td>
                            <td>{record.assignmentsCompleted == null || record.assignmentsTotal == null ? "Not recorded" : `${record.assignmentsCompleted} / ${record.assignmentsTotal}`}</td>
                            <td>{record.practicalMarks == null || record.practicalMaxMarks == null ? "Not recorded" : `${record.practicalMarks} / ${record.practicalMaxMarks}`}</td>
                            <td>{record.backlog == null ? "Not recorded" : record.backlog ? "Yes" : "No"}</td>
                            <td>{record.academicRemarks || "—"}</td><td>{record.improvementRecommendations || "—"}</td>
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>
                  )}
                  {semesterResults.length > 0 && (
                    <div className="table-scroll">
                      <table className="management-table">
                        <thead><tr><th>Academic year</th><th>Semester</th><th>Result</th><th>Percentage</th><th>SGPA</th><th>CGPA</th><th>Remarks</th></tr></thead>
                        <tbody>{semesterResults.map((result) => (
                          <tr key={result.id}>
                            <td>{result.academicYear}</td><td>{result.semester}</td>
                            <td>{result.result ?? "Not recorded"}</td>
                            <td>{result.percentage == null ? "Not recorded" : `${result.percentage}%`}</td>
                            <td>{result.sgpa ?? "Not recorded"}</td><td>{result.cgpa ?? "Not recorded"}</td>
                            <td>{result.remarks || "—"}</td>
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </div>
          ) : (
            <form className="academic-editor-form" onSubmit={saveAcademicRecords}>
              <div className="academic-editor-section">
                <div className="academic-editor-heading">
                  <div><h3>Subject marks and assignments</h3><p>Only recorded values are published to the student portal.</p></div>
                  <button className="button button--secondary" onClick={() => setAcademicRecords((current) => [...current, blankAcademicRecord()])} type="button"><Plus aria-hidden="true" size={15} /> Add subject</button>
                </div>
                {academicRecords.length === 0 ? <div className="empty-state">No subject records have been entered.</div> : (
                  <div className="academic-record-editor-list">
                    {academicRecords.map((record, index) => (
                      <fieldset className="academic-record-editor" key={record.id ?? `new-${index}`}>
                        <legend>Subject record {index + 1}</legend>
                        <label>Subject
                          <select onChange={(event) => updateRecord(index, "subjectId", event.target.value)} required value={record.subjectId}>
                            <option value="">Select subject</option>
                            {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.code} · {subject.name}</option>)}
                          </select>
                        </label>
                        <label>Semester<input max="20" min="1" onChange={(event) => updateRecord(index, "semester", event.target.value)} required type="number" value={record.semester} /></label>
                        <label>Internal marks<input max={numberField(record.maxMarks) ?? undefined} min="0" onChange={(event) => updateRecord(index, "internalMarks", event.target.value)} step="0.01" type="number" value={record.internalMarks} /></label>
                        <label>Maximum marks<input min="0.01" onChange={(event) => updateRecord(index, "maxMarks", event.target.value)} step="0.01" type="number" value={record.maxMarks} /></label>
                        <label>Assignment marks<input max={numberField(record.assignmentMaxMarks) ?? undefined} min="0" onChange={(event) => updateRecord(index, "assignmentMarks", event.target.value)} step="0.01" type="number" value={record.assignmentMarks} /></label>
                        <label>Maximum assignment marks<input min="0.01" onChange={(event) => updateRecord(index, "assignmentMaxMarks", event.target.value)} step="0.01" type="number" value={record.assignmentMaxMarks} /></label>
                        <label>Assignments completed<input min="0" onChange={(event) => updateRecord(index, "assignmentsCompleted", event.target.value)} step="1" type="number" value={record.assignmentsCompleted} /></label>
                        <label>Total assignments<input min="0" onChange={(event) => updateRecord(index, "assignmentsTotal", event.target.value)} step="1" type="number" value={record.assignmentsTotal} /></label>
                        <label>Practical / lab marks<input max={numberField(record.practicalMaxMarks) ?? undefined} min="0" onChange={(event) => updateRecord(index, "practicalMarks", event.target.value)} step="0.01" type="number" value={record.practicalMarks} /></label>
                        <label>Maximum practical / lab marks<input min="0.01" onChange={(event) => updateRecord(index, "practicalMaxMarks", event.target.value)} step="0.01" type="number" value={record.practicalMaxMarks} /></label>
                        <label>Backlog status
                          <select onChange={(event) => updateRecord(index, "backlog", event.target.value)} value={record.backlog}>
                            <option value="">Not recorded</option><option value="false">No backlog</option><option value="true">Backlog</option>
                          </select>
                        </label>
                        <label className="academic-record-editor__wide">Academic remarks<textarea maxLength="1000" onChange={(event) => updateRecord(index, "academicRemarks", event.target.value)} rows="2" value={record.academicRemarks} /></label>
                        <label className="academic-record-editor__wide">Improvement recommendations<textarea maxLength="1000" onChange={(event) => updateRecord(index, "improvementRecommendations", event.target.value)} rows="2" value={record.improvementRecommendations} /></label>
                        <button
                          aria-label={`Remove subject record ${index + 1}`}
                          className="academic-remove-button"
                          onClick={() => setAcademicRecords((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                          type="button"
                        >
                          <Trash2 aria-hidden="true" size={15} /> Remove
                        </button>
                      </fieldset>
                    ))}
                  </div>
                )}
              </div>

              <div className="academic-editor-section">
                <div className="academic-editor-heading">
                  <div><h3>Semester results</h3><p>Enter institution-approved results and GPA values; this page does not calculate them.</p></div>
                  <button className="button button--secondary" onClick={() => setSemesterResults((current) => [...current, blankSemesterResult()])} type="button"><Plus aria-hidden="true" size={15} /> Add result</button>
                </div>
                {semesterResults.map((result, index) => (
                  <fieldset className="academic-record-editor academic-result-editor" key={result.id ?? `result-${index}`}>
                    <legend>Semester result {index + 1}</legend>
                    <label>Academic year<input max="10" min="1" onChange={(event) => updateSemesterResult(index, "academicYear", event.target.value)} required type="number" value={result.academicYear} /></label>
                    <label>Semester<input max="20" min="1" onChange={(event) => updateSemesterResult(index, "semester", event.target.value)} required type="number" value={result.semester} /></label>
                    <label>Percentage<input max="100" min="0" onChange={(event) => updateSemesterResult(index, "percentage", event.target.value)} step="0.01" type="number" value={result.percentage} /></label>
                    <label>Outcome<input maxLength="40" onChange={(event) => updateSemesterResult(index, "result", event.target.value)} placeholder="Pass, distinction…" value={result.result} /></label>
                    <label>SGPA<input max="10" min="0" onChange={(event) => updateSemesterResult(index, "sgpa", event.target.value)} step="0.01" type="number" value={result.sgpa} /></label>
                    <label>CGPA<input max="10" min="0" onChange={(event) => updateSemesterResult(index, "cgpa", event.target.value)} step="0.01" type="number" value={result.cgpa} /></label>
                    <label className="academic-result-remarks">Academic remarks<textarea maxLength="500" onChange={(event) => updateSemesterResult(index, "remarks", event.target.value)} rows="2" value={result.remarks} /></label>
                    <button
                      aria-label={`Remove semester result ${index + 1}`}
                      className="academic-remove-button"
                      onClick={() => setSemesterResults((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                      type="button"
                    >
                      <Trash2 aria-hidden="true" size={15} /> Remove
                    </button>
                  </fieldset>
                ))}
              </div>

              <label className="academic-backlog-count">Official student backlog count
                <input min="0" onChange={(event) => setBacklogCount(event.target.value)} step="1" type="number" value={backlogCount} />
              </label>
              <div className="academic-management-actions">
                <span>Changes are audited and risk indicators are recalculated after saving.</span>
                <button className="primary-button" disabled={savingAcademics} type="submit">
                  <Save aria-hidden="true" size={15} /> {savingAcademics ? "Saving records…" : "Save academic records"}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {editingAttendance && (
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !savingCorrection) setEditingAttendance(null);
        }}>
          <section aria-labelledby="attendance-correction-heading" aria-modal="true" className="modal-card academic-correction-modal" role="dialog">
            <div className="panel-heading">
              <div><div className="eyebrow eyebrow--muted">AUDITED CHANGE</div><h2 id="attendance-correction-heading">Correct attendance</h2></div>
              <button aria-label="Close correction dialog" className="icon-button" disabled={savingCorrection} onClick={() => setEditingAttendance(null)} type="button">×</button>
            </div>
            <form className="management-form" onSubmit={saveCorrection}>
              <label>Status<select onChange={(event) => setEditingAttendance((current) => ({ ...current, attended: event.target.value === "present" }))} value={editingAttendance.attended ? "present" : "absent"}><option value="present">Present</option><option value="absent">Absent</option></select></label>
              <label>Subject<select onChange={(event) => setEditingAttendance((current) => ({ ...current, subjectId: event.target.value }))} required value={editingAttendance.subjectId}>{subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.code} · {subject.name}</option>)}</select></label>
              <label>Session date<input onChange={(event) => setEditingAttendance((current) => ({ ...current, sessionDate: event.target.value }))} required type="date" value={editingAttendance.sessionDate} /></label>
              <label>Class session<input maxLength="40" onChange={(event) => setEditingAttendance((current) => ({ ...current, sessionCode: event.target.value }))} required value={editingAttendance.sessionCode} /></label>
              <div className="form-actions">
                <button className="button button--secondary" disabled={savingCorrection} onClick={() => setEditingAttendance(null)} type="button">Cancel</button>
                <button className="primary-button" disabled={savingCorrection} type="submit">{savingCorrection ? "Saving…" : "Save correction"}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      <div className="academic-management-visually-hidden" aria-live="polite">
        {loadingAttendance ? "Updating attendance list." : `${attendanceResult.pagination?.total ?? 0} attendance records loaded.`}
      </div>
    </div>
  );
}
