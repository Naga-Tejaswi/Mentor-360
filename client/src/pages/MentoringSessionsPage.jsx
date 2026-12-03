import { useCallback, useEffect, useState } from "react";
import { CalendarClock, CheckCircle2, FileText } from "lucide-react";
import { useAuth } from "../auth/AuthContext.jsx";
import { managementRequest } from "../api.js";

const sessionTypes = [
  "Academic Guidance",
  "Attendance Discussion",
  "Career Guidance",
  "General Mentoring",
  "Other",
];

const emptySession = {
  studentId: "",
  sessionDate: "",
  sessionType: "General Mentoring",
  discussionSummary: "",
  studentConcerns: "",
  actionPlan: "",
  followUpDate: "",
  studentVisibleSummary: "",
  privateMentorNotes: "",
};

function dateTime(value) {
  if (!value) return "Not scheduled";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not scheduled" : date.toLocaleString();
}

function dateTimeLocal(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export default function MentoringSessionsPage({ embedded = false }) {
  const { user } = useAuth();
  const [sessions, setSessions] = useState([]);
  const [students, setStudents] = useState([]);
  const [form, setForm] = useState(emptySession);
  const [editing, setEditing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await managementRequest("get", "/mentoring-sessions");
      setSessions(response.sessions ?? []);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load mentoring sessions.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (user.role !== "Faculty/Mentor") return;
    managementRequest("get", "/mentoring-sessions/students")
      .then((response) => setStudents(response.students ?? []))
      .catch((requestError) => {
        setError(requestError.response?.data?.message ?? "Could not load your assigned students.");
      });
  }, [user.role]);

  function startEdit(session) {
    setEditing(session.id ?? session._id);
    setForm({
      studentId: session.student?.id ?? session.studentId ?? "",
      sessionDate: dateTimeLocal(session.sessionDate),
      sessionType: session.type,
      discussionSummary: session.discussionSummary ?? "",
      studentConcerns: session.studentConcerns ?? "",
      actionPlan: session.actionPlan ?? "",
      followUpDate: dateTimeLocal(session.followUpDate),
      studentVisibleSummary: session.studentVisibleSummary ?? "",
      privateMentorNotes: session.privateMentorNotes ?? "",
    });
    setError("");
    setMessage("");
  }

  async function saveSession(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    const body = {
      sessionDate: new Date(form.sessionDate).toISOString(),
      type: form.sessionType,
      discussionSummary: form.discussionSummary,
      studentConcerns: form.studentConcerns,
      actionPlan: form.actionPlan,
      followUpDate: form.followUpDate ? new Date(form.followUpDate).toISOString() : null,
      studentVisibleSummary: form.studentVisibleSummary,
      privateMentorNotes: form.privateMentorNotes,
      ...(editing ? {} : { studentId: form.studentId }),
    };
    try {
      await managementRequest(editing ? "patch" : "post", editing ? `/mentoring-sessions/${editing}` : "/mentoring-sessions", body);
      setMessage(editing ? "Mentoring session updated." : "Mentoring session recorded.");
      setForm(emptySession);
      setEditing(null);
      await loadSessions();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not save mentoring session.");
    } finally {
      setSaving(false);
    }
  }

  async function completeFollowUp(session) {
    const id = session.id ?? session._id;
    setError("");
    setMessage("");
    try {
      await managementRequest("patch", `/mentoring-sessions/${id}`, { followUpCompleted: true });
      setMessage("Follow-up marked complete.");
      await loadSessions();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not complete follow-up.");
    }
  }

  return (
    <div className={embedded ? "phase6-page" : "admin-page phase6-page"}>
      {!embedded && <div className="admin-page-heading">
        <div><div className="eyebrow eyebrow--muted">MENTOR WORKSPACE</div><h1>Mentoring sessions</h1><p>Document sessions, action plans, and follow-ups for allocated students.</p></div>
        <span className="data-source-label"><CalendarClock size={14} /> ASSIGNED STUDENTS ONLY</span>
      </div>}
      {error && <div className="form-message form-message--error" role="alert">{error}</div>}
      {message && <div className="form-message form-message--success" role="status">{message}</div>}

      {user.role === "Faculty/Mentor" && (
        <form className="management-panel phase6-form" onSubmit={saveSession}>
          <h2>{editing ? "Update session" : "Record mentoring session"}</h2>
          <div className="phase6-form-grid">
            {!editing && <label>Assigned student<select required value={form.studentId} onChange={(event) => setForm((current) => ({ ...current, studentId: event.target.value }))}><option value="">Select a student</option>{students.map((student) => <option key={student.id} value={student.id}>{student.name}</option>)}</select></label>}
            <label>Session date and time<input required type="datetime-local" value={form.sessionDate} onChange={(event) => setForm((current) => ({ ...current, sessionDate: event.target.value }))} /></label>
            <label>Session type<select value={form.sessionType} onChange={(event) => setForm((current) => ({ ...current, sessionType: event.target.value }))}>{sessionTypes.map((type) => <option key={type}>{type}</option>)}</select></label>
            <label>Discussion summary<textarea required rows={3} value={form.discussionSummary} onChange={(event) => setForm((current) => ({ ...current, discussionSummary: event.target.value }))} /></label>
            <label>Student concerns<textarea rows={3} value={form.studentConcerns} onChange={(event) => setForm((current) => ({ ...current, studentConcerns: event.target.value }))} /></label>
            <label>Action plan<textarea rows={3} value={form.actionPlan} onChange={(event) => setForm((current) => ({ ...current, actionPlan: event.target.value }))} /></label>
            <label>Follow-up date<input type="datetime-local" value={form.followUpDate} onChange={(event) => setForm((current) => ({ ...current, followUpDate: event.target.value }))} /></label>
            <label>Student-visible summary<textarea rows={3} value={form.studentVisibleSummary} onChange={(event) => setForm((current) => ({ ...current, studentVisibleSummary: event.target.value }))} /></label>
            <label>Private mentor notes<textarea rows={3} value={form.privateMentorNotes} onChange={(event) => setForm((current) => ({ ...current, privateMentorNotes: event.target.value }))} /></label>
          </div>
          <div className="phase6-form-actions">
            <button className="button button--primary" disabled={saving} type="submit">{saving ? "Saving…" : editing ? "Save changes" : "Record session"}</button>
            {editing && <button className="button button--secondary" onClick={() => { setEditing(null); setForm(emptySession); }} type="button">Cancel edit</button>}
          </div>
        </form>
      )}

      <section className="management-panel">
        <div className="panel-heading"><div><div className="eyebrow eyebrow--muted">HISTORY</div><h2>Session records</h2></div></div>
        {loading ? <div className="loading-panel" role="status">Loading mentoring history…</div>
          : sessions.length === 0 ? <div className="empty-state"><FileText size={23} /><strong>No mentoring sessions yet</strong><span>Recorded sessions and follow-up tasks will appear here.</span></div>
            : <div className="phase6-card-list">{sessions.map((session) => {
              const id = session.id ?? session._id;
              return (
                <article className="phase6-record-card" key={id}>
                  <div className="phase6-record-heading"><div><strong>{session.student?.name ?? session.studentName ?? "Student"}</strong><span>{session.type} · {dateTime(session.sessionDate)}</span></div><span className={`status-pill status-pill--${session.status?.toLowerCase() ?? "scheduled"}`}>{session.status ?? "Scheduled"}</span></div>
                  {session.discussionSummary && <p><b>Discussion:</b> {session.discussionSummary}</p>}
                  {session.studentConcerns && <p><b>Concerns:</b> {session.studentConcerns}</p>}
                  {session.actionPlan && <p><b>Action plan:</b> {session.actionPlan}</p>}
                  {session.studentVisibleSummary && user.role === "Student" && <p><b>Summary:</b> {session.studentVisibleSummary}</p>}
                  {session.privateMentorNotes && user.role === "Faculty/Mentor" && <p><b>Private notes:</b> {session.privateMentorNotes}</p>}
                  <div className="phase6-record-footer">
                    <span>Follow-up: {dateTime(session.followUpDate)} · {session.followUpCompleted ? "Complete" : "Pending"}</span>
                    {user.role === "Faculty/Mentor" && <>
                      <button className="table-action-text" onClick={() => startEdit(session)} type="button">Edit plan</button>
                      {session.followUpDate && !session.followUpCompleted && <button className="table-action-text" onClick={() => completeFollowUp(session)} type="button"><CheckCircle2 size={14} /> Mark follow-up complete</button>}
                    </>}
                  </div>
                </article>
              );
            })}</div>}
      </section>
    </div>
  );
}
