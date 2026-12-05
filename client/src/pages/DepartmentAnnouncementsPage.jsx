import { useCallback, useEffect, useState } from "react";
import { Megaphone, NotebookPen, Plus, Send, Trash2 } from "lucide-react";
import { managementRequest } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleString();
}

export default function DepartmentAnnouncementsPage() {
  const { user } = useAuth();
  const isHod = user?.role === "HOD";
  const isPrincipal = user?.role === "Principal";
  const [department, setDepartment] = useState(null);
  const [announcements, setAnnouncements] = useState([]);
  const [observations, setObservations] = useState([]);
  const [form, setForm] = useState({ title: "", body: "", audience: "all", expiresAt: "" });
  const [observationForm, setObservationForm] = useState({ title: "", body: "" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadDepartmentUpdates = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const announcementsRequest = managementRequest(
        "get",
        isPrincipal ? "/institution/announcements" : "/department/announcements",
        { limit: 100 },
      );
      const observationsRequest = isHod
        ? managementRequest("get", "/department/observations", { limit: 100 })
        : Promise.resolve(null);
      const [announcementData, observationData] = await Promise.all([
        announcementsRequest,
        observationsRequest,
      ]);
      setDepartment(announcementData.department ?? null);
      setAnnouncements(announcementData.announcements ?? []);
      setObservations(observationData?.observations ?? []);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load department updates.");
    } finally {
      setLoading(false);
    }
  }, [isHod, isPrincipal]);

  useEffect(() => {
    loadDepartmentUpdates();
  }, [loadDepartmentUpdates]);

  async function publishAnnouncement(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await managementRequest("post", isPrincipal ? "/institution/announcements" : "/department/announcements", {
        ...form,
        expiresAt: form.expiresAt || null,
      });
      setForm({ title: "", body: "", audience: "all", expiresAt: "" });
      setMessage(isPrincipal
        ? "Institutional announcement published to the selected audience."
        : "Announcement published to the selected department audience.");
      await loadDepartmentUpdates();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not publish the announcement.");
    } finally {
      setSaving(false);
    }
  }

  async function deactivateAnnouncement(announcement) {
    if (!window.confirm(`Stop showing “${announcement.title}” to ${isPrincipal ? "the institution" : "the department"}?`)) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await managementRequest("post", isPrincipal
        ? `/institution/announcements/${announcement.id}/deactivate`
        : `/department/announcements/${announcement.id}/deactivate`, {});
      setMessage("Announcement deactivated.");
      await loadDepartmentUpdates();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not deactivate the announcement.");
    } finally {
      setSaving(false);
    }
  }

  async function saveObservation(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await managementRequest("post", "/department/observations", observationForm);
      setObservationForm({ title: "", body: "" });
      setMessage("Department observation recorded in the HOD-only log.");
      await loadDepartmentUpdates();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not save the department observation.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="admin-page department-updates-page">
      <div className="admin-page-heading">
        <div>
          <div className="eyebrow eyebrow--muted">{isPrincipal ? "INSTITUTION ADMINISTRATION" : isHod ? "DEPARTMENT ADMINISTRATION" : "DEPARTMENT UPDATES"}</div>
          <h1>{isPrincipal ? "Institutional announcements" : isHod ? "Announcements & observations" : "Department announcements"}</h1>
          <p>
            {isPrincipal
              ? "Publish institution-wide notices to the selected role audience."
              : department
              ? `${department.name} · ${department.code}. Updates are scoped to your account’s department.`
              : "Read official announcements for your department."}
          </p>
        </div>
        {(isHod || isPrincipal) && <span className="data-source-label"><Megaphone size={14} /> {isPrincipal ? "PRINCIPAL" : "HOD-SCOPED"}</span>}
      </div>
      {message && <div className="form-message form-message--success" role="status">{message}</div>}
      {error && <div className="form-message form-message--error" role="alert">{error}</div>}

      {(isHod || isPrincipal) && (
        <section className="management-panel department-update-editor">
          <div className="panel-heading">
            <div><div className="eyebrow eyebrow--muted">PUBLISH UPDATE</div><h2>{isPrincipal ? "New institutional announcement" : "New department announcement"}</h2></div>
          </div>
          <form className="management-form department-update-form" onSubmit={publishAnnouncement}>
            <label>Title
              <input maxLength={120} onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))} required value={form.title} />
            </label>
            <label>Audience
              <select onChange={(event) => setForm((current) => ({ ...current, audience: event.target.value }))} value={form.audience}>
                <option value="all">{isPrincipal ? "All students, mentors, and HODs" : "Students and mentors"}</option>
                <option value="students">Students</option>
                <option value="mentors">Mentors</option>
                {isPrincipal && <option value="hods">HODs</option>}
              </select>
            </label>
            <label>Optional expiry date
              <input min={new Date().toISOString().slice(0, 10)} onChange={(event) => setForm((current) => ({ ...current, expiresAt: event.target.value }))} type="date" value={form.expiresAt} />
            </label>
            <label className="department-update-body">Announcement
              <textarea maxLength={3000} onChange={(event) => setForm((current) => ({ ...current, body: event.target.value }))} required rows={4} value={form.body} />
            </label>
            <button className="button button--primary" disabled={saving} type="submit"><Send size={16} /> {saving ? "Publishing…" : "Publish announcement"}</button>
          </form>
        </section>
      )}

      <section aria-label="Department announcements" className="management-panel">
        <div className="panel-heading">
          <div><div className="eyebrow eyebrow--muted">OFFICIAL UPDATES</div><h2>Current announcements</h2></div>
          <span>{announcements.length} active</span>
        </div>
        {loading
          ? <div className="loading-panel" role="status">Loading department announcements…</div>
          : announcements.length
            ? <div className="department-update-list">
                {announcements.map((announcement) => (
                  <article className="department-update-card" key={announcement.id}>
                    <div className="department-update-card__heading">
                      <div><h3>{announcement.title}</h3><span>{announcement.audience === "all" ? "All eligible users" : announcement.audience} · Published {formatDate(announcement.publishedAt)}</span></div>
                      {(isHod || isPrincipal) && <button aria-label={`Deactivate ${announcement.title}`} className="button button--secondary" disabled={saving} onClick={() => deactivateAnnouncement(announcement)} type="button"><Trash2 size={15} /> Deactivate</button>}
                    </div>
                    <p>{announcement.body}</p>
                    {announcement.expiresAt && <small>Expires {formatDate(announcement.expiresAt)}</small>}
                  </article>
                ))}
              </div>
            : <div className="empty-state"><Megaphone size={22} /><strong>No active announcements</strong><span>Department updates will appear here when published.</span></div>}
      </section>

      {isHod && (
        <section className="leadership-chart-grid department-observations-grid">
          <div className="management-panel department-update-editor">
            <div className="panel-heading">
              <div><div className="eyebrow eyebrow--muted">HOD-ONLY LOG</div><h2>Record a department observation</h2></div>
            </div>
            <p className="leadership-privacy-note">Internal department-level notes visible to HOD accounts assigned to this department. Avoid adding sensitive student details here; use the approved student support and records workflows.</p>
            <form className="management-form department-update-form" onSubmit={saveObservation}>
              <label>Title
                <input maxLength={120} onChange={(event) => setObservationForm((current) => ({ ...current, title: event.target.value }))} required value={observationForm.title} />
              </label>
              <label>Observation
                <textarea maxLength={3000} onChange={(event) => setObservationForm((current) => ({ ...current, body: event.target.value }))} required rows={4} value={observationForm.body} />
              </label>
              <button className="button button--secondary" disabled={saving} type="submit"><Plus size={16} /> Save observation</button>
            </form>
          </div>
          <section aria-label="Internal department observations" className="management-panel">
            <div className="panel-heading">
              <div><div className="eyebrow eyebrow--muted">HOD-ONLY DEPARTMENT LOG</div><h2>Recent observations</h2></div>
            </div>
            {loading
              ? <div className="loading-panel" role="status">Loading observations…</div>
              : observations.length
                ? <div className="department-update-list">
                    {observations.map((observation) => (
                      <article className="department-update-card" key={observation.id}>
                        <div className="department-update-card__heading"><div><h3><NotebookPen size={15} /> {observation.title}</h3><span>{observation.createdBy ?? "HOD"} · {formatDate(observation.createdAt)}</span></div></div>
                        <p>{observation.body}</p>
                      </article>
                    ))}
                  </div>
                : <div className="empty-state"><NotebookPen size={22} /><strong>No department observations recorded</strong><span>Internal HOD notes will be listed here.</span></div>}
          </section>
        </section>
      )}
    </div>
  );
}
