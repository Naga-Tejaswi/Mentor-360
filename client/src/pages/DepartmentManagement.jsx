import { useCallback, useEffect, useState } from "react";
import { Building2, Eye, Pencil, Plus, Search, X } from "lucide-react";
import { managementRequest } from "../api.js";

const initialForm = { name: "", code: "", description: "", hod: "", status: "active" };

export default function DepartmentManagement() {
  const [result, setResult] = useState({ items: [], pagination: null });
  const [hods, setHods] = useState([]);
  const [searchInput, setSearchInput] = useState("");
  const [filters, setFilters] = useState({ search: "", status: "" });
  const [editing, setEditing] = useState(undefined);
  const [viewing, setViewing] = useState(null);
  const [viewLoading, setViewLoading] = useState(false);
  const [form, setForm] = useState(initialForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadDepartments = useCallback(async (page = 1) => {
    setLoading(true);
    setError("");
    try {
      const data = await managementRequest("get", "/departments", {
        page,
        limit: 20,
        ...filters,
      });
      setResult(data);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load departments.");
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    loadDepartments();
    managementRequest("get", "/users", { role: "HOD", status: "active", limit: 100 })
      .then((data) => setHods(data.items))
      .catch((requestError) => setError(requestError.response?.data?.message ?? "Could not load HOD accounts."));
  }, [loadDepartments]);

  function openCreate() {
    setEditing(null);
    setForm(initialForm);
    setMessage("");
    setError("");
  }

  function openEdit(department) {
    setEditing(department);
    setForm({
      name: department.name,
      code: department.code,
      description: department.description,
      hod: department.hod?.id ?? "",
      status: department.status,
    });
    setMessage("");
    setError("");
  }

  async function saveDepartment(event) {
    event.preventDefault();
    if (
      editing &&
      editing.status === "active" &&
      form.status === "inactive" &&
      !window.confirm(`Deactivate ${editing.name}? It will no longer be available for new accounts.`)
    ) {
      return;
    }
    setSaving(true);
    setMessage("");
    setError("");
    const body = { ...form, hod: form.hod || null };
    try {
      if (editing) {
        await managementRequest("patch", `/departments/${editing.id}`, body);
        setMessage("Department updated.");
      } else {
        await managementRequest("post", "/departments", body);
        setMessage("Department created.");
      }
      setEditing(undefined);
      await loadDepartments();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not save department.");
    } finally {
      setSaving(false);
    }
  }

  async function viewDepartment(department) {
    setViewLoading(true);
    setError("");
    try {
      const data = await managementRequest("get", `/departments/${department.id}`);
      setViewing(data.department);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load department details.");
    } finally {
      setViewLoading(false);
    }
  }

  async function deactivate(department) {
    if (!window.confirm(`Deactivate ${department.name}? It will no longer be available for new accounts.`)) return;
    setMessage("");
    setError("");
    try {
      await managementRequest("post", `/departments/${department.id}/deactivate`);
      setMessage(`${department.name} deactivated.`);
      await loadDepartments();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not deactivate department.");
    }
  }

  function updateForm(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  return (
    <div className="admin-page">
      <div className="admin-page-heading">
        <div>
          <div className="eyebrow eyebrow--muted">ADMINISTRATION</div>
          <h1>Departments</h1>
          <p>Create and maintain institutional departments.</p>
        </div>
        <button className="primary-button" onClick={openCreate} type="button"><Plus size={16} /> New department</button>
      </div>

      {message && <div className="form-message form-message--success" role="status">{message}</div>}
      {error && <div className="form-message form-message--error" role="alert">{error}</div>}

      {editing !== undefined && (
        <div className="form-overlay" role="presentation">
          <section aria-labelledby="department-form-heading" aria-modal="true" className="management-form-card" role="dialog">
            <div className="form-card-heading">
              <div>
                <div className="eyebrow eyebrow--muted">{editing ? "UPDATE RECORD" : "NEW RECORD"}</div>
                <h2 id="department-form-heading">{editing ? "Edit department" : "Create department"}</h2>
              </div>
              <button aria-label="Close form" className="icon-button" onClick={() => setEditing(undefined)} type="button"><X size={18} /></button>
            </div>
            <form className="management-form" onSubmit={saveDepartment}>
              {error && <div className="form-message form-message--error" role="alert">{error}</div>}
              <label>Department name<input maxLength={100} onChange={(event) => updateForm("name", event.target.value)} required value={form.name} /></label>
              <label>Department code<input maxLength={20} onChange={(event) => updateForm("code", event.target.value)} required value={form.code} /></label>
              <label>Description<textarea maxLength={500} onChange={(event) => updateForm("description", event.target.value)} rows={3} value={form.description} /></label>
              <label>Head of department
                <select onChange={(event) => updateForm("hod", event.target.value)} value={form.hod}>
                  <option value="">Not assigned</option>
                  {hods.map((hod) => <option key={hod.id} value={hod.id}>{hod.name} · {hod.email}</option>)}
                </select>
              </label>
              {editing && <label>Status<select onChange={(event) => updateForm("status", event.target.value)} value={form.status}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>}
              <div className="form-actions">
                <button className="button button--secondary" onClick={() => setEditing(undefined)} type="button">Cancel</button>
                <button className="primary-button" disabled={saving} type="submit">{saving ? "Saving…" : editing ? "Save changes" : "Create department"}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {viewing && (
        <div className="form-overlay" role="presentation">
          <section aria-labelledby="department-details-heading" aria-modal="true" className="management-form-card" role="dialog">
            <div className="form-card-heading">
              <div><div className="eyebrow eyebrow--muted">DEPARTMENT DETAILS</div><h2 id="department-details-heading">{viewing.name}</h2></div>
              <button aria-label="Close department details" className="icon-button" onClick={() => setViewing(null)} type="button"><X size={18} /></button>
            </div>
            <dl className="details-list">
              <div><dt>Department code</dt><dd>{viewing.code}</dd></div>
              <div><dt>Description</dt><dd>{viewing.description || "No description"}</dd></div>
              <div><dt>Head of department</dt><dd>{viewing.hod ? `${viewing.hod.name} · ${viewing.hod.email}` : "Unassigned"}</dd></div>
              <div><dt>Status</dt><dd><span className={`status-badge status-badge--${viewing.status}`}>{viewing.status}</span></dd></div>
              <div><dt>Created</dt><dd>{new Date(viewing.createdAt).toLocaleString()}</dd></div>
              <div><dt>Last updated</dt><dd>{new Date(viewing.updatedAt).toLocaleString()}</dd></div>
            </dl>
            <div className="form-actions"><button className="button button--secondary" onClick={() => setViewing(null)} type="button">Close</button><button className="primary-button" onClick={() => { setViewing(null); openEdit(departmentFromView(viewing)); }} type="button"><Pencil size={14} /> Edit department</button></div>
          </section>
        </div>
      )}

      <section aria-label="Department list" className="management-panel">
        <form className="table-toolbar" onSubmit={(event) => { event.preventDefault(); setFilters((current) => ({ ...current, search: searchInput })); }}>
          <label className="search-box"><Search aria-hidden="true" size={17} /><input onChange={(event) => setSearchInput(event.target.value)} placeholder="Search name or code" value={searchInput} /></label>
          <select aria-label="Filter departments by status" onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))} value={filters.status}>
            <option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option>
          </select>
          <button className="button button--secondary" type="submit">Search</button>
        </form>
        <div className="table-scroll">
          <table className="management-table">
            <thead><tr><th>Department</th><th>Code</th><th>Head of department</th><th>Status</th><th>Updated</th><th>Actions</th></tr></thead>
            <tbody>
              {result.items.map((department) => (
                <tr key={department.id}>
                  <td><strong>{department.name}</strong><span className="table-subtext">{department.description || "No description"}</span></td>
                  <td><span className="code-badge">{department.code}</span></td>
                  <td>{department.hod?.name ?? <span className="table-subtext">Unassigned</span>}</td>
                  <td><span className={`status-badge status-badge--${department.status}`}>{department.status}</span></td>
                  <td>{new Date(department.updatedAt).toLocaleDateString()}</td>
                  <td><div className="table-actions"><button aria-label={`View ${department.name}`} className="table-icon-button" onClick={() => viewDepartment(department)} type="button"><Eye size={15} /></button><button aria-label={`Edit ${department.name}`} className="table-icon-button" onClick={() => openEdit(department)} type="button"><Pencil size={15} /></button>{department.status === "active" && <button className="table-action-text" onClick={() => deactivate(department)} type="button">Deactivate</button>}</div></td>
                </tr>
              ))}
              {!loading && result.items.length === 0 && <tr><td colSpan="6"><div className="empty-state"><Building2 size={23} /><strong>No departments found</strong><span>Create a department or adjust the search filters.</span></div></td></tr>}
              {loading && <tr><td colSpan="6"><div className="loading-panel" role="status">Loading departments…</div></td></tr>}
            </tbody>
          </table>
        </div>
        {result.pagination && <div className="pagination-row"><span>{result.pagination.total} department{result.pagination.total === 1 ? "" : "s"}</span><div><button className="button button--secondary" disabled={result.pagination.page <= 1 || loading} onClick={() => loadDepartments(result.pagination.page - 1)} type="button">Previous</button><span>Page {result.pagination.page} of {Math.max(1, result.pagination.pages)}</span><button className="button button--secondary" disabled={result.pagination.page >= result.pagination.pages || loading} onClick={() => loadDepartments(result.pagination.page + 1)} type="button">Next</button></div></div>}
      </section>
      {viewLoading && <div className="view-loading-overlay" role="status">Loading department details…</div>}
    </div>
  );
}

function departmentFromView(department) {
  return {
    ...department,
    hod: department.hod ? { id: department.hod.id } : null,
  };
}
