import { useCallback, useEffect, useState } from "react";
import { Eye, FileUp, Pencil, Plus, Search, UsersRound, X } from "lucide-react";
import { Link } from "react-router-dom";
import { managementRequest } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";

const blankStudent = {
  studentId: "",
  name: "",
  email: "",
  department: "",
  dateOfBirth: "",
  gender: "",
  personalEmail: "",
  address: "",
  academicYear: "1",
  semester: "1",
  section: "",
  course: "",
  admissionYear: String(new Date().getFullYear()),
  academicBatch: "",
  enrollmentStatus: "enrolled",
  phone: "",
  accountStatus: "active",
  mentorId: "",
  assignmentDate: new Date().toISOString().slice(0, 10),
  backlogCount: "",
  previousSemesterYear: "",
  previousSemester: "",
  previousPercentage: "",
  previousResult: "",
};

export default function StudentManagement() {
  const { user } = useAuth();
  const [result, setResult] = useState({ items: [], pagination: null });
  const [departments, setDepartments] = useState([]);
  const [mentors, setMentors] = useState([]);
  const [filterOptions, setFilterOptions] = useState({ sections: [] });
  const [filters, setFilters] = useState({
    search: "",
    department: "",
    academicYear: "",
    section: "",
    mentorId: "",
    status: "",
    sortBy: "name",
    sortOrder: "asc",
  });
  const [searchInput, setSearchInput] = useState("");
  const [editing, setEditing] = useState(undefined);
  const [viewing, setViewing] = useState(null);
  const [form, setForm] = useState(blankStudent);
  const [csv, setCsv] = useState("");
  const [csvDepartment, setCsvDepartment] = useState("");
  const [setupTokens, setSetupTokens] = useState([]);
  const [importOpen, setImportOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadStudents = useCallback(async (page = 1) => {
    setLoading(true);
    setError("");
    try {
      const data = await managementRequest("get", "/students", {
        page,
        limit: 20,
        ...(filters.department ? { departmentId: filters.department } : {}),
        ...(filters.academicYear ? { academicYear: filters.academicYear } : {}),
        ...(filters.section ? { section: filters.section } : {}),
        ...(filters.mentorId ? { mentorId: filters.mentorId } : {}),
        ...(filters.status ? { status: filters.status } : {}),
        search: filters.search,
        sortBy: filters.sortBy,
        sortOrder: filters.sortOrder,
      });
      setResult({ ...data, items: (data.items ?? data.data ?? []).map((student) => ({
        ...student,
        name: student.fullName,
        email: student.institutionalEmail,
        department: student.departmentInfo ?? student.departmentId,
      })) });
      setFilterOptions(data.filterOptions ?? { sections: [] });
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load students.");
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    loadStudents();
  }, [loadStudents]);

  useEffect(() => {
    managementRequest("get", "/faculty", {
      status: "active",
      limit: 100,
      ...(user.role === "HOD" ? { departmentId: user.department } : {}),
    })
      .then((data) => setMentors(data.items ?? data.data ?? []))
      .catch((requestError) => setError(requestError.response?.data?.message ?? "Could not load mentor options."));
    if (user.role === "HOD") {
      setForm((current) => ({ ...current, department: user.department }));
      managementRequest("get", `/departments/${user.department}`)
        .then((data) => setDepartments([data.department]))
        .catch((requestError) => setError(requestError.response?.data?.message ?? "Could not load your department."));
      return;
    }
    managementRequest("get", "/departments", { status: "active", limit: 100 })
      .then((data) => setDepartments(data.items ?? data.data ?? []))
      .catch((requestError) => setError(requestError.response?.data?.message ?? "Could not load departments."));
  }, [user.department, user.role]);

  function openCreate() {
    setEditing(null);
    setForm(blankStudent);
    setError("");
    setMessage("");
    setSetupTokens([]);
  }

  function openEdit(student) {
    setEditing(student);
    setForm({
      studentId: student.studentId,
      name: student.name,
      email: student.email,
      department: student.departmentId ?? student.department?.id ?? student.department ?? "",
      dateOfBirth: student.profileInfo?.dateOfBirth ?? "",
      gender: student.profileInfo?.gender ?? "",
      personalEmail: student.profileInfo?.personalEmail ?? "",
      address: student.profileInfo?.address ?? "",
      academicYear: String(student.academicYear),
      semester: String(student.semester),
      section: student.section,
      course: student.course ?? "",
      admissionYear: String(student.profileInfo?.admissionYear ?? ""),
      academicBatch: student.profileInfo?.academicBatch ?? "",
      enrollmentStatus: student.enrollmentStatus,
      phone: student.profileInfo?.phoneNumber ?? student.profileInfo?.phone ?? "",
      accountStatus: student.accountStatus ?? student.status ?? "active",
      mentorId: student.assignedMentor?.id ?? "",
      assignmentDate: student.assignedMentor?.assignmentDate
        ? new Date(student.assignedMentor.assignmentDate).toISOString().slice(0, 10)
        : new Date().toISOString().slice(0, 10),
    });
    setError("");
  }

  async function saveStudent(event) {
    event.preventDefault();
    if (form.mentorId && !form.assignmentDate) {
      setError("Enter the mentor assignment date.");
      return;
    }
    if (!editing && (form.previousSemesterYear || form.previousSemester || form.previousPercentage || form.previousResult.trim()) &&
      (!form.previousSemesterYear || !form.previousSemester)) {
      setError("Enter both the academic year and semester for the previous result.");
      return;
    }
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const profileInfo = {
        dateOfBirth: form.dateOfBirth,
        gender: form.gender.trim(),
        personalEmail: form.personalEmail.trim(),
        phoneNumber: form.phone.trim(),
        address: form.address.trim(),
        course: form.course.trim(),
        admissionYear: form.admissionYear ? Number(form.admissionYear) : "",
        academicBatch: form.academicBatch.trim(),
      };
      const body = {
        studentId: form.studentId,
        fullName: form.name,
        institutionalEmail: form.email,
        departmentId: form.department,
        academicYear: Number(form.academicYear),
        semester: Number(form.semester),
        section: form.section,
        enrollmentStatus: form.enrollmentStatus,
        profileInfo,
      };
      if (editing) {
        const currentDepartmentId = editing.departmentId ?? editing.department?.id ?? editing.department ?? "";
        const hasAssignment = Boolean(editing.assignedMentor?.assignmentId);
        const currentMentorId = editing.assignedMentor?.id ?? "";
        const departmentChanged = form.department !== currentDepartmentId;
        const mentorChanged = form.mentorId !== currentMentorId;
        const shouldUnassign = hasAssignment && (!form.mentorId || form.accountStatus === "inactive");
        const deactivating = form.accountStatus === "inactive" && (editing.accountStatus ?? editing.status) === "active";
        const reassigning = hasAssignment && !shouldUnassign && (mentorChanged || departmentChanged);
        if ((shouldUnassign || deactivating || reassigning) && !window.confirm(
          shouldUnassign || deactivating
            ? "This change will end the student's active mentor assignment or disable their sign-in. Continue?"
            : "This change will reassign the student and update mentor workload/history. Continue?",
        )) return;
        if (shouldUnassign) {
          await managementRequest("delete", `/assignments/${editing.assignedMentor.assignmentId}`);
        } else if (reassigning) {
          await managementRequest("post", `/assignments/${editing.assignedMentor.assignmentId}/reassign`, {
            facultyId: form.mentorId,
            ...(departmentChanged ? { departmentId: form.department } : {}),
            confirmed: true,
          });
        }
        if (
          form.accountStatus === "active" &&
          (editing.accountStatus ?? editing.status) === "inactive"
        ) {
          await managementRequest("patch", `/students/${editing.id}`, { status: "active" });
        }
        const profileChanges = {
          studentId: body.studentId,
          fullName: body.fullName,
          institutionalEmail: body.institutionalEmail,
          departmentId: body.departmentId,
          academicYear: body.academicYear,
          semester: body.semester,
          section: body.section,
          enrollmentStatus: body.enrollmentStatus,
          profileInfo: body.profileInfo,
          status: form.accountStatus,
        };
        await managementRequest("patch", `/students/${editing.id}`, profileChanges);
        if (!hasAssignment && form.mentorId && form.accountStatus === "active") {
          const createdAssignment = await managementRequest("post", "/assignments/bulk", {
            assignments: [{ studentId: editing.id, facultyId: form.mentorId }],
          });
          const assignment = createdAssignment.data?.[0];
          if (assignment?.id && form.assignmentDate !== new Date().toISOString().slice(0, 10)) {
            await managementRequest("patch", `/assignments/${assignment.id}`, { assignmentDate: form.assignmentDate });
          }
        } else if (
          hasAssignment &&
          !shouldUnassign &&
          form.mentorId &&
          form.assignmentDate !== (editing.assignedMentor.assignmentDate
            ? new Date(editing.assignedMentor.assignmentDate).toISOString().slice(0, 10)
            : "")
        ) {
          await managementRequest("patch", `/assignments/${editing.assignedMentor.assignmentId}`, {
            assignmentDate: form.assignmentDate,
          });
        }
        setMessage("Student profile updated.");
      } else {
        const hasPreviousResult = [
          form.previousSemesterYear,
          form.previousSemester,
          form.previousPercentage,
          form.previousResult.trim(),
        ].some(Boolean);
        const created = await managementRequest("post", "/students", {
          ...body,
          status: form.accountStatus,
          ...(form.mentorId ? { mentorId: form.mentorId, assignmentDate: form.assignmentDate } : {}),
          ...(form.backlogCount !== "" ? { backlogCount: Number(form.backlogCount) } : {}),
          ...(hasPreviousResult ? {
            previousSemesterResult: {
              academicYear: Number(form.previousSemesterYear),
              semester: Number(form.previousSemester),
              ...(form.previousPercentage !== "" ? { percentage: Number(form.previousPercentage) } : {}),
              ...(form.previousResult.trim() ? { result: form.previousResult.trim() } : {}),
            },
          } : {}),
        });
        const provisioned = created.provisionedAccount;
        if (provisioned?.passwordSetupToken) {
          setSetupTokens([{
            email: provisioned.user.email,
            token: provisioned.passwordSetupToken,
            status: provisioned.user.status,
          }]);
        }
        setMessage("Student record and login account created. The institutional email is the username; no password was displayed or stored in plain text.");
      }
      setEditing(undefined);
      await loadStudents();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? requestError.message ?? "Could not save student.");
    } finally {
      setSaving(false);
    }
  }

  async function viewStudent(student) {
    try {
      const data = await managementRequest("get", `/students/${student.id}`);
      setViewing({
        ...data.data,
        name: data.data.fullName,
        email: data.data.institutionalEmail,
        department: data.data.departmentId,
        profile: data.data.profileInfo,
      });
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load student details.");
    }
  }

  async function deactivateStudent(student) {
    if (!window.confirm(`Deactivate ${student.name}'s student profile?`)) return;
    setError("");
    setMessage("");
    try {
      await managementRequest("delete", `/students/${student.id}`);
      setMessage(`${student.name} deactivated.`);
      await loadStudents();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not deactivate student.");
    }
  }

  async function activateStudent(student) {
    setError("");
    setMessage("");
    try {
      await managementRequest("patch", `/students/${student.id}`, { status: "active" });
      setMessage(`${student.name}'s account is active and can sign in.`);
      await loadStudents();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not activate this student account.");
    }
  }

  async function importCsv(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const data = await managementRequest("post", "/students/import", { csv, departmentId: user.role === "HOD" ? user.department : csvDepartment });
      setSetupTokens((data.provisionedAccounts ?? []).map((account) => ({
        email: account.user?.email ?? account.email,
        token: account.passwordSetupToken,
      })).filter((account) => account.token));
      setMessage(`${data.imported ?? data.data?.length ?? 0} student records imported. Securely distribute any setup tokens shown below.`);
      setImportOpen(false);
      setCsv("");
      await loadStudents();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "CSV import failed. Review the file and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="admin-page">
      <div className="admin-page-heading">
        <div><div className="eyebrow eyebrow--muted">STUDENT SERVICES</div><h1>Students</h1><p>Manage student records, enrollment, and linked portal accounts.</p></div>
        <div className="management-heading-actions">
          <button className="button button--secondary" onClick={() => { setImportOpen(true); setError(""); }} type="button"><FileUp size={15} /> Import CSV</button>
          <button className="primary-button" onClick={openCreate} type="button"><Plus size={16} /> Add student</button>
        </div>
      </div>
      {message && <div className="form-message form-message--success" role="status">{message}</div>}
      {error && <div className="form-message form-message--error" role="alert">{error}</div>}
      {setupTokens.length > 0 && <div className="one-time-token"><FileUp aria-hidden="true" size={17} /><div><strong>One-time password setup tokens</strong>{setupTokens.map(({ email, token, status }) => <span key={email}><strong>{email}</strong><code>{token}</code><Link className="text-link" to={`/set-password#token=${encodeURIComponent(token)}`}>Open setup page</Link>{status === "inactive" && <span>The account remains inactive. An administrator must activate it before sign-in.</span>}</span>)}<span>Shown once. Deliver each token through an institutionally approved secure channel.</span></div></div>}

      <section aria-label="Student account totals" className="admin-metric-grid student-management-counts">
        {[
          { label: "Total students", value: result.counts?.total ?? "—", tone: "blue" },
          { label: "Active accounts", value: result.counts?.active ?? "—", tone: "green" },
          { label: "Inactive accounts", value: result.counts?.inactive ?? "—", tone: "rose" },
        ].map((count) => (
          <article className="admin-metric-card student-management-count" key={count.label}>
            <span className={`admin-metric-icon admin-metric-icon--${count.tone}`}><UsersRound aria-hidden="true" size={17} /></span>
            <span className="admin-metric-label">{count.label}</span>
            <strong>{loading ? "…" : count.value}</strong>
          </article>
        ))}
      </section>

      {editing !== undefined && (
        <div className="form-overlay" role="presentation">
          <section aria-labelledby="student-form-heading" aria-modal="true" className={`management-form-card${editing ? "" : " student-create-dialog"}`} role="dialog">
            <div className="form-card-heading"><div><div className="eyebrow eyebrow--muted">{editing ? "UPDATE PROFILE" : "NEW PROFILE"}</div><h2 id="student-form-heading">{editing ? "Edit student" : "Create student"}</h2></div><button aria-label="Close form" className="icon-button" onClick={() => setEditing(undefined)} type="button"><X size={18} /></button></div>
            <form className="management-form" onSubmit={saveStudent}>
              {error && <div className="form-message form-message--error" role="alert">{error}</div>}
              <fieldset className="student-form-section">
                <legend>1. Personal information</legend>
                <div className="student-form-grid">
                  <label className="student-form-span-two">Full name<input autoComplete="name" maxLength={120} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} required value={form.name} /></label>
                  <label>Date of birth <span className="student-form-optional">(optional)</span><input max={new Date().toISOString().slice(0, 10)} onChange={(event) => setForm((current) => ({ ...current, dateOfBirth: event.target.value }))} type="date" value={form.dateOfBirth} /></label>
                  <label>Gender <span className="student-form-optional">(optional)</span><input autoComplete="sex" maxLength={60} onChange={(event) => setForm((current) => ({ ...current, gender: event.target.value }))} value={form.gender} /></label>
                  <label>Personal email <span className="student-form-optional">(optional)</span><input autoComplete="email" maxLength={254} onChange={(event) => setForm((current) => ({ ...current, personalEmail: event.target.value }))} type="email" value={form.personalEmail} /></label>
                  <label>Mobile number <span className="student-form-optional">(optional)</span><input autoComplete="tel" maxLength={25} onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))} pattern="\\+?[0-9().\\s-]{7,25}" type="tel" value={form.phone} /></label>
                  <label className="student-form-span-two">Address <span className="student-form-optional">(optional)</span><textarea autoComplete="street-address" maxLength={500} onChange={(event) => setForm((current) => ({ ...current, address: event.target.value }))} rows={2} value={form.address} /></label>
                </div>
              </fieldset>

              <fieldset className="student-form-section">
                <legend>2. Institutional information</legend>
                <div className="student-form-grid">
                  <label>Registration number<input autoComplete="off" maxLength={40} onChange={(event) => setForm((current) => ({ ...current, studentId: event.target.value }))} required value={form.studentId} /></label>
                  <label>Institutional email<input autoComplete="email" maxLength={254} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} required type="email" value={form.email} /></label>
                  <label>Department<select disabled={user.role === "HOD"} onChange={(event) => setForm((current) => ({ ...current, department: event.target.value, mentorId: "" }))} required value={form.department}><option value="">Select department</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}{department.code ? ` · ${department.code}` : ""}</option>)}</select></label>
                  <label>Course / degree<input maxLength={120} onChange={(event) => setForm((current) => ({ ...current, course: event.target.value }))} placeholder="e.g. Bachelor of Computer Applications" required value={form.course} /></label>
                  <label>Admission year<input max={new Date().getFullYear() + 1} min="1900" onChange={(event) => setForm((current) => ({ ...current, admissionYear: event.target.value }))} required type="number" value={form.admissionYear} /></label>
                  <label>Year of study<input max="10" min="1" onChange={(event) => setForm((current) => ({ ...current, academicYear: event.target.value }))} required type="number" value={form.academicYear} /></label>
                  <label>Current semester<input max="20" min="1" onChange={(event) => setForm((current) => ({ ...current, semester: event.target.value }))} required type="number" value={form.semester} /></label>
                  <label>Section<input maxLength={40} onChange={(event) => setForm((current) => ({ ...current, section: event.target.value }))} required value={form.section} /></label>
                  <label>Academic batch<input maxLength={60} onChange={(event) => setForm((current) => ({ ...current, academicBatch: event.target.value }))} placeholder="e.g. 2025–2028" required value={form.academicBatch} /></label>
                  <label>Enrollment status<select onChange={(event) => setForm((current) => ({ ...current, enrollmentStatus: event.target.value }))} value={form.enrollmentStatus}><option value="enrolled">Enrolled</option><option value="suspended">Suspended</option><option value="graduated">Graduated</option><option value="withdrawn">Withdrawn</option></select></label>
                </div>
                {editing && <p className="form-help">Subject marks, semester results, and backlog totals stay in the existing academic records module. <Link className="text-link" to={`/students/${editing.id}`}>Open this student’s academic records</Link>.</p>}
              </fieldset>

              <fieldset className="student-form-section">
                <legend>3. Account information</legend>
                <div className="student-form-grid">
                  <label className="student-form-span-two">Username<input readOnly value={form.email || "Enter the institutional email above"} /></label>
                  <label>Account status<select onChange={(event) => setForm((current) => ({
                    ...current,
                    accountStatus: event.target.value,
                    mentorId: event.target.value === "inactive" ? "" : current.mentorId,
                  }))} value={form.accountStatus}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
                </div>
                <p className="form-help">{editing ? "Status changes apply to the linked login account and student profile together. Inactive students cannot sign in." : "A random credential is hashed at creation. The student sets their own password using a time-limited, one-time setup token; no password is shown or emailed."}</p>
              </fieldset>

              <fieldset className="student-form-section">
                <legend>4. Mentor information</legend>
                <div className="student-form-grid">
                  <label className="student-form-span-two">Assigned faculty mentor <span className="student-form-optional">(optional)</span><select disabled={form.accountStatus === "inactive"} onChange={(event) => setForm((current) => ({ ...current, mentorId: event.target.value }))} value={form.mentorId}><option value="">Not assigned</option>{mentors.filter((mentor) => mentor.departmentId === form.department).map((mentor) => <option key={mentor.id} value={mentor.id}>{mentor.fullName}{mentor.facultyId ? ` · ${mentor.facultyId}` : ""}</option>)}</select></label>
                  {form.mentorId && <label>Mentor assignment date<input max={new Date().toISOString().slice(0, 10)} onChange={(event) => setForm((current) => ({ ...current, assignmentDate: event.target.value }))} required type="date" value={form.assignmentDate} /> <span className="student-form-optional">The assignment remains subject to mentor availability and capacity.</span></label>}
                </div>
                {editing && <p className="form-help">Changes update the existing assignment history and workload counts; choosing “Not assigned” ends the active assignment.</p>}
              </fieldset>

              {!editing && <fieldset className="student-form-section">
                <legend>5. Additional academic information</legend>
                <div className="student-form-grid">
                  <label>Backlog count <span className="student-form-optional">(optional)</span><input max="10000" min="0" onChange={(event) => setForm((current) => ({ ...current, backlogCount: event.target.value }))} type="number" value={form.backlogCount} /></label>
                  <label>Previous result <span className="student-form-optional">(optional)</span><input maxLength={40} onChange={(event) => setForm((current) => ({ ...current, previousResult: event.target.value }))} placeholder="e.g. Pass" value={form.previousResult} /></label>
                  <label>Result academic year<input max="10" min="1" onChange={(event) => setForm((current) => ({ ...current, previousSemesterYear: event.target.value }))} type="number" value={form.previousSemesterYear} /></label>
                  <label>Result semester<input max="20" min="1" onChange={(event) => setForm((current) => ({ ...current, previousSemester: event.target.value }))} type="number" value={form.previousSemester} /></label>
                  <label>Result percentage <span className="student-form-optional">(optional)</span><input max="100" min="0" onChange={(event) => setForm((current) => ({ ...current, previousPercentage: event.target.value }))} step="0.01" type="number" value={form.previousPercentage} /></label>
                </div>
                <p className="form-help">A provided result is saved to the existing semester-results record and backlog summary, not duplicated in the student profile.</p>
              </fieldset>}
              <div className="form-actions"><button className="button button--secondary" onClick={() => setEditing(undefined)} type="button">Cancel</button><button className="primary-button" disabled={saving} type="submit">{saving ? "Saving…" : editing ? "Save changes" : "Create student"}</button></div>
            </form>
          </section>
        </div>
      )}

      {importOpen && (
        <div className="form-overlay" role="presentation">
          <section aria-labelledby="student-import-heading" aria-modal="true" className="management-form-card" role="dialog">
            <div className="form-card-heading"><div><div className="eyebrow eyebrow--muted">BULK IMPORT</div><h2 id="student-import-heading">Import students from CSV</h2></div><button aria-label="Close import dialog" className="icon-button" onClick={() => setImportOpen(false)} type="button"><X size={18} /></button></div>
            <form className="management-form" onSubmit={importCsv}>
              <p className="form-help">Required headers: studentId,fullName,institutionalEmail,academicYear,semester,section. Add an optional userId to link an existing student account. Otherwise, secure account setup tokens are returned once after validation.</p>
              <label>Choose a CSV file<input accept=".csv,text/csv" aria-label="Choose CSV file" onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                try {
                  setCsv(await file.text());
                  setError("");
                } catch {
                  setError("Could not read the selected CSV file.");
                }
              }} type="file" /></label>
              {user.role !== "HOD" && <label>Department<select onChange={(event) => setCsvDepartment(event.target.value)} required value={csvDepartment}><option value="">Select department</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>}
              <label>CSV contents<textarea aria-label="CSV contents" onChange={(event) => setCsv(event.target.value)} required rows={10} value={csv} /></label>
              {error && <div className="form-message form-message--error" role="alert">{error}</div>}
              <div className="form-actions"><button className="button button--secondary" onClick={() => setImportOpen(false)} type="button">Cancel</button><button className="primary-button" disabled={saving} type="submit">{saving ? "Importing…" : "Validate and import"}</button></div>
            </form>
          </section>
        </div>
      )}

      {viewing && (
        <div className="form-overlay" role="presentation">
          <section aria-labelledby="student-details-heading" aria-modal="true" className="management-form-card" role="dialog">
            <div className="form-card-heading"><div><div className="eyebrow eyebrow--muted">STUDENT PROFILE</div><h2 id="student-details-heading">{viewing.name}</h2></div><button aria-label="Close student details" className="icon-button" onClick={() => setViewing(null)} type="button"><X size={18} /></button></div>
            <dl className="details-list">
              <div><dt>Student ID</dt><dd>{viewing.studentId}</dd></div><div><dt>Email</dt><dd>{viewing.email}</dd></div>
              <div><dt>Date of birth</dt><dd>{viewing.profileInfo?.dateOfBirth || "Not recorded"}</dd></div><div><dt>Gender</dt><dd>{viewing.profileInfo?.gender || "Not recorded"}</dd></div>
              <div><dt>Personal email</dt><dd>{viewing.profileInfo?.personalEmail || "Not provided"}</dd></div><div><dt>Mobile number</dt><dd>{viewing.profileInfo?.phoneNumber ?? viewing.profileInfo?.phone ?? "Not provided"}</dd></div>
              <div><dt>Address</dt><dd>{viewing.profileInfo?.address || "Not provided"}</dd></div>
              <div><dt>Department</dt><dd>{viewing.departmentInfo?.name ?? viewing.department?.name ?? viewing.department ?? "Not available"}</dd></div><div><dt>Course / program</dt><dd>{viewing.course ?? "Not recorded"}</dd></div>
              <div><dt>Admission year / batch</dt><dd>{viewing.profileInfo?.admissionYear ?? "Not recorded"} · {viewing.profileInfo?.academicBatch || "Not recorded"}</dd></div>
              <div><dt>Year of study</dt><dd>{viewing.academicYear}</dd></div><div><dt>Semester / section</dt><dd>{viewing.semester} · {viewing.section}</dd></div>
              <div><dt>Enrollment</dt><dd>{viewing.enrollmentStatus}</dd></div><div><dt>Account status</dt><dd>{viewing.accountStatus ?? viewing.status}</dd></div>
              <div><dt>Assigned mentor</dt><dd>{viewing.assignedMentor?.name ? `${viewing.assignedMentor.name}${viewing.assignedMentor.facultyId ? ` · ${viewing.assignedMentor.facultyId}` : ""}` : "Not assigned"}</dd></div>
              <div><dt>Mentor assignment date</dt><dd>{viewing.assignedMentor?.assignmentDate ? new Date(viewing.assignedMentor.assignmentDate).toLocaleDateString() : "Not assigned"}</dd></div>
              <div><dt>Backlog count</dt><dd>{viewing.backlogCount ?? "Not recorded"}</dd></div>
              <div><dt>Previous semester results</dt><dd>{viewing.previousSemesterResults?.length ? viewing.previousSemesterResults.map((item) => `${item.academicYear}/${item.semester}: ${item.percentage ?? item.result ?? "Result recorded"}`).join("; ") : "Not recorded"}</dd></div>
              <div><dt>Created</dt><dd>{viewing.createdAt ? new Date(viewing.createdAt).toLocaleString() : "—"}</dd></div>
            </dl>
            <div className="form-actions"><button className="button button--secondary" onClick={() => setViewing(null)} type="button">Close</button><Link className="button button--secondary" to={`/students/${viewing.id}`}>Open profile</Link><button className="primary-button" onClick={() => { setViewing(null); openEdit(viewing); }} type="button"><Pencil size={14} /> Edit profile</button></div>
          </section>
        </div>
      )}

      <section aria-label="Student list" className="management-panel">
        <form className="table-toolbar" onSubmit={(event) => { event.preventDefault(); setFilters((current) => ({ ...current, search: searchInput })); }}>
          <label className="search-box"><Search aria-hidden="true" size={17} /><input onChange={(event) => setSearchInput(event.target.value)} placeholder="Search name, registration no. or email" value={searchInput} /></label>
          {user.role !== "HOD" && <select aria-label="Filter students by department" onChange={(event) => setFilters((current) => ({ ...current, department: event.target.value }))} value={filters.department}><option value="">All departments</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select>}
          <select aria-label="Filter students by year of study" onChange={(event) => setFilters((current) => ({ ...current, academicYear: event.target.value }))} value={filters.academicYear}><option value="">All years</option>{Array.from({ length: 10 }, (_, index) => index + 1).map((year) => <option key={year} value={year}>Year {year}</option>)}</select>
          <select aria-label="Filter students by section" onChange={(event) => setFilters((current) => ({ ...current, section: event.target.value }))} value={filters.section}><option value="">All sections</option>{filterOptions.sections.map((section) => <option key={section} value={section}>{section}</option>)}</select>
          <select aria-label="Filter students by assigned mentor" onChange={(event) => setFilters((current) => ({ ...current, mentorId: event.target.value }))} value={filters.mentorId}><option value="">All mentors</option>{mentors.map((mentor) => <option key={mentor.id} value={mentor.id}>{mentor.fullName}{mentor.facultyId ? ` · ${mentor.facultyId}` : ""}</option>)}</select>
          <select aria-label="Filter students by account status" onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))} value={filters.status}><option value="">All account statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select>
          <select aria-label="Sort student records" onChange={(event) => {
            const [sortBy, sortOrder] = event.target.value.split(":");
            setFilters((current) => ({ ...current, sortBy, sortOrder }));
          }} value={`${filters.sortBy}:${filters.sortOrder}`}>
            <option value="name:asc">Name A–Z</option><option value="name:desc">Name Z–A</option>
            <option value="registration:asc">Registration no. A–Z</option><option value="registration:desc">Registration no. Z–A</option>
            <option value="year:asc">Year ascending</option><option value="year:desc">Year descending</option>
            <option value="createdAt:desc">Recently added</option><option value="updatedAt:desc">Recently updated</option>
          </select>
          <button className="button button--secondary" type="submit">Search</button>
        </form>
        <div aria-label="Student records table" className="table-scroll" role="region" tabIndex="0"><table className="management-table student-management-table"><thead><tr><th>Student</th><th>Department</th><th>Course</th><th>Year</th><th>Section</th><th>Assigned mentor</th><th>Account status</th><th>Actions</th></tr></thead><tbody>
          {result.items.map((student) => <tr key={student.id}>
            <td><strong>{student.name}</strong><span className="table-subtext">{student.studentId} · {student.email}</span></td>
            <td>{student.departmentInfo?.name ?? (typeof student.department === "string" ? student.department : "Not available")}</td>
            <td>{student.course ?? "Not recorded"}</td><td>Year {student.academicYear}</td><td>{student.section}</td>
            <td>{student.assignedMentor?.name ? <><strong>{student.assignedMentor.name}</strong><span className="table-subtext">{student.assignedMentor.facultyId ?? "Mentor"}</span></> : "Not assigned"}</td>
            <td><span className={`status-badge status-badge--${student.accountStatus === "active" ? "active" : "inactive"}`}>{student.accountStatus ?? student.status}</span></td>
            <td><div className="table-actions"><button aria-label={`View ${student.name}`} className="table-icon-button" onClick={() => viewStudent(student)} type="button"><Eye size={15} /></button><button aria-label={`Edit ${student.name}`} className="table-icon-button" onClick={() => openEdit(student)} type="button"><Pencil size={15} /></button>{student.accountStatus === "active" ? <button className="table-action-text" onClick={() => deactivateStudent(student)} type="button">Archive</button> : <button className="table-action-text" onClick={() => activateStudent(student)} type="button">Activate</button>}</div></td>
          </tr>)}
          {!loading && result.items.length === 0 && <tr><td colSpan="8"><div className="empty-state"><UsersRound size={23} /><strong>No students found</strong><span>Create a student or adjust search and filters.</span></div></td></tr>}
          {loading && <tr><td colSpan="8"><div className="loading-panel" role="status">Loading students…</div></td></tr>}
        </tbody></table></div>
        {result.pagination && <div className="pagination-row"><span>{result.pagination.total} students</span><div><button className="button button--secondary" disabled={result.pagination.page <= 1 || loading} onClick={() => loadStudents(result.pagination.page - 1)} type="button">Previous</button><span>Page {result.pagination.page} of {Math.max(1, result.pagination.pages)}</span><button className="button button--secondary" disabled={result.pagination.page >= result.pagination.pages || loading} onClick={() => loadStudents(result.pagination.page + 1)} type="button">Next</button></div></div>}
      </section>
    </div>
  );
}
