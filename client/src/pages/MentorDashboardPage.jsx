import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  CalendarCheck,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  Eye,
  GraduationCap,
  HeartPulse,
  Pencil,
  Plus,
  Search,
  UsersRound,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import { managementRequest } from "../api.js";

const emptyForm = {
  fullName: "",
  studentId: "",
  institutionalEmail: "",
  academicYear: "1",
  semester: "1",
  section: "",
  course: "",
  personalEmail: "",
  phoneNumber: "",
  address: "",
};

const metricCards = [
  { key: "totalAssignedStudents", label: "Total assigned students", icon: UsersRound, tone: "blue" },
  { key: "activeStudents", label: "Active students", icon: CheckCircle2, tone: "green" },
  { key: "supportNeedStudents", label: "Requiring academic support", icon: HeartPulse, tone: "rose" },
  { key: "lowAttendanceStudents", label: "Low attendance", icon: CalendarCheck, tone: "amber" },
  { key: "pendingSupportRequests", label: "Pending support requests", icon: ClipboardList, tone: "blue" },
  { key: "upcomingSessions", label: "Upcoming mentoring sessions", icon: CalendarClock, tone: "green" },
  { key: "completedSessions", label: "Completed mentoring sessions", icon: GraduationCap, tone: "blue" },
];

function csvCell(value) {
  const text = value == null ? "" : String(value);
  return `"${text.replaceAll('"', '""')}"`;
}

function buildCsv(rows) {
  const columns = [
    ["Student name", "fullName"],
    ["Registration number", "studentId"],
    ["Institutional email", "institutionalEmail"],
    ["Department", (student) => student.departmentInfo?.name],
    ["Course", "course"],
    ["Year of study", "academicYear"],
    ["Section", "section"],
    ["Semester", "semester"],
    ["Assigned mentor", (student) => student.assignedMentor?.name],
    ["Attendance percentage", (student) => student.attendancePercentage],
    ["Academic performance", (student) => student.academicPerformance?.percentage],
    ["Account status", "accountStatus"],
  ];
  return [
    columns.map(([label]) => csvCell(label)).join(","),
    ...rows.map((student) => columns.map(([, field]) =>
      csvCell(typeof field === "function" ? field(student) : student[field]),
    ).join(",")),
  ].join("\r\n");
}

export default function MentorDashboardPage() {
  const [dashboard, setDashboard] = useState(null);
  const [result, setResult] = useState({ items: [], pagination: null, counts: null, filterOptions: {} });
  const [searchText, setSearchText] = useState("");
  const [filters, setFilters] = useState({ academicYear: "", section: "", semester: "", status: "" });
  const [sortBy, setSortBy] = useState("name");
  const [sortOrder, setSortOrder] = useState("asc");
  const [page, setPage] = useState(1);
  const [listLoading, setListLoading] = useState(true);
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [dialog, setDialog] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [setupLink, setSetupLink] = useState(null);

  const query = useMemo(() => ({
    page,
    limit: 20,
    search: searchText.trim(),
    sortBy,
    sortOrder,
    ...(filters.academicYear ? { academicYear: filters.academicYear } : {}),
    ...(filters.section ? { section: filters.section } : {}),
    ...(filters.semester ? { semester: filters.semester } : {}),
    ...(filters.status ? { status: filters.status } : {}),
  }), [filters, page, searchText, sortBy, sortOrder]);

  const loadDashboard = useCallback(async () => {
    setDashboardLoading(true);
    try {
      const data = await managementRequest("get", "/mentor/dashboard");
      setDashboard(data.counts);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load mentor dashboard metrics.");
    } finally {
      setDashboardLoading(false);
    }
  }, []);

  const loadStudents = useCallback(async () => {
    setListLoading(true);
    try {
      const data = await managementRequest("get", "/students", query);
      setResult({
        ...data,
        items: data.items ?? data.data ?? [],
        pagination: data.pagination ?? null,
      });
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load your assigned students.");
    } finally {
      setListLoading(false);
    }
  }, [query]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    const timer = window.setTimeout(loadStudents, searchText ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [loadStudents, searchText]);

  function openCreate() {
    setForm(emptyForm);
    setSetupLink(null);
    setError("");
    setMessage("");
    setDialog({ mode: "create" });
  }

  function openEdit(student) {
    setError("");
    setMessage("");
    setForm({
      fullName: student.fullName ?? "",
      studentId: student.studentId ?? "",
      institutionalEmail: student.institutionalEmail ?? "",
      academicYear: String(student.academicYear ?? ""),
      semester: String(student.semester ?? ""),
      section: student.section ?? "",
      course: student.course ?? "",
      personalEmail: student.profileInfo?.personalEmail ?? "",
      phoneNumber: student.profileInfo?.phoneNumber ?? student.profileInfo?.phone ?? "",
      address: student.profileInfo?.address ?? "",
    });
    setDialog({ mode: "edit", student });
  }

  async function saveStudent(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    const profileInfo = {
      ...(form.course.trim() ? { course: form.course.trim() } : {}),
      ...(form.personalEmail.trim() ? { personalEmail: form.personalEmail.trim() } : {}),
      ...(form.phoneNumber.trim() ? { phoneNumber: form.phoneNumber.trim() } : {}),
      ...(form.address.trim() ? { address: form.address.trim() } : {}),
    };
    try {
      if (dialog.mode === "create") {
        const created = await managementRequest("post", "/students", {
          studentId: form.studentId.trim(),
          fullName: form.fullName.trim(),
          institutionalEmail: form.institutionalEmail.trim(),
          academicYear: Number(form.academicYear),
          semester: Number(form.semester),
          section: form.section.trim(),
          ...(Object.keys(profileInfo).length ? { profileInfo } : {}),
        });
        const token = created.provisionedAccount?.passwordSetupToken;
        if (token) setSetupLink({
          email: created.provisionedAccount.user.email,
          url: `/set-password#token=${encodeURIComponent(token)}`,
        });
        setMessage("Student profile and login account created and assigned to you.");
      } else {
        await managementRequest("patch", `/students/${dialog.student.id}`, {
          fullName: form.fullName.trim(),
          academicYear: Number(form.academicYear),
          semester: Number(form.semester),
          section: form.section.trim(),
          profileInfo: {
            personalEmail: form.personalEmail.trim(),
            phoneNumber: form.phoneNumber.trim(),
            address: form.address.trim(),
          },
        });
        setMessage("Student profile updated.");
      }
      setDialog(null);
      await Promise.all([loadDashboard(), loadStudents()]);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not save this student.");
    } finally {
      setSaving(false);
    }
  }

  async function exportStudents() {
    setExporting(true);
    setError("");
    try {
      const exportQuery = {
        ...query,
        page: 1,
        limit: 100,
      };
      const firstPage = await managementRequest("get", "/students", exportQuery);
      const rows = [...(firstPage.items ?? firstPage.data ?? [])];
      const pages = firstPage.pagination?.pages ?? 1;
      for (let nextPage = 2; nextPage <= pages; nextPage += 1) {
        const next = await managementRequest("get", "/students", { ...exportQuery, page: nextPage });
        rows.push(...(next.items ?? next.data ?? []));
      }
      if (!rows.length) {
        setMessage("There are no assigned student records to export.");
        return;
      }
      const blob = new Blob([buildCsv(rows)], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "mentor-assigned-students.csv";
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not export assigned students.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="admin-page mentor-dashboard-page">
      <header className="admin-page-heading">
        <div>
          <div className="eyebrow eyebrow--muted">MENTOR WORKSPACE</div>
          <h1>Mentor dashboard</h1>
          <p>Monitor your assigned students, academic support needs, and mentoring activity.</p>
        </div>
        <span className="data-source-label"><Activity size={14} /> LIVE DATA</span>
      </header>

      {message && <div className="form-message form-message--success" role="status">{message}</div>}
      {error && <div className="form-message form-message--error" role="alert">{error}</div>}
      {setupLink && <div className="one-time-token"><CheckCircle2 size={17} /><div><strong>Student account activation</strong><span>{setupLink.email}</span><Link className="text-link" to={setupLink.url}>Open one-time password setup</Link><span>Share the short-lived setup link with the student through an institutionally approved secure channel. It is shown only once.</span></div></div>}

      <section aria-label="Mentor dashboard summary" className="admin-metric-grid mentor-dashboard-metrics">
        {metricCards.map(({ key, label, icon: Icon, tone }) => {
          const value = dashboard?.[key];
          const lowAttendanceUnconfigured = key === "lowAttendanceStudents" &&
            dashboard && dashboard.minimumAttendancePercentage == null;
          return (
            <article className="admin-metric-card" key={key}>
              <span className={`admin-metric-icon admin-metric-icon--${tone}`}><Icon size={18} /></span>
              <span className="admin-metric-label">{label}</span>
              <strong>{dashboardLoading ? "…" : lowAttendanceUnconfigured ? "—" : value ?? "—"}</strong>
              <span className="admin-metric-caption">
                {key === "lowAttendanceStudents"
                  ? lowAttendanceUnconfigured
                    ? "Attendance eligibility rule is not configured"
                    : `Below configured ${dashboard?.minimumAttendancePercentage}% minimum`
                  : "Current database count"}
              </span>
            </article>
          );
        })}
      </section>

      <section className="management-panel mentor-student-panel">
        <div className="panel-heading mentor-student-heading">
          <div><div className="eyebrow eyebrow--muted">STUDENT MANAGEMENT</div><h2>Assigned students</h2><p>Only students currently assigned to your mentor account are listed.</p></div>
          <div className="mentor-student-actions">
            <button className="button button--secondary" disabled={exporting || listLoading} onClick={exportStudents} type="button"><Download size={15} />{exporting ? "Exporting…" : "Export CSV"}</button>
            <button className="primary-button" onClick={openCreate} type="button"><Plus size={16} /> Add student</button>
          </div>
        </div>

        <div className="mentor-student-toolbar">
          <label className="mentor-search"><Search size={16} /><span className="sr-only">Search assigned students</span><input aria-label="Search by name, registration number, or email" onChange={(event) => { setSearchText(event.target.value); setPage(1); }} placeholder="Search name, registration number, or email" value={searchText} /></label>
          <label>Year<select aria-label="Filter by year" onChange={(event) => { setFilters((current) => ({ ...current, academicYear: event.target.value })); setPage(1); }} value={filters.academicYear}><option value="">All years</option>{Array.from({ length: 10 }, (_, index) => String(index + 1)).map((year) => <option key={year} value={year}>Year {year}</option>)}</select></label>
          <label>Section<select aria-label="Filter by section" onChange={(event) => { setFilters((current) => ({ ...current, section: event.target.value })); setPage(1); }} value={filters.section}><option value="">All sections</option>{(result.filterOptions?.sections ?? []).map((section) => <option key={section} value={section}>{section}</option>)}</select></label>
          <label>Semester<select aria-label="Filter by semester" onChange={(event) => { setFilters((current) => ({ ...current, semester: event.target.value })); setPage(1); }} value={filters.semester}><option value="">All semesters</option>{(result.filterOptions?.semesters ?? []).map((semester) => <option key={semester} value={semester}>Semester {semester}</option>)}</select></label>
          <label>Status<select aria-label="Filter by account status" onChange={(event) => { setFilters((current) => ({ ...current, status: event.target.value })); setPage(1); }} value={filters.status}><option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
          <label>Sort<select aria-label="Sort student records" onChange={(event) => setSortBy(event.target.value)} value={sortBy}><option value="name">Name</option><option value="registration">Registration</option><option value="year">Year</option><option value="semester">Semester</option></select></label>
          <button aria-label={`Sort ${sortOrder === "asc" ? "descending" : "ascending"}`} className="table-icon-button" onClick={() => setSortOrder((current) => current === "asc" ? "desc" : "asc")} type="button">{sortOrder === "asc" ? <ArrowUp size={15} /> : <ArrowDown size={15} />}</button>
        </div>

        {listLoading ? <div className="loading-panel" role="status">Loading assigned students…</div> : result.items.length === 0 ? (
          <div className="empty-state"><UsersRound size={23} /><strong>{searchText || Object.values(filters).some(Boolean) ? "No students match these filters" : "No assigned students yet"}</strong><span>{searchText || Object.values(filters).some(Boolean) ? "Try changing the search or filters." : "Students assigned to you will appear here. Use Add student to provision a student account."}</span></div>
        ) : (
          <div className="table-scroll">
            <table className="management-table mentor-student-table">
              <thead><tr><th>Student</th><th>Department / Course</th><th>Year / Section</th><th>Semester</th><th>Attendance</th><th>Academic performance</th><th>Mentor</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>{result.items.map((student) => (
                <tr key={student.id}>
                  <td><strong>{student.fullName}</strong><span className="table-subtext">{student.studentId} · {student.institutionalEmail}</span></td>
                  <td><strong>{student.departmentInfo?.name ?? "—"}</strong><span className="table-subtext">{student.course ?? "Course not recorded"}</span></td>
                  <td>{student.academicYear ?? "—"} · {student.section ?? "—"}</td>
                  <td>{student.semester ?? "—"}</td>
                  <td>{student.attendancePercentage == null ? <span className="table-subtext">No records</span> : `${student.attendancePercentage}%`}</td>
                  <td>{student.academicPerformance?.percentage != null ? `${student.academicPerformance.percentage}%` : student.academicPerformance?.sgpa != null ? `SGPA ${student.academicPerformance.sgpa}` : <span className="table-subtext">No result recorded</span>}</td>
                  <td>{student.assignedMentor?.name ?? "Unassigned"}<span className="table-subtext">{student.assignedMentor?.facultyId ?? ""}</span></td>
                  <td><span className={`status-badge status-badge--${student.accountStatus === "active" ? "active" : "inactive"}`}>{student.accountStatus ?? student.status}</span></td>
                  <td><div className="table-actions"><Link aria-label={`View ${student.fullName} profile`} className="table-icon-button" to={`/students/${student.id}`}><Eye size={15} /></Link><button aria-label={`Edit ${student.fullName}`} className="table-icon-button" onClick={() => openEdit(student)} type="button"><Pencil size={15} /></button></div></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        {result.pagination && <div className="pagination-row"><span>{result.pagination.total} assigned students · Page {result.pagination.page} of {Math.max(result.pagination.pages, 1)}</span><div><button aria-label="Previous page" className="button button--secondary" disabled={page <= 1 || listLoading} onClick={() => setPage((current) => Math.max(1, current - 1))} type="button"><ChevronLeft size={15} /> Previous</button><button aria-label="Next page" className="button button--secondary" disabled={page >= result.pagination.pages || listLoading} onClick={() => setPage((current) => current + 1)} type="button">Next <ChevronRight size={15} /></button></div></div>}
      </section>

      {dialog && (
        <div className="form-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setDialog(null); }} role="presentation">
          <section aria-labelledby="mentor-student-dialog-title" aria-modal="true" className="management-form-card mentor-student-dialog" role="dialog">
            <div className="form-card-heading"><div><div className="eyebrow eyebrow--muted">{dialog.mode === "create" ? "NEW ASSIGNED STUDENT" : "UPDATE STUDENT"}</div><h2 id="mentor-student-dialog-title">{dialog.mode === "create" ? "Add student" : "Edit student profile"}</h2></div><button aria-label="Close form" className="icon-button" disabled={saving} onClick={() => setDialog(null)} type="button"><X size={18} /></button></div>
            {error && <div className="form-message form-message--error" role="alert">{error}</div>}
            <form className="management-form" onSubmit={saveStudent}>
              <fieldset className="student-form-section"><legend>Institutional information</legend><div className="student-form-grid">
                <label className="student-form-span-two">Full name<input autoComplete="name" maxLength={120} onChange={(event) => setForm((current) => ({ ...current, fullName: event.target.value }))} required value={form.fullName} /></label>
                <label>Registration number<input autoComplete="off" maxLength={40} onChange={(event) => setForm((current) => ({ ...current, studentId: event.target.value }))} required readOnly={dialog.mode === "edit"} value={form.studentId} /></label>
                <label>Institutional email<input autoComplete="email" maxLength={254} onChange={(event) => setForm((current) => ({ ...current, institutionalEmail: event.target.value }))} required readOnly={dialog.mode === "edit"} type="email" value={form.institutionalEmail} /></label>
                <label>Year of study<input max="10" min="1" onChange={(event) => setForm((current) => ({ ...current, academicYear: event.target.value }))} required type="number" value={form.academicYear} /></label>
                <label>Current semester<input max="20" min="1" onChange={(event) => setForm((current) => ({ ...current, semester: event.target.value }))} required type="number" value={form.semester} /></label>
                <label>Section<input maxLength={40} onChange={(event) => setForm((current) => ({ ...current, section: event.target.value }))} required value={form.section} /></label>
                <label>Course / degree<input maxLength={120} onChange={(event) => setForm((current) => ({ ...current, course: event.target.value }))} value={form.course} /></label>
              </div></fieldset>
              {dialog.mode === "create" ? <p className="form-help">A linked student login will be created and assigned to your mentor account. The student will activate their account using a one-time setup link.</p> : <fieldset className="student-form-section"><legend>Contact information</legend><div className="student-form-grid">
                <label>Personal email<input autoComplete="email" maxLength={254} onChange={(event) => setForm((current) => ({ ...current, personalEmail: event.target.value }))} type="email" value={form.personalEmail} /></label>
                <label>Mobile number<input autoComplete="tel" maxLength={25} onChange={(event) => setForm((current) => ({ ...current, phoneNumber: event.target.value }))} pattern="\\+?[0-9().\\s-]{7,25}" type="tel" value={form.phoneNumber} /></label>
                <label className="student-form-span-two">Address<textarea autoComplete="street-address" maxLength={500} onChange={(event) => setForm((current) => ({ ...current, address: event.target.value }))} rows={2} value={form.address} /></label>
              </div></fieldset>}
              <div className="form-actions"><button className="button button--secondary" disabled={saving} onClick={() => setDialog(null)} type="button">Cancel</button><button className="primary-button" disabled={saving} type="submit">{saving ? "Saving…" : dialog.mode === "create" ? "Create and assign" : "Save changes"}</button></div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
