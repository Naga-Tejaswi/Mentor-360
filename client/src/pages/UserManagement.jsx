import { useCallback, useEffect, useState } from "react";
import { KeyRound, Pencil, Plus, Search, UsersRound, X } from "lucide-react";
import { Link } from "react-router-dom";
import { managementRequest } from "../api.js";

const roleOptions = ["Principal", "HOD", "Faculty/Mentor"];
const blankForm = { name: "", email: "", role: "Principal", department: "", status: "active" };

export default function UserManagement() {
  const [result, setResult] = useState({ items: [], pagination: null });
  const [departments, setDepartments] = useState([]);
  const [searchInput, setSearchInput] = useState("");
  const [filters, setFilters] = useState({ search: "", role: "", status: "", department: "" });
  const [editing, setEditing] = useState(undefined);
  const [form, setForm] = useState(blankForm);
  const [setupToken, setSetupToken] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadUsers = useCallback(async (page = 1) => {
    setLoading(true);
    setError("");
    try {
      setResult(await managementRequest("get", "/users", { page, limit: 20, ...filters }));
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load accounts.");
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    loadUsers();
    managementRequest("get", "/departments", { status: "active", limit: 100 })
      .then((data) => setDepartments(data.items))
      .catch((requestError) => setError(requestError.response?.data?.message ?? "Could not load departments."));
  }, [loadUsers]);

  function openCreate() {
    setEditing(null);
    setForm(blankForm);
    setSetupToken("");
    setMessage("");
    setError("");
  }

  function openEdit(account) {
    setEditing(account);
    setForm({
      name: account.name,
      email: account.email,
      role: account.role,
      department: account.department ?? "",
      status: account.status,
    });
    setSetupToken("");
    setMessage("");
    setError("");
  }

  async function saveUser(event) {
    event.preventDefault();
    if (
      editing &&
      editing.status === "active" &&
      form.status === "inactive" &&
      !window.confirm(`Deactivate ${editing.name}'s account? Their current sessions will be revoked.`)
    ) {
      return;
    }
    setSaving(true);
    setMessage("");
    setError("");
    const body = {
      name: form.name.trim(),
      email: form.email.trim(),
      role: form.role,
      department: form.role === "Principal" ? null : form.department || null,
      ...(editing ? { status: form.status } : {}),
    };
    try {
      if (editing) {
        await managementRequest("patch", `/users/${editing.id}`, body);
        setMessage("Account updated.");
      } else {
        const created = await managementRequest("post", "/users", body);
        setSetupToken(created.passwordSetupToken);
        setMessage("Account created. Copy the one-time password setup token and deliver it through your institution's secure channel.");
      }
      setEditing(undefined);
      await loadUsers();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not save account.");
    } finally {
      setSaving(false);
    }
  }

  async function deactivate(account) {
    if (!window.confirm(`Deactivate ${account.name}'s account? Their current sessions will be revoked.`)) return;
    setMessage("");
    setError("");
    try {
      await managementRequest("post", `/users/${account.id}/deactivate`);
      setMessage(`${account.name}'s account deactivated.`);
      await loadUsers();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not deactivate account.");
    }
  }

  async function issuePasswordReset(account) {
    setMessage("");
    setError("");
    setSetupToken("");
    try {
      const response = await managementRequest("post", `/users/${account.id}/password-reset`);
      setSetupToken(response.passwordSetupToken);
      setMessage(`One-time setup token created for ${account.email}. Deliver it securely; it expires in 24 hours.`);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not issue password setup token.");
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
          <h1>Accounts</h1>
          <p>Provision institutional staff and leadership accounts. Create and manage student accounts from Students to keep each account linked to its student record.</p>
        </div>
        <button className="primary-button" onClick={openCreate} type="button"><Plus size={16} /> New account</button>
      </div>
      {message && <div className="form-message form-message--success" role="status">{message}</div>}
      {error && <div className="form-message form-message--error" role="alert">{error}</div>}
      {setupToken && <div className="one-time-token"><KeyRound size={17} /><div><strong>One-time password setup token</strong><code>{setupToken}</code><span>Displayed once. This is not the user's password.</span><Link className="text-link" to={`/set-password#token=${encodeURIComponent(setupToken)}`}>Open setup page</Link></div><button className="button button--secondary" onClick={async () => { try { await navigator.clipboard.writeText(`${window.location.origin}/set-password#token=${encodeURIComponent(setupToken)}`); setMessage("Secure password setup link copied."); } catch { setError("Could not copy the setup link. Copy it directly from the setup page URL."); } }} type="button">Copy setup link</button></div>}

      {editing !== undefined && (
        <div className="form-overlay" role="presentation">
          <section aria-labelledby="user-form-heading" aria-modal="true" className="management-form-card" role="dialog">
            <div className="form-card-heading"><div><div className="eyebrow eyebrow--muted">{editing ? "UPDATE RECORD" : "NEW RECORD"}</div><h2 id="user-form-heading">{editing ? "Edit account" : "Create account"}</h2></div><button aria-label="Close form" className="icon-button" onClick={() => setEditing(undefined)} type="button"><X size={18} /></button></div>
            <form className="management-form" onSubmit={saveUser}>
              {editing && error && <div className="form-message form-message--error" role="alert">{error}</div>}
              <label>Full name<input autoComplete="name" maxLength={120} onChange={(event) => updateForm("name", event.target.value)} required value={form.name} /></label>
              <label>Institutional email<input autoComplete="email" maxLength={254} onChange={(event) => updateForm("email", event.target.value)} required type="email" value={form.email} /></label>
              <label>Role<select onChange={(event) => updateForm("role", event.target.value)} value={form.role}>{roleOptions.map((role) => <option key={role} value={role}>{role}</option>)}</select></label>
              {form.role !== "Principal" && <label>Department<select onChange={(event) => updateForm("department", event.target.value)} required value={form.department}><option value="">Select department</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name} · {department.code}</option>)}</select></label>}
              {editing && <label>Status<select onChange={(event) => updateForm("status", event.target.value)} value={form.status}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>}
              {!editing && error && <div className="form-message form-message--error" role="alert">{error}</div>}
              {!editing && <p className="form-help">No password is shown or sent in this response. The account receives a one-time setup token which must be delivered securely and used within 24 hours.</p>}
              <div className="form-actions"><button className="button button--secondary" onClick={() => setEditing(undefined)} type="button">Cancel</button><button className="primary-button" disabled={saving} type="submit">{saving ? "Saving…" : editing ? "Save changes" : "Create account"}</button></div>
            </form>
          </section>
        </div>
      )}

      <section aria-label="Account list" className="management-panel">
        <form className="table-toolbar" onSubmit={(event) => { event.preventDefault(); setFilters((current) => ({ ...current, search: searchInput })); }}>
          <label className="search-box"><Search aria-hidden="true" size={17} /><input onChange={(event) => setSearchInput(event.target.value)} placeholder="Search name or email" value={searchInput} /></label>
          <select aria-label="Filter accounts by role" onChange={(event) => setFilters((current) => ({ ...current, role: event.target.value }))} value={filters.role}><option value="">All roles</option>{roleOptions.map((role) => <option key={role} value={role}>{role}</option>)}</select>
          <select aria-label="Filter accounts by status" onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))} value={filters.status}><option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select>
          <select aria-label="Filter accounts by department" onChange={(event) => setFilters((current) => ({ ...current, department: event.target.value }))} value={filters.department}><option value="">All departments</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select>
          <button className="button button--secondary" type="submit">Search</button>
        </form>
        <div className="table-scroll"><table className="management-table"><thead><tr><th>Account</th><th>Role</th><th>Department</th><th>Status</th><th>Created</th><th>Actions</th></tr></thead><tbody>
          {result.items.map((account) => <tr key={account.id}><td><strong>{account.name}</strong><span className="table-subtext">{account.email}</span></td><td>{account.role}</td><td>{account.departmentInfo?.name ?? "—"}</td><td><span className={`status-badge status-badge--${account.status}`}>{account.status}</span></td><td>{new Date(account.createdAt).toLocaleDateString()}</td><td><div className="table-actions"><button aria-label={`Edit ${account.name}`} className="table-icon-button" onClick={() => openEdit(account)} type="button"><Pencil size={15} /></button>{account.status === "active" && <button aria-label={`Create password setup token for ${account.name}`} className="table-icon-button" onClick={() => issuePasswordReset(account)} type="button"><KeyRound size={15} /></button>}{account.status === "active" && <button className="table-action-text" onClick={() => deactivate(account)} type="button">Deactivate</button>}</div></td></tr>)}
          {!loading && result.items.length === 0 && <tr><td colSpan="6"><div className="empty-state"><UsersRound size={23} /><strong>No accounts found</strong><span>Create an account or adjust search and filters.</span></div></td></tr>}
          {loading && <tr><td colSpan="6"><div className="loading-panel" role="status">Loading accounts…</div></td></tr>}
        </tbody></table></div>
        {result.pagination && <div className="pagination-row"><span>{result.pagination.total} account{result.pagination.total === 1 ? "" : "s"}</span><div><button className="button button--secondary" disabled={result.pagination.page <= 1 || loading} onClick={() => loadUsers(result.pagination.page - 1)} type="button">Previous</button><span>Page {result.pagination.page} of {Math.max(1, result.pagination.pages)}</span><button className="button button--secondary" disabled={result.pagination.page >= result.pagination.pages || loading} onClick={() => loadUsers(result.pagination.page + 1)} type="button">Next</button></div></div>}
      </section>
    </div>
  );
}
