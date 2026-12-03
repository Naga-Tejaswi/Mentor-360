import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Bell,
  BookOpenCheck,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Mail,
  MapPin,
  MessageSquareText,
  Send,
  Star,
  UserRound,
  UsersRound,
  Video,
} from "lucide-react";
import { Link } from "react-router-dom";
import { managementRequest } from "../api.js";

const SESSION_TYPES = [
  "Academic Guidance",
  "Attendance Discussion",
  "Career Guidance",
  "General Mentoring",
  "Other",
];
const PAGE_SIZE = 8;
const EMPTY_REQUEST_FORM = {
  sessionType: SESSION_TYPES[0],
  subject: "",
  description: "",
  preferredAt: "",
  meetingMode: "In-person",
};
const RELATED_NOTIFICATION_TYPES = new Set([
  "session_created",
  "session_updated",
  "session_completed",
  "followup_scheduled",
  "followup_approaching",
  "meeting_upcoming",
  "request_created",
  "request_updated",
  "request_response",
]);

function formatDate(value, withTime = true) {
  if (!value) return "Not scheduled";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return date.toLocaleString(undefined, withTime
    ? { dateStyle: "medium", timeStyle: "short" }
    : { dateStyle: "medium" });
}

function initials(name) {
  return (name ?? "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "FM";
}

function requestStatusLabel(request) {
  if (request.status === "Closed" &&
    request.statusHistory?.some((entry) => entry.note === "Cancelled by student.")) {
    return "Cancelled by you";
  }
  if (request.status === "Open") return "Awaiting mentor response";
  if (request.status === "In Progress") return "Being reviewed";
  return request.status;
}

function statusClass(status) {
  return `mentor-status mentor-status--${status.toLowerCase().replaceAll(" ", "-")}`;
}

function ErrorMessage({ children, onRetry }) {
  return (
    <div className="mentor-error" role="alert">
      <AlertCircle aria-hidden="true" size={18} />
      <span>{children}</span>
      {onRetry && <button onClick={onRetry} type="button">Retry</button>}
    </div>
  );
}

function SessionCard({ session, feedbackForm, onFeedbackChange, onFeedbackSubmit, savingFeedback }) {
  const hasFeedback = Boolean(session.studentFeedback);
  const meetingLink = /^https:\/\//i.test(session.meetingLink ?? "") ? session.meetingLink : null;
  return (
    <article className="mentor-session-card">
      <div className="mentor-session-card__heading">
        <div>
          <div className="mentor-session-type">{session.type}</div>
          <h3>{formatDate(session.sessionDate)}</h3>
          {session.sessionEnd && <span className="mentor-session-end">Ends {formatDate(session.sessionEnd)}</span>}
        </div>
        <span className={statusClass(session.status)}>{session.status}</span>
      </div>

      <div className="mentor-session-meta">
        <span><CalendarClock aria-hidden="true" size={15} />{session.sessionMode ?? "Meeting mode not recorded"}</span>
        {session.location && <span><MapPin aria-hidden="true" size={15} />{session.location}</span>}
        {meetingLink && <a href={meetingLink} rel="noreferrer" target="_blank"><Video aria-hidden="true" size={15} />Join online session</a>}
      </div>

      <div className="mentor-session-details">
        <div>
          <strong>Session summary</strong>
          <p>{session.studentVisibleSummary || "Your mentor has not shared a session summary yet."}</p>
        </div>
        <div>
          <strong>Agreed actions</strong>
          <p>{session.actionPlan || "No action items have been recorded."}</p>
        </div>
      </div>

      <div className="mentor-session-footer">
        <span>
          <Clock3 aria-hidden="true" size={14} />
          {session.followUpDate
            ? `Follow-up ${formatDate(session.followUpDate, false)}${session.followUpCompleted ? " · Complete" : " · Pending"}`
            : "No follow-up recorded"}
        </span>
        {session.status === "Completed" && !hasFeedback && (
          <button
            className="mentor-text-button"
            onClick={() => onFeedbackChange(session.id, {
              open: !feedbackForm?.open,
              rating: feedbackForm?.rating ?? "5",
              comment: feedbackForm?.comment ?? "",
            })}
            type="button"
          >
            <Star aria-hidden="true" size={15} /> {feedbackForm?.open ? "Close feedback" : "Leave feedback"}
          </button>
        )}
      </div>

      {hasFeedback && (
        <div className="mentor-session-feedback" role="status">
          <CheckCircle2 aria-hidden="true" size={16} />
          <span>
            Feedback submitted · {session.studentFeedback.rating}/5 · {formatDate(session.studentFeedback.submittedAt, false)}
          </span>
        </div>
      )}

      {feedbackForm?.open && !hasFeedback && (
        <form className="mentor-feedback-form" onSubmit={(event) => onFeedbackSubmit(event, session)}>
          <label>
            Session rating
            <select
              onChange={(event) => onFeedbackChange(session.id, { ...feedbackForm, rating: event.target.value })}
              value={feedbackForm.rating}
            >
              {[5, 4, 3, 2, 1].map((rating) => <option key={rating} value={rating}>{rating} / 5</option>)}
            </select>
          </label>
          <label>
            Comments <span className="mentor-optional-label">Optional</span>
            <textarea
              maxLength={2000}
              onChange={(event) => onFeedbackChange(session.id, { ...feedbackForm, comment: event.target.value })}
              rows={3}
              value={feedbackForm.comment}
            />
          </label>
          <button className="button button--primary" disabled={savingFeedback} type="submit">
            {savingFeedback ? "Submitting…" : "Submit session feedback"}
          </button>
        </form>
      )}
    </article>
  );
}

export default function StudentMentorPage() {
  const [mentor, setMentor] = useState(null);
  const [assignment, setAssignment] = useState(null);
  const [mentorLoading, setMentorLoading] = useState(true);
  const [mentorError, setMentorError] = useState("");

  const [sessions, setSessions] = useState([]);
  const [sessionPagination, setSessionPagination] = useState({ page: 1, pages: 0, total: 0 });
  const [sessionFilters, setSessionFilters] = useState({
    view: "all",
    status: "",
    type: "",
    from: "",
    to: "",
    page: 1,
  });
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState("");

  const [requests, setRequests] = useState([]);
  const [requestsLoading, setRequestsLoading] = useState(true);
  const [requestsError, setRequestsError] = useState("");
  const [notifications, setNotifications] = useState([]);
  const [notificationsError, setNotificationsError] = useState("");

  const [requestOpen, setRequestOpen] = useState(false);
  const [requestForm, setRequestForm] = useState(EMPTY_REQUEST_FORM);
  const [submittingRequest, setSubmittingRequest] = useState(false);
  const [cancellingRequestId, setCancellingRequestId] = useState("");
  const [feedbackForms, setFeedbackForms] = useState({});
  const [savingFeedbackId, setSavingFeedbackId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadMentor = useCallback(async () => {
    setMentorLoading(true);
    setMentorError("");
    try {
      const response = await managementRequest("get", "/student/mentor");
      setMentor(response.mentor ?? null);
      setAssignment(response.assignment ?? null);
    } catch (requestError) {
      setMentorError(requestError.response?.data?.message ?? "Could not load mentor information.");
    } finally {
      setMentorLoading(false);
    }
  }, []);

  const loadRequests = useCallback(async () => {
    setRequestsLoading(true);
    setRequestsError("");
    try {
      const response = await managementRequest("get", "/student-requests", { category: "Meeting Request" });
      setRequests(response.requests ?? []);
    } catch (requestError) {
      setRequestsError(requestError.response?.data?.message ?? "Could not load session requests.");
    } finally {
      setRequestsLoading(false);
    }
  }, []);

  const loadNotifications = useCallback(async () => {
    setNotificationsError("");
    try {
      const response = await managementRequest("get", "/notifications");
      setNotifications((response.notifications ?? [])
        .filter((notification) => RELATED_NOTIFICATION_TYPES.has(notification.type))
        .slice(0, 6));
    } catch (requestError) {
      setNotificationsError(requestError.response?.data?.message ?? "Could not load mentoring notifications.");
    }
  }, []);

  const loadSessions = useCallback(async () => {
    setSessionsLoading(true);
    setSessionsError("");
    const query = { page: sessionFilters.page, pageSize: PAGE_SIZE };
    if (sessionFilters.view === "upcoming") query.upcoming = "true";
    if (sessionFilters.status) query.status = sessionFilters.status;
    if (sessionFilters.type) query.type = sessionFilters.type;
    if (sessionFilters.from) query.from = sessionFilters.from;
    if (sessionFilters.to) query.to = sessionFilters.to;
    try {
      const response = await managementRequest("get", "/student/mentoring-history", query);
      setSessions(response.sessions ?? []);
      setSessionPagination(response.pagination ?? { page: sessionFilters.page, pages: 0, total: 0 });
    } catch (requestError) {
      setSessionsError(requestError.response?.data?.message ?? "Could not load mentoring sessions.");
    } finally {
      setSessionsLoading(false);
    }
  }, [sessionFilters]);

  useEffect(() => {
    loadMentor();
    loadRequests();
    loadNotifications();
  }, [loadMentor, loadNotifications, loadRequests]);

  useEffect(() => {
    function refreshAssignmentOnFocus() {
      loadMentor();
      loadNotifications();
    }

    window.addEventListener("focus", refreshAssignmentOnFocus);
    return () => window.removeEventListener("focus", refreshAssignmentOnFocus);
  }, [loadMentor, loadNotifications]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  function updateSessionFilter(field, value) {
    setSessionFilters((current) => ({ ...current, [field]: value, page: 1 }));
  }

  async function submitSessionRequest(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    const requestedAt = new Date(requestForm.preferredAt);
    if (Number.isNaN(requestedAt.getTime()) || requestedAt.getTime() <= Date.now()) {
      setError("Choose a valid future preferred date and time.");
      return;
    }
    if (!window.confirm("Send this session request to your assigned mentor? The requested time is a preference and is not a confirmed appointment.")) {
      return;
    }
    setSubmittingRequest(true);
    try {
      const response = await managementRequest("post", "/student-requests", {
        category: "Meeting Request",
        subject: requestForm.subject.trim(),
        description: requestForm.description.trim(),
        meetingPreferences: {
          sessionType: requestForm.sessionType,
          preferredAt: requestedAt.toISOString(),
          meetingMode: requestForm.meetingMode,
        },
      });
      setRequestForm(EMPTY_REQUEST_FORM);
      setRequestOpen(false);
      setMessage("Your session request was sent. It is awaiting a mentor response; the preferred time is not a confirmed appointment.");
      if (response.request) {
        setRequests((current) => [response.request, ...current.filter((item) => item.id !== response.request.id)]);
      } else {
        await loadRequests();
      }
      await loadNotifications();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not submit the session request.");
    } finally {
      setSubmittingRequest(false);
    }
  }

  async function cancelRequest(request) {
    if (!window.confirm("Cancel this pending session request?")) return;
    setError("");
    setMessage("");
    setCancellingRequestId(request.id);
    try {
      const response = await managementRequest("post", `/student-requests/${request.id}/cancel`, {});
      setRequests((current) => current.map((item) => item.id === request.id
        ? response.request ?? { ...item, status: "Closed", statusHistory: [...(item.statusHistory ?? []), { note: "Cancelled by student." }] }
        : item));
      setMessage("Your pending request was cancelled.");
      await loadNotifications();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not cancel this session request.");
    } finally {
      setCancellingRequestId("");
    }
  }

  async function submitFeedback(event, session) {
    event.preventDefault();
    const form = feedbackForms[session.id];
    if (!form) return;
    setError("");
    setMessage("");
    setSavingFeedbackId(session.id);
    try {
      const response = await managementRequest(
        "post",
        `/student/mentoring-sessions/${session.id}/feedback`,
        { rating: Number(form.rating), comment: form.comment.trim() },
      );
      setSessions((current) => current.map((item) => item.id === session.id
        ? { ...item, studentFeedback: response.feedback }
        : item));
      setFeedbackForms((current) => ({ ...current, [session.id]: { ...form, open: false } }));
      setMessage("Your session feedback was submitted.");
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not submit session feedback.");
    } finally {
      setSavingFeedbackId("");
    }
  }

  const pendingRequests = requests.filter((request) => ["Open", "In Progress"].includes(request.status));
  const minPreferredAt = new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 16);

  return (
    <div className="admin-page mentor-page">
      <header className="mentor-page-heading">
        <div>
          <div className="eyebrow eyebrow--muted">STUDENT SUPPORT</div>
          <h1>My Mentor</h1>
          <p>Your faculty mentor, session requests, and student-visible mentoring updates.</p>
        </div>
        <button className="button button--primary" onClick={() => setRequestOpen((open) => !open)} type="button">
          <CalendarDays aria-hidden="true" size={16} />
          {requestOpen ? "Close request form" : "Request a session"}
        </button>
      </header>

      {error && <ErrorMessage>{error}</ErrorMessage>}
      {message && <div className="form-message form-message--success mentor-message" role="status">{message}</div>}

      <section aria-labelledby="mentor-assigned-heading" className="management-panel mentor-panel">
        <div className="panel-heading mentor-panel-heading">
          <div>
            <div className="eyebrow eyebrow--muted">YOUR SUPPORT CONTACT</div>
            <h2 id="mentor-assigned-heading"><UsersRound aria-hidden="true" size={18} /> Assigned faculty mentor</h2>
          </div>
          {assignment?.status && <span className={statusClass(assignment.status)}>{assignment.status}</span>}
        </div>
        {mentorLoading ? (
          <div className="mentor-loading-card" role="status">
            <span className="mentor-skeleton mentor-skeleton--avatar" />
            <span className="mentor-skeleton mentor-skeleton--details" />
          </div>
        ) : mentorError ? (
          <ErrorMessage onRetry={loadMentor}>{mentorError}</ErrorMessage>
        ) : mentor ? (
          <div className="mentor-contact-card">
            <div aria-label={`${initials(mentor.name)} initials`} className="mentor-avatar">{initials(mentor.name)}</div>
            <div className="mentor-contact-details">
              <h3>{mentor.name}</h3>
              <div className="mentor-contact-tags">
                {mentor.facultyId && <span>Faculty ID · {mentor.facultyId}</span>}
                {mentor.designation && <span>{mentor.designation}</span>}
                {mentor.department?.name && <span>{mentor.department.name}</span>}
              </div>
              {mentor.email && <a className="mentor-email" href={`mailto:${mentor.email}`}><Mail aria-hidden="true" size={15} />{mentor.email}</a>}
              <small>Assigned {assignment?.assignmentDate ? formatDate(assignment.assignmentDate, false) : "date not recorded"}</small>
            </div>
            <div className="mentor-contact-actions">
              {mentor.email && <a className="button button--secondary" href={`mailto:${mentor.email}`}><Mail aria-hidden="true" size={15} />Contact mentor</a>}
              <button className="button button--primary" onClick={() => setRequestOpen(true)} type="button"><CalendarDays aria-hidden="true" size={15} />Request session</button>
            </div>
          </div>
        ) : (
          <div className="mentor-empty-state">
            <span className="mentor-empty-icon"><UserRound aria-hidden="true" size={20} /></span>
            <div>
              <strong>{assignment?.status === "inactive" ? "Your mentor assignment is unavailable" : "No mentor has been assigned yet"}</strong>
              <p>{assignment?.status === "inactive"
                ? "The assigned mentor account is not currently active. Please contact your department office."
                : "Your institution has not assigned a faculty mentor to your account. Contact your department office for assistance."}</p>
            </div>
          </div>
        )}
      </section>

      {requestOpen && (
        <section aria-labelledby="mentor-request-heading" className="management-panel mentor-request-panel">
          <div className="panel-heading">
            <div>
              <div className="eyebrow eyebrow--muted">APPOINTMENT REQUEST</div>
              <h2 id="mentor-request-heading">Request a mentoring session</h2>
            </div>
          </div>
          {!mentor ? (
            <div className="mentor-inline-note">A current mentor assignment is required before requesting a session.</div>
          ) : (
            <>
              <p className="mentor-request-explainer">Your preferred time is a request only. A session is scheduled only after your mentor responds.</p>
              <form className="mentor-request-form" onSubmit={submitSessionRequest}>
                <label>
                  Session purpose
                  <select
                    onChange={(event) => setRequestForm((current) => ({ ...current, sessionType: event.target.value }))}
                    value={requestForm.sessionType}
                  >
                    {SESSION_TYPES.map((type) => <option key={type}>{type}</option>)}
                  </select>
                </label>
                <label>
                  Short title
                  <input
                    maxLength={160}
                    onChange={(event) => setRequestForm((current) => ({ ...current, subject: event.target.value }))}
                    required
                    value={requestForm.subject}
                  />
                </label>
                <label>
                  Preferred date and time
                  <input
                    min={minPreferredAt}
                    onChange={(event) => setRequestForm((current) => ({ ...current, preferredAt: event.target.value }))}
                    required
                    type="datetime-local"
                    value={requestForm.preferredAt}
                  />
                </label>
                <label>
                  Preferred meeting mode
                  <select
                    onChange={(event) => setRequestForm((current) => ({ ...current, meetingMode: event.target.value }))}
                    value={requestForm.meetingMode}
                  >
                    <option>In-person</option>
                    <option>Online</option>
                  </select>
                </label>
                <label className="mentor-request-description">
                  What would you like support with?
                  <textarea
                    maxLength={3000}
                    onChange={(event) => setRequestForm((current) => ({ ...current, description: event.target.value }))}
                    required
                    rows={4}
                    value={requestForm.description}
                  />
                </label>
                <div className="mentor-request-actions">
                  <button className="button button--primary" disabled={submittingRequest} type="submit">
                    <Send aria-hidden="true" size={15} />
                    {submittingRequest ? "Sending request…" : "Send session request"}
                  </button>
                  <span>No email is sent from this form. Your mentor will be notified in the application.</span>
                </div>
              </form>
            </>
          )}
        </section>
      )}

      <section aria-labelledby="mentor-sessions-heading" className="management-panel mentor-panel">
        <div className="panel-heading mentor-panel-heading">
          <div>
            <div className="eyebrow eyebrow--muted">APPOINTMENTS & FOLLOW-UP</div>
            <h2 id="mentor-sessions-heading"><CalendarClock aria-hidden="true" size={18} /> Mentoring sessions</h2>
          </div>
          <Link className="mentor-history-link" to="/student/mentoring-history">Full mentoring history <ArrowDown aria-hidden="true" size={14} /></Link>
        </div>

        <div className="mentor-session-filters">
          <label>
            View
            <select
              onChange={(event) => updateSessionFilter("view", event.target.value)}
              value={sessionFilters.view}
            >
              <option value="all">All sessions</option>
              <option value="upcoming">Upcoming sessions</option>
            </select>
          </label>
          <label>
            Status
            <select onChange={(event) => updateSessionFilter("status", event.target.value)} value={sessionFilters.status}>
              <option value="">All statuses</option>
              <option>Scheduled</option>
              <option>Completed</option>
              <option>Cancelled</option>
            </select>
          </label>
          <label>
            Session type
            <select onChange={(event) => updateSessionFilter("type", event.target.value)} value={sessionFilters.type}>
              <option value="">All types</option>
              {SESSION_TYPES.map((type) => <option key={type}>{type}</option>)}
            </select>
          </label>
          <label>
            From
            <input onChange={(event) => updateSessionFilter("from", event.target.value)} type="date" value={sessionFilters.from} />
          </label>
          <label>
            To
            <input onChange={(event) => updateSessionFilter("to", event.target.value)} type="date" value={sessionFilters.to} />
          </label>
          <button
            className="mentor-reset-button"
            onClick={() => setSessionFilters({ view: "all", status: "", type: "", from: "", to: "", page: 1 })}
            type="button"
          >
            Reset filters
          </button>
        </div>

        {sessionsError && <ErrorMessage onRetry={loadSessions}>{sessionsError}</ErrorMessage>}
        {sessionsLoading ? (
          <div className="mentor-session-list" role="status">
            {[0, 1].map((item) => <div className="mentor-skeleton mentor-skeleton--session" key={item} />)}
          </div>
        ) : sessions.length === 0 ? (
          <div className="mentor-empty-state mentor-empty-state--center">
            <span className="mentor-empty-icon"><CalendarDays aria-hidden="true" size={20} /></span>
            <div>
              <strong>{sessionFilters.view === "upcoming" ? "No upcoming sessions" : "No sessions match these filters"}</strong>
              <p>{sessionFilters.view === "upcoming"
                ? "A scheduled appointment will appear here after your mentor confirms it."
                : "Completed sessions, cancelled sessions, and shared follow-up plans will be listed here."}</p>
              {sessionFilters.view === "all" && <button className="mentor-text-button" onClick={() => setSessionFilters({ view: "all", status: "", type: "", from: "", to: "", page: 1 })} type="button">Reset filters</button>}
            </div>
          </div>
        ) : (
          <>
            <div className="mentor-session-list">
              {sessions.map((session) => (
                <SessionCard
                  feedbackForm={feedbackForms[session.id]}
                  key={session.id}
                  onFeedbackChange={(id, value) => setFeedbackForms((current) => ({ ...current, [id]: value }))}
                  onFeedbackSubmit={submitFeedback}
                  savingFeedback={savingFeedbackId === session.id}
                  session={session}
                />
              ))}
            </div>
            {sessionPagination.pages > 1 && (
              <nav aria-label="Mentoring session pages" className="mentor-pagination">
                <span>Page {sessionPagination.page} of {sessionPagination.pages} · {sessionPagination.total} sessions</span>
                <div>
                  <button
                    aria-label="Previous session page"
                    disabled={sessionPagination.page <= 1 || sessionsLoading}
                    onClick={() => setSessionFilters((current) => ({ ...current, page: current.page - 1 }))}
                    type="button"
                  ><ArrowUp aria-hidden="true" size={14} /> Previous</button>
                  <button
                    aria-label="Next session page"
                    disabled={sessionPagination.page >= sessionPagination.pages || sessionsLoading}
                    onClick={() => setSessionFilters((current) => ({ ...current, page: current.page + 1 }))}
                    type="button"
                  >Next <ArrowDown aria-hidden="true" size={14} /></button>
                </div>
              </nav>
            )}
          </>
        )}
      </section>

      <section aria-labelledby="mentor-requests-heading" className="management-panel mentor-panel">
        <div className="panel-heading mentor-panel-heading">
          <div>
            <div className="eyebrow eyebrow--muted">REQUEST TRACKING</div>
            <h2 id="mentor-requests-heading"><MessageSquareText aria-hidden="true" size={18} /> Session requests</h2>
          </div>
          {pendingRequests.length > 0 && <span className="mentor-count-badge">{pendingRequests.length} awaiting update</span>}
        </div>
        {requestsError ? <ErrorMessage onRetry={loadRequests}>{requestsError}</ErrorMessage>
          : requestsLoading ? <div className="mentor-skeleton mentor-skeleton--request" role="status" />
            : requests.length === 0 ? (
              <div className="mentor-empty-state">
                <span className="mentor-empty-icon"><MessageSquareText aria-hidden="true" size={19} /></span>
                <div><strong>No session requests</strong><p>Requests you submit will appear here with their current status.</p></div>
              </div>
            ) : (
              <div className="mentor-request-list">
                {requests.map((request) => (
                  <article className="mentor-request-card" key={request.id}>
                    <div className="mentor-request-card__top">
                      <div>
                        <strong>{request.subject}</strong>
                        <span>{request.meetingPreferences?.sessionType ?? request.category} · Submitted {formatDate(request.createdAt, false)}</span>
                      </div>
                      <span className={statusClass(request.status)}>{requestStatusLabel(request)}</span>
                    </div>
                    <p>{request.description}</p>
                    {request.meetingPreferences && (
                      <div className="mentor-request-preference">
                        Preferred {formatDate(request.meetingPreferences.preferredAt)} · {request.meetingPreferences.meetingMode}
                      </div>
                    )}
                    {request.responseHistory?.map((entry, index) => (
                      <div className="mentor-request-response" key={`${request.id}-response-${index}`}>
                        <strong>Mentor response · {formatDate(entry.createdAt, false)}</strong>
                        <p>{entry.response}</p>
                      </div>
                    ))}
                    <div className="mentor-request-card__footer">
                      {request.status === "Open" && (
                        <button
                          className="mentor-text-button mentor-text-button--danger"
                          disabled={cancellingRequestId === request.id}
                          onClick={() => cancelRequest(request)}
                          type="button"
                        >
                          {cancellingRequestId === request.id ? "Cancelling…" : "Cancel pending request"}
                        </button>
                      )}
                      {request.status === "Open" && <span>Awaiting mentor response · not a confirmed session</span>}
                    </div>
                  </article>
                ))}
              </div>
            )}
      </section>

      <section aria-labelledby="mentor-notifications-heading" className="management-panel mentor-panel">
        <div className="panel-heading mentor-panel-heading">
          <div>
            <div className="eyebrow eyebrow--muted">IN-APP UPDATES</div>
            <h2 id="mentor-notifications-heading"><Bell aria-hidden="true" size={18} /> Mentoring notifications</h2>
          </div>
          <Link className="mentor-history-link" to="/student/notifications">All notifications <ArrowDown aria-hidden="true" size={14} /></Link>
        </div>
        {notificationsError ? (
          <ErrorMessage onRetry={loadNotifications}>{notificationsError}</ErrorMessage>
        ) : notifications.length === 0 ? (
          <div className="mentor-inline-note">No mentoring notifications are available. In-app updates appear here after the system records a supported session or request event.</div>
        ) : (
          <div className="mentor-notification-list">
            {notifications.map((notification) => (
              <article className="mentor-notification" key={notification.id}>
                <span className="mentor-empty-icon"><Bell aria-hidden="true" size={15} /></span>
                <div><strong>{notification.title}</strong><p>{notification.message}</p><small>{formatDate(notification.createdAt)}</small></div>
                {!notification.readAt && <span className="mentor-unread-dot" aria-label="Unread" />}
              </article>
            ))}
          </div>
        )}
      </section>

      <div className="mentor-page-footer">
        <BookOpenCheck aria-hidden="true" size={15} />
        Appointment preferences are not confirmed until your mentor schedules a session. No reminder email is sent by this page.
      </div>
    </div>
  );
}
