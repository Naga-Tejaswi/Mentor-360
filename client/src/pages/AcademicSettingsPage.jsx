import { useEffect, useState } from "react";
import { managementRequest } from "../api.js";

const blankSettings = {
  academicYear: "",
  semester: "",
  enrollmentStatus: "open",
  minimumAttendancePercentage: "",
};

export default function AcademicSettingsPage() {
  const [settings, setSettings] = useState(blankSettings);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    managementRequest("get", "/academic-settings")
      .then(({ settings: saved }) => {
        if (saved) setSettings({
          academicYear: saved.academicYear,
          semester: saved.semester,
          enrollmentStatus: saved.enrollmentStatus,
          minimumAttendancePercentage: saved.minimumAttendancePercentage ?? "",
        });
      })
      .catch((requestError) => setError(requestError.response?.data?.message ?? "Could not load academic settings."))
      .finally(() => setLoading(false));
  }, []);

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setMessage("");
    setError("");
    try {
      const result = await managementRequest("put", "/academic-settings", {
        ...settings,
        minimumAttendancePercentage: settings.minimumAttendancePercentage === ""
          ? null
          : Number(settings.minimumAttendancePercentage),
      });
      setSettings({
        academicYear: result.settings.academicYear,
        semester: result.settings.semester,
        enrollmentStatus: result.settings.enrollmentStatus,
        minimumAttendancePercentage: result.settings.minimumAttendancePercentage ?? "",
      });
      setMessage("Academic settings saved.");
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not save academic settings.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="admin-page">
      <div className="admin-page-heading"><div><div className="eyebrow eyebrow--muted">ADMINISTRATION</div><h1>Academic settings</h1><p>Set the current academic period, enrollment availability, and attendance requirement.</p></div></div>
      {message && <div className="form-message form-message--success" role="status">{message}</div>}
      {error && <div className="form-message form-message--error" role="alert">{error}</div>}
      <section aria-labelledby="academic-settings-heading" className="management-panel settings-panel">
        <div className="panel-heading"><div><div className="eyebrow eyebrow--muted">INSTITUTION CONFIGURATION</div><h2 id="academic-settings-heading">Current academic period</h2></div></div>
        {loading ? <div className="loading-panel" role="status">Loading academic settings…</div> : <form className="management-form settings-form" onSubmit={save}>
          <label>Academic year<input maxLength={9} onChange={(event) => setSettings((current) => ({ ...current, academicYear: event.target.value }))} placeholder="2026-2027" pattern="\d{4}-\d{4}" required value={settings.academicYear} /></label>
          <label>Semester<input maxLength={40} onChange={(event) => setSettings((current) => ({ ...current, semester: event.target.value }))} placeholder="Semester 1" required value={settings.semester} /></label>
          <label>Enrollment status<select onChange={(event) => setSettings((current) => ({ ...current, enrollmentStatus: event.target.value }))} value={settings.enrollmentStatus}><option value="open">Open</option><option value="closed">Closed</option></select></label>
          <label>Minimum attendance requirement (%)<input aria-describedby="attendance-requirement-help" min="1" max="100" onChange={(event) => setSettings((current) => ({ ...current, minimumAttendancePercentage: event.target.value }))} placeholder="Not configured" step="0.1" type="number" value={settings.minimumAttendancePercentage} /><small id="attendance-requirement-help">Optional. Leave blank until the institution confirms its official requirement.</small></label>
          <div><button className="primary-button" disabled={saving} type="submit">{saving ? "Saving…" : "Save settings"}</button></div>
        </form>}
      </section>
    </div>
  );
}
