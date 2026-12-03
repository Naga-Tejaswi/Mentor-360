import { useCallback, useEffect, useState } from "react";
import { MessageSquareText, Send } from "lucide-react";
import { useAuth } from "../auth/AuthContext.jsx";
import { managementRequest } from "../api.js";
import StudentSupportRequestsWorkspace from "./StudentSupportRequestsWorkspace.jsx";

const categories = [
  "Academic Difficulty",
  "Attendance Issue",
  "Meeting Request",
  "Career Guidance",
  "Course-Related Concern",
  "General Support",
  "Other",
];
const statuses = {
  Open: ["Open", "In Progress", "Closed"],
  "In Progress": ["In Progress", "Resolved", "Closed"],
  Resolved: ["Resolved", "Closed"],
  Closed: ["Closed"],
};

function dateLabel(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function StaffRequestsPage({ embedded = false }) {
  const { user } = useAuth();
  const [requests, setRequests] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [form, setForm] = useState({ category: categories[0], subject: "", description: "", priority: "Medium" });
  const [responses, setResponses] = useState({});
  const [statusUpdates, setStatusUpdates] = useState({});
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [response, notificationResponse] = await Promise.all([
        managementRequest("get", "/student-requests"),
        managementRequest("get", "/notifications"),
      ]);
      setRequests(response.requests ?? []);
      setNotifications(notificationResponse.notifications ?? []);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load student requests.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  async function createRequest(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await managementRequest("post", "/student-requests", {
        category: form.category,
        subject: form.subject,
        description: form.description,
        priority: form.priority,
      });
      setForm({ category: categories[0], subject: "", description: "", priority: "Medium" });
      setMessage("Your support request was submitted.");
      await loadRequests();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not submit the request.");
    } finally {
      setSaving(false);
    }
  }

  async function updateRequest(request) {
    const id = request.id ?? request._id;
    const responseText = responses[id]?.trim();
    const status = statusUpdates[id] ?? request.status;
    if (!responseText && status === request.status) return;
    setSavingId(id);
    setError("");
    setMessage("");
    try {
      await managementRequest("patch", `/student-requests/${id}`, {
        ...(responseText ? { response: responseText } : {}),
        ...(status !== request.status ? { status } : {}),
      });
      setResponses((current) => ({ ...current, [id]: "" }));
      setMessage("Request response/status updated.");
      await loadRequests();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not update the request.");
    } finally {
      setSavingId("");
    }
  }

  async function markNotificationRead(notification) {
    const id = notification.id ?? notification._id;
    setError("");
    try {
      await managementRequest("patch", `/notifications/${id}/read`, {});
      setNotifications((current) => current.map((item) =>
        (item.id ?? item._id) === id ? { ...item, readAt: new Date().toISOString(), read: true } : item));
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not mark notification as read.");
    }
  }

  return (
    <div className={embedded ? "phase6-page" : "admin-page phase6-page"}>
      {!embedded && <div className="admin-page-heading">
        <div><div className="eyebrow eyebrow--muted">{user.role === "Student" ? "STUDENT SUPPORT" : "SUPPORT WORKSPACE"}</div><h1>{user.role === "Student" ? "My support requests" : "Student requests"}</h1><p>{user.role === "Student" ? "Create a request and follow authorized mentor responses." : "Review requests only within your authorized student relationships."}</p></div>
        <span className="data-source-label"><MessageSquareText size={14} /> PRIVATE SUPPORT</span>
      </div>}
      {error && <div className="form-message form-message--error" role="alert">{error}</div>}
      {message && <div className="form-message form-message--success" role="status">{message}</div>}

      {user.role === "Student" && (
        <form className="management-panel phase6-form" onSubmit={createRequest}>
          <h2>Create a support request</h2>
          <div className="phase6-form-grid">
            <label>Category<select value={form.category} onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))}>{categories.map((category) => <option key={category}>{category}</option>)}</select></label>
            <label>Priority<select value={form.priority} onChange={(event) => setForm((current) => ({ ...current, priority: event.target.value }))}><option>Low</option><option>Medium</option><option>High</option><option>Urgent</option></select></label>
            <label className="phase6-form-span">Subject<input required maxLength={160} value={form.subject} onChange={(event) => setForm((current) => ({ ...current, subject: event.target.value }))} /></label>
            <label className="phase6-form-span">Description<textarea required maxLength={4000} rows={4} value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} /></label>
          </div>
          <button className="button button--primary" disabled={saving} type="submit">{saving ? "Submitting…" : "Submit request"}</button>
        </form>
      )}

      {user.role === "Student" && (
        <section className="management-panel">
          <div className="panel-heading"><div><div className="eyebrow eyebrow--muted">IN-APP UPDATES</div><h2>Notifications</h2></div></div>
          {notifications.length === 0
            ? <div className="empty-state"><MessageSquareText size={23} /><strong>No notifications</strong><span>Mentoring and request updates will appear here.</span></div>
            : <div className="activity-list">{notifications.map((notification) => {
              const id = notification.id ?? notification._id;
              return <article className="activity-row phase6-notification" key={id}><span className="activity-icon"><MessageSquareText size={15} /></span><div className="activity-description"><strong>{notification.title}</strong><span>{notification.message}</span></div>{!notification.read && !notification.readAt && <button aria-label="Mark notification as read" className="table-action-text" onClick={() => markNotificationRead(notification)} type="button">Mark read</button>}</article>;
            })}</div>}
        </section>
      )}

      <section className="management-panel">
        <div className="panel-heading"><div><div className="eyebrow eyebrow--muted">REQUEST HISTORY</div><h2>{requests.length} {requests.length === 1 ? "request" : "requests"}</h2></div></div>
        {loading ? <div className="loading-panel" role="status">Loading requests…</div>
          : requests.length === 0 ? <div className="empty-state"><MessageSquareText size={23} /><strong>No support requests</strong><span>Requests submitted by authorized students will appear here.</span></div>
            : <div className="phase6-card-list">{requests.map((request) => {
              const id = request.id ?? request._id;
              const canRespond = user.role === "Faculty/Mentor" && request.canRespond !== false;
              const history = request.responseHistory ?? [];
              return (
                <article className="phase6-record-card" key={id}>
                  <div className="phase6-record-heading"><div><strong>{request.subject}</strong><span>{request.student?.name ? `${request.student.name} · ` : ""}{request.category} · {dateLabel(request.createdAt)}</span></div><span className={`status-pill status-pill--${request.status?.toLowerCase().replace(" ", "-") ?? "open"}`}>{request.status}</span></div>
                  <p>{request.description}</p>
                  <div className="phase6-record-meta"><span>Priority: {request.priority}</span>{request.requestId && <span>Request ID: {request.requestId}</span>}</div>
                  {history.length > 0 && <div className="phase6-response-list"><strong>Responses</strong>{history.map((item, index) => <div className="phase6-response" key={item.id ?? item._id ?? index}><span>{item.author?.name ?? item.authorName ?? "Support team"} · {dateLabel(item.createdAt)}</span><p>{item.message ?? item.response}</p></div>)}</div>}
                  {canRespond && (
                    <div className="phase6-request-actions">
                      <label>Update status<select value={statusUpdates[id] ?? request.status} onChange={(event) => setStatusUpdates((current) => ({ ...current, [id]: event.target.value }))}>{(statuses[request.status] ?? [request.status]).map((status) => <option key={status}>{status}</option>)}</select></label>
                      <label>Response<textarea rows={2} value={responses[id] ?? ""} onChange={(event) => setResponses((current) => ({ ...current, [id]: event.target.value }))} placeholder="Write an authorized response" /></label>
                      <button className="button button--primary" disabled={savingId === id} onClick={() => updateRequest(request)} type="button"><Send size={14} /> {savingId === id ? "Saving…" : "Update request"}</button>
                    </div>
                  )}
                  {request.statusHistory?.length > 0 && <details className="phase6-status-history"><summary>Status history</summary>{request.statusHistory.map((item, index) => <p key={item.id ?? item._id ?? index}>{item.status} · {item.changedBy?.name ?? "Staff"} · {dateLabel(item.changedAt)}</p>)}</details>}
                </article>
              );
            })}</div>}
      </section>
    </div>
  );
}

export default function StudentRequestsPage({ embedded = false }) {
  const { user } = useAuth();
  if (user.role === "Student" && !embedded) {
    return <StudentSupportRequestsWorkspace />;
  }
  return <StaffRequestsPage embedded={embedded} />;
}
