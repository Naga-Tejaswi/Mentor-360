import { useCallback, useEffect, useState } from "react";
import { BookOpenCheck, Eye, Pencil, Plus, Search, X } from "lucide-react";
import { managementRequest } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { Link } from "react-router-dom";

const blankForm = {
  facultyId: "",
  name: "",
  email: "",
  department: "",
  designation: "",
  mentorAvailability: true,
  maxMenteeCapacity: 10,
};

export default function FacultyManagement() {
  const { user } = useAuth();
  const [result, setResult] = useState({ items: [], pagination: null });
  const [departments, setDepartments] = useState([]);
  const [filters, setFilters] = useState({ search: "", department: "" });
  const [searchInput, setSearchInput] = useState("");
  const [editing, setEditing] = useState(undefined);
  const [form, setForm] = useState(blankForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [setupToken, setSetupToken] = useState("");

  const loadFaculty = useCallback(async (page = 1) => {
    setLoading(true);
    setError("");
    try {
      const data = await managementRequest("get", "/faculty", {
        page,
        limit: 20,
        search: filters.search,
        ...(filters.department ? { departmentId: filters.department } : {}),
      });
      setResult({
        ...data,
        items: (data.data ?? []).map((faculty) => ({
          ...faculty,
          name: faculty.fullName,
          email: faculty.institutionalEmail,
          department: faculty.departmentId,
        })),
      });
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load faculty.");
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    loadFaculty();
    if (user.role === "HOD") {
      setForm((current) => ({ ...current, department: user.department }));
      managementRequest("get", `/departments/${user.department}`)
        .then((data) => setDepartments([data.department]))
        .catch((requestError) => setError(requestError.response?.data?.message ?? "Could not load your department."));
      return;
    }
    (user.role === "HOD"
      ? managementRequest("get", `/departments/${user.department}`)
        .then((data) => [data.department])
      : managementRequest("get", "/departments", { status: "active", limit: 100 })
        .then((data) => data.items))
      .then(setDepartments)
      .catch((requestError) => setError(requestError.response?.data?.message ?? "Could not load departments."));
  }, [loadFaculty, user.department, user.role]);

  function openCreate() {
    setEditing(null);
    setForm(blankForm);
    setError("");
    setMessage("");
    setSetupToken("");
  }

  function openEdit(faculty) {
    setEditing(faculty);
    setSetupToken("");
    setForm({
      facultyId: faculty.facultyId,
      name: faculty.name,
      email: faculty.email,
      department: faculty.department?.id ?? faculty.department ?? "",
      designation: faculty.designation,
      mentorAvailability: faculty.mentorAvailability,
      maxMenteeCapacity: faculty.maxMenteeCapacity,
    });
    setError("");
    setMessage("");
  }

  async function saveFaculty(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      if (editing) {
        await managementRequest("patch", `/faculty/${editing.id}`, {
          facultyId: form.facultyId,
          designation: form.designation,
          mentorAvailability: form.mentorAvailability,
          maxMenteeCapacity: Number(form.maxMenteeCapacity),
        });
        setMessage("Faculty profile updated.");
      } else {
        const created = await managementRequest("post", "/faculty", {
          departmentId: form.department,
          facultyId: form.facultyId,
          fullName: form.name,
          institutionalEmail: form.email,
          designation: form.designation,
          mentorAvailability: form.mentorAvailability,
          maxMenteeCapacity: Number(form.maxMenteeCapacity),
        });
        setSetupToken(created.provisionedAccount?.passwordSetupToken ?? "");
        setMessage("Faculty profile created. Securely deliver the one-time setup token shown below.");
      }
      setEditing(undefined);
      await loadFaculty();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? requestError.message ?? "Could not save faculty profile.");
    } finally {
      setSaving(false);
    }
  }

  async function deactivate(faculty) {
    if (!window.confirm(`Deactivate ${faculty.name}'s faculty profile?`)) return;
    setError("");
    setMessage("");
    try {
      await managementRequest("delete", `/faculty/${faculty.id}`);
      setMessage(`${faculty.name} deactivated.`);
      await loadFaculty();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not deactivate faculty.");
    }
  }

  return (
    <div className="admin-page">
      <div className="admin-page-heading"><div><div className="eyebrow eyebrow--muted">FACULTY SERVICES</div><h1>Faculty &amp; mentors</h1><p>Manage faculty profiles, mentoring eligibility, and workload capacity.</p></div><button className="primary-button" onClick={openCreate} type="button"><Plus size={16} /> New faculty</button></div>
      {message && <div className="form-message form-message--success" role="status">{message}</div>}
      {error && <div className="form-message form-message--error" role="alert">{error}</div>}
      {setupToken && <div className="one-time-token"><BookOpenCheck aria-hidden="true" size={17} /><div><strong>One-time password setup token</strong><code>{setupToken}</code><span>Shown once. Deliver securely; it expires in 24 hours.</span><Link className="text-link" to={`/set-password#token=${encodeURIComponent(setupToken)}`}>Open setup page</Link></div></div>}
      {editing !== undefined && (
        <div className="form-overlay" role="presentation">
          <section aria-labelledby="faculty-form-heading" aria-modal="true" className="management-form-card" role="dialog">
            <div className="form-card-heading"><div><div className="eyebrow eyebrow--muted">{editing ? "UPDATE PROFILE" : "NEW PROFILE"}</div><h2 id="faculty-form-heading">{editing ? "Edit faculty" : "Create faculty"}</h2></div><button aria-label="Close form" className="icon-button" onClick={() => setEditing(undefined)} type="button"><X size={18} /></button></div>
            <form className="management-form" onSubmit={saveFaculty}>
              {error && <div className="form-message form-message--error" role="alert">{error}</div>}
              <label>Faculty ID<input maxLength={40} onChange={(event) => setForm((current) => ({ ...current, facultyId: event.target.value }))} required value={form.facultyId} /></label>
              <label>Full name<input autoComplete="name" disabled={Boolean(editing)} maxLength={120} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} required value={form.name} /></label>
              <label>Institutional email<input autoComplete="email" disabled={Boolean(editing)} maxLength={254} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} required type="email" value={form.email} /></label>
              <label>Department<select disabled={user.role === "HOD"} onChange={(event) => setForm((current) => ({ ...current, department: event.target.value }))} required value={form.department}><option value="">Select department</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}{department.code ? ` · ${department.code}` : ""}</option>)}</select></label>
              <label>Designation<input maxLength={100} onChange={(event) => setForm((current) => ({ ...current, designation: event.target.value }))} required value={form.designation} /></label>
              <div className="management-form-grid">
                <label>Maximum mentees<input max="100" min="0" onChange={(event) => setForm((current) => ({ ...current, maxMenteeCapacity: Number(event.target.value) }))} required type="number" value={form.maxMenteeCapacity} /></label>
                <label>Mentor availability<select onChange={(event) => setForm((current) => ({ ...current, mentorAvailability: event.target.value === "true" }))} value={String(form.mentorAvailability)}><option value="true">Available</option><option value="false">Unavailable</option></select></label>
              </div>
              {!editing && <p className="form-help">A linked faculty/mentor account is created. The password is never returned; a one-time secure setup token is issued.</p>}
              <div className="form-actions"><button className="button button--secondary" onClick={() => setEditing(undefined)} type="button">Cancel</button><button className="primary-button" disabled={saving} type="submit">{saving ? "Saving…" : editing ? "Save changes" : "Create faculty"}</button></div>
            </form>
          </section>
        </div>
      )}
      <section aria-label="Faculty list" className="management-panel">
        <form className="table-toolbar" onSubmit={(event) => { event.preventDefault(); setFilters((current) => ({ ...current, search: searchInput })); }}>
          <label className="search-box"><Search aria-hidden="true" size={17} /><input onChange={(event) => setSearchInput(event.target.value)} placeholder="Search ID, name or email" value={searchInput} /></label>
          {user.role !== "HOD" && <select aria-label="Filter faculty by department" onChange={(event) => setFilters((current) => ({ ...current, department: event.target.value }))} value={filters.department}><option value="">All departments</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select>}
          <button className="button button--secondary" type="submit">Search</button>
        </form>
        <div className="table-scroll"><table className="management-table"><thead><tr><th>Faculty</th><th>Department</th><th>Designation</th><th>Mentor workload</th><th>Availability</th><th>Actions</th></tr></thead><tbody>
          {result.items.map((faculty) => <tr key={faculty.id}><td><strong>{faculty.name}</strong><span className="table-subtext">{faculty.facultyId} · {faculty.email}</span></td><td>{faculty.departmentInfo?.name ?? faculty.department?.name ?? "—"}</td><td>{faculty.designation}</td><td>{faculty.assignedMenteeCount ?? faculty.currentMenteeCount ?? 0} / {faculty.maxMenteeCapacity}</td><td><span className={`status-badge status-badge--${faculty.mentorAvailability && faculty.status === "active" ? "active" : "inactive"}`}>{faculty.mentorAvailability && faculty.status === "active" ? "Available" : "Unavailable"}</span></td><td><div className="table-actions"><Link aria-label={`View ${faculty.name}`} className="table-icon-button" to={`/faculty/${faculty.id}`}><Eye size={15} /></Link><button aria-label={`Edit ${faculty.name}`} className="table-icon-button" onClick={() => openEdit(faculty)} type="button"><Pencil size={15} /></button>{faculty.status === "active" && <button className="table-action-text" onClick={() => deactivate(faculty)} type="button">Deactivate</button>}</div></td></tr>)}
          {!loading && result.items.length === 0 && <tr><td colSpan="6"><div className="empty-state"><BookOpenCheck size={23} /><strong>No faculty found</strong><span>Create a faculty profile or adjust search filters.</span></div></td></tr>}
          {loading && <tr><td colSpan="6"><div className="loading-panel" role="status">Loading faculty…</div></td></tr>}
        </tbody></table></div>
        {result.pagination && <div className="pagination-row"><span>{result.pagination.total} faculty</span><div><button className="button button--secondary" disabled={result.pagination.page <= 1 || loading} onClick={() => loadFaculty(result.pagination.page - 1)} type="button">Previous</button><span>Page {result.pagination.page} of {Math.max(1, result.pagination.pages)}</span><button className="button button--secondary" disabled={result.pagination.page >= result.pagination.pages || loading} onClick={() => loadFaculty(result.pagination.page + 1)} type="button">Next</button></div></div>}
      </section>
    </div>
  );
}
