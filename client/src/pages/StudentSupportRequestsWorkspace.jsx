import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Clock3,
  FileText,
  FilterX,
  MessageSquareText,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import { getHealth, managementRequest } from "../api.js";

const categories = [
  "Academic Difficulty",
  "Attendance Concern",
  "Assignment or Internal Assessment",
  "Personal or Well-being Support",
  "Mentor Appointment",
  "Administrative Support",
  "Other",
];

const filterCategories = [
  ...categories,
  "Attendance Issue",
  "Meeting Request",
  "Career Guidance",
  "Course-Related Concern",
  "General Support",
];

const statusLabels = {
  Open: "Submitted",
  "In Progress": "In Progress",
  "Awaiting Student Response": "Awaiting Student Response",
  Resolved: "Resolved",
  Closed: "Closed",
};

const initialForm = {
  category: categories[0],
  priority: "Medium",
  subject: "",
  description: "",
  preferredAt: "",
  sessionType: "Academic Guidance",
  meetingMode: "In-person",
};

const initialFilters = {
  search: "",
  category: "",
  priority: "",
  status: "",
  sort: "newest",
  page: 1,
  pageSize: 10,
};

function formatDate(value, includeTime = true) {
  if (!value) return "Not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Not recorded"
    : new Intl.DateTimeFormat(undefined, includeTime
      ? { dateStyle: "medium", timeStyle: "short" }
      : { dateStyle: "medium" }).format(date);
}

function statusClass(status) {
  return status?.toLowerCase().replaceAll(" ", "-") ?? "unknown";
}

function requestCategoryLabel(category) {
  const legacyLabels = {
    "Attendance Issue": "Attendance Concern",
    "Meeting Request": "Mentor Appointment",
    "Course-Related Concern": "Academic Difficulty",
    "General Support": "Personal or Well-being Support",
  };
  return legacyLabels[category] ?? category;
}

function responseAuthor(entry) {
  return entry.author?.name ??
    entry.respondedBy?.name ??
    entry.authorName ??
    "Support team";
}

function isStudentReply(entry) {
  return entry.author?.role === "Student" || entry.respondedBy?.role === "Student";
}

function SupportRequestDetails({
  request,
  onClose,
  reply,
  onReplyChange,
  onReplySubmit,
  replySaving,
  replyError,
  detailsRef,
}) {
  const history = request.responseHistory ?? [];
  const canReply = ["Open", "In Progress", "Awaiting Student Response"].includes(request.status);

  return (
    <div className="support-request-overlay" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section
        aria-labelledby="support-request-detail-title"
        aria-modal="true"
        className="support-request-drawer"
        ref={detailsRef}
        role="dialog"
        tabIndex={-1}
      >
        <header className="support-detail-header">
          <div>
            <span className="eyebrow eyebrow--muted">REQUEST DETAILS</span>
            <h2 id="support-request-detail-title">{request.subject}</h2>
            <span className={`support-status support-status--${statusClass(request.status)}`}>
              {statusLabels[request.status] ?? request.status}
            </span>
          </div>
          <button aria-label="Close request details" className="table-icon-button" onClick={onClose} type="button">
            <X aria-hidden="true" size={18} />
          </button>
        </header>

        <div className="support-detail-scroll">
          <section aria-label="Request information" className="support-detail-section">
            <h3>Request information</h3>
            <dl className="support-detail-grid">
              <div><dt>Request ID</dt><dd>{request.requestId}</dd></div>
              <div><dt>Category</dt><dd>{requestCategoryLabel(request.category)}</dd></div>
              <div><dt>Priority</dt><dd>{request.priority}</dd></div>
              <div><dt>Assigned mentor or staff</dt><dd>{request.assignedMentor?.name ?? "Not assigned"}</dd></div>
              <div><dt>Submitted</dt><dd>{formatDate(request.createdAt)}</dd></div>
              <div><dt>Last updated</dt><dd>{formatDate(request.updatedAt)}</dd></div>
              {request.resolvedAt && (
                <div><dt>Resolved</dt><dd>{formatDate(request.resolvedAt)}</dd></div>
              )}
            </dl>
            <div className="support-detail-description">
              <strong>Subject</strong>
              <p>{request.subject}</p>
              <strong>Description</strong>
              <p>{request.description}</p>
            </div>
            {request.meetingPreferences && (
              <div className="support-detail-meeting">
                <CalendarClock aria-hidden="true" size={16} />
                <span>
                  Preferred appointment: {request.meetingPreferences.sessionType} ·{" "}
                  {formatDate(request.meetingPreferences.preferredAt)} ·{" "}
                  {request.meetingPreferences.meetingMode}
                  <small>This is a preference, not a confirmed appointment.</small>
                </span>
              </div>
            )}
            {request.resolutionSummary && (
              <div className="support-resolution-summary">
                <strong>Resolution summary</strong>
                <p>{request.resolutionSummary}</p>
              </div>
            )}
          </section>

          <section aria-label="Request conversation" className="support-detail-section">
            <div className="support-detail-section-heading">
              <h3>Conversation</h3>
              <span>{history.length} message{history.length === 1 ? "" : "s"}</span>
            </div>
            {history.length === 0
              ? <p className="support-detail-empty">There are no responses yet. Your assigned mentor will be notified of your request.</p>
              : (
                <div className="support-conversation">
                  {history.map((entry, index) => {
                    const studentMessage = isStudentReply(entry);
                    return (
                      <article
                        className={`support-message${studentMessage ? " support-message--student" : ""}`}
                        key={`${entry.createdAt}-${index}`}
                      >
                        <div>
                          <strong>{studentMessage ? "You" : responseAuthor(entry)}</strong>
                          <time>{formatDate(entry.createdAt)}</time>
                        </div>
                        <p>{entry.response ?? entry.message}</p>
                      </article>
                    );
                  })}
                </div>
              )}
          </section>

          <section aria-label="Status history" className="support-detail-section">
            <h3>Status history</h3>
            {request.statusHistory?.length
              ? (
                <ol className="support-status-history">
                  {request.statusHistory.map((entry, index) => (
                    <li key={`${entry.changedAt}-${index}`}>
                      <span className="support-status-history-dot" />
                      <div>
                        <strong>{statusLabels[entry.status] ?? entry.status}</strong>
                        <time>{formatDate(entry.changedAt)}</time>
                      </div>
                    </li>
                  ))}
                </ol>
              )
              : <p className="support-detail-empty">No status changes have been recorded.</p>}
          </section>

          {canReply ? (
            <form className="support-reply-form" onSubmit={onReplySubmit}>
              <label htmlFor="support-reply">Add a follow-up message</label>
              <textarea
                id="support-reply"
                maxLength={3000}
                onChange={(event) => onReplyChange(event.target.value)}
                placeholder="Share an update or answer your mentor's question"
                required
                rows={4}
                value={reply}
              />
              <div className="support-reply-footer">
                <span>{reply.length}/3000 characters</span>
                <button className="button button--primary" disabled={replySaving || !reply.trim()} type="submit">
                  <Send aria-hidden="true" size={14} />
                  {replySaving ? "Sending…" : "Send follow-up"}
                </button>
              </div>
              {replyError && <p className="support-inline-error" role="alert">{replyError}</p>}
            </form>
          ) : (
            <p className="support-detail-closed" role="status">
              This request is {request.status?.toLowerCase()}. Replies are not available in its current state.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

export default function StudentSupportRequestsWorkspace({ embedded = false }) {
  const [requests, setRequests] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 10, total: 0, pages: 0 });
  const [filters, setFilters] = useState(initialFilters);
  const [searchText, setSearchText] = useState("");
  const [form, setForm] = useState(initialForm);
  const [fieldErrors, setFieldErrors] = useState({});
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reply, setReply] = useState("");
  const [replySaving, setReplySaving] = useState(false);
  const [replyError, setReplyError] = useState("");
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const formRef = useRef(null);
  const categoryRef = useRef(null);
  const detailsRef = useRef(null);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await managementRequest("get", "/student-requests", {
        search: filters.search || undefined,
        category: filters.category || undefined,
        priority: filters.priority || undefined,
        status: filters.status || undefined,
        sort: filters.sort,
        page: filters.page,
        pageSize: filters.pageSize,
      });
      setRequests(result.requests ?? []);
      setPagination(result.pagination ?? { ...initialFilters, total: (result.requests ?? []).length, pages: 1 });
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load your support requests.");
    } finally {
      setLoading(false);
    }
  }, [filters]);

  const loadNotifications = useCallback(async () => {
    try {
      const result = await managementRequest("get", "/notifications");
      setNotifications(result.notifications ?? []);
    } catch {
      setNotifications([]);
    }
  }, []);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  useEffect(() => {
    let active = true;
    getHealth()
      .then((result) => {
        if (active) setHealth(result);
      })
      .catch(() => {
        if (active) setHealth({ status: "unavailable" });
      });
    void loadNotifications();
    return () => {
      active = false;
    };
  }, [loadNotifications]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilters((current) => current.search === searchText
        ? current
        : { ...current, search: searchText.trim(), page: 1 });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  useEffect(() => {
    if (!selectedRequest) return undefined;
    detailsRef.current?.focus();
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setSelectedRequest(null);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [selectedRequest]);

  const apiOnline = health?.api?.status === "ok";
  const databaseOnline = health?.database?.connected === true;
  const systemOnline = apiOnline && databaseOnline;
  const unreadCount = notifications.filter((notification) => !notification.readAt).length;

  function updateFilter(field, value) {
    setFilters((current) => ({ ...current, [field]: value, page: 1 }));
  }

  function resetFilters() {
    setSearchText("");
    setFilters(initialFilters);
  }

  function focusRequestForm() {
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    window.setTimeout(() => categoryRef.current?.focus(), 150);
  }

  function validateForm() {
    const nextErrors = {};
    const subject = form.subject.trim();
    const description = form.description.trim();
    if (!subject) nextErrors.subject = "Enter a subject for your request.";
    else if (subject.length > 160) nextErrors.subject = "Subject must be 160 characters or fewer.";
    if (!description) nextErrors.description = "Describe the support you need.";
    else if (description.length > 3000) nextErrors.description = "Description must be 3000 characters or fewer.";
    if (form.preferredAt) {
      const requestedDate = new Date(form.preferredAt);
      if (Number.isNaN(requestedDate.getTime()) || requestedDate <= new Date()) {
        nextErrors.preferredAt = "Choose a future date and time.";
      }
    }
    setFieldErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  async function createRequest(event) {
    event.preventDefault();
    setSuccess("");
    setError("");
    if (!validateForm()) return;
    setSaving(true);
    try {
      const body = {
        category: form.category,
        priority: form.priority,
        subject: form.subject.trim(),
        description: form.description.trim(),
        ...(form.category === "Mentor Appointment" && form.preferredAt
          ? {
              meetingPreferences: {
                sessionType: form.sessionType,
                preferredAt: new Date(form.preferredAt).toISOString(),
                meetingMode: form.meetingMode,
              },
            }
          : {}),
      };
      const result = await managementRequest("post", "/student-requests", body);
      if (!result.request?.id) throw new Error("The server did not confirm the support request.");
      setForm(initialForm);
      setFieldErrors({});
      setSuccess(`Request ${result.request.requestId} was submitted successfully. Your assigned mentor has been notified.`);
      setFilters((current) => ({ ...current, page: 1, sort: "newest" }));
      await Promise.all([loadRequests(), loadNotifications()]);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? requestError.message ?? "Could not submit your request. Your form values are still available to retry.");
    } finally {
      setSaving(false);
    }
  }

  async function openDetails(requestItem) {
    const id = requestItem.id;
    setSelectedRequest(null);
    setReply("");
    setReplyError("");
    setDetailsLoading(true);
    setError("");
    try {
      const result = await managementRequest("get", `/student-requests/${id}`);
      setSelectedRequest(result.request);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load request details.");
    } finally {
      setDetailsLoading(false);
    }
  }

  async function submitReply(event) {
    event.preventDefault();
    if (!selectedRequest || !reply.trim()) return;
    setReplySaving(true);
    setReplyError("");
    try {
      const result = await managementRequest(
        "post",
        `/student-requests/${selectedRequest.id}/replies`,
        { message: reply.trim() },
      );
      setSelectedRequest(result.request);
      setReply("");
      setSuccess("Your follow-up message was sent to your assigned mentor.");
      await Promise.all([loadRequests(), loadNotifications()]);
    } catch (requestError) {
      setReplyError(requestError.response?.data?.message ?? "Could not send your message. Your text is preserved so you can retry.");
    } finally {
      setReplySaving(false);
    }
  }

  function updateForm(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  }

  const showingFrom = pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.pageSize + 1;
  const showingTo = Math.min(pagination.page * pagination.pageSize, pagination.total);

  return (
    <div className={embedded ? "phase6-page student-support-requests" : "admin-page phase6-page student-support-requests"}>
      <nav aria-label="Breadcrumb" className="support-breadcrumb">
        <Link to="/student/dashboard">Workspace</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">My Support Requests</span>
      </nav>

      <header className="support-page-heading">
        <div>
          <div className="eyebrow eyebrow--muted">STUDENT SUPPORT</div>
          <h1>My Support Requests</h1>
          <p>Submit academic or student-support concerns and track responses from your assigned mentor.</p>
        </div>
        <button className="button button--primary" onClick={focusRequestForm} type="button">
          <Plus aria-hidden="true" size={16} />New Support Request
        </button>
      </header>

      <div className={`support-service-status${systemOnline ? " support-service-status--online" : " support-service-status--offline"}`} role="status">
        <span aria-hidden="true" className="support-service-dot" />
        <ShieldCheck aria-hidden="true" size={15} />
        <span>{health == null
          ? "Checking API and database"
          : systemOnline
            ? "Support service operational"
            : "Support service unavailable"}</span>
        {unreadCount > 0 && (
          <Link to="/student/notifications">{unreadCount} unread notification{unreadCount === 1 ? "" : "s"}</Link>
        )}
      </div>

      {error && (
        <div className="form-message form-message--error support-page-error" role="alert">
          <span>{error}</span>
          {!loading && (
            <button className="text-link" onClick={() => void loadRequests()} type="button">
              <RefreshCw aria-hidden="true" size={14} />Retry
            </button>
          )}
        </div>
      )}
      {success && <div className="form-message form-message--success" role="status">{success}</div>}

      <section aria-labelledby="support-new-request-title" className="management-panel support-create-panel" ref={formRef}>
        <div className="support-panel-heading">
          <span className="support-panel-icon"><FileText aria-hidden="true" size={18} /></span>
          <div>
            <h2 id="support-new-request-title">Create a support request</h2>
            <p>Share the concern you would like your mentor or authorized staff to review.</p>
          </div>
        </div>
        <form className="support-request-form" noValidate onSubmit={createRequest}>
          <div className="support-request-form-grid">
            <label>
              Category <span aria-hidden="true">*</span>
              <select
                onChange={(event) => updateForm("category", event.target.value)}
                ref={categoryRef}
                value={form.category}
              >
                {categories.map((category) => <option key={category} value={category}>{category}</option>)}
              </select>
            </label>
            <label>
              Priority <span aria-hidden="true">*</span>
              <select onChange={(event) => updateForm("priority", event.target.value)} value={form.priority}>
                {["Low", "Medium", "High"].map((priority) => <option key={priority}>{priority}</option>)}
              </select>
            </label>
            <label className="support-field-wide">
              Subject <span aria-hidden="true">*</span>
              <input
                aria-describedby={fieldErrors.subject ? "support-subject-error" : undefined}
                aria-invalid={Boolean(fieldErrors.subject)}
                maxLength={160}
                onChange={(event) => updateForm("subject", event.target.value)}
                placeholder="Briefly describe what you need help with"
                value={form.subject}
              />
              {fieldErrors.subject && <span className="support-field-error" id="support-subject-error">{fieldErrors.subject}</span>}
            </label>
            <label className="support-field-wide">
              Detailed description <span aria-hidden="true">*</span>
              <textarea
                aria-describedby={fieldErrors.description ? "support-description-error" : "support-description-help"}
                aria-invalid={Boolean(fieldErrors.description)}
                maxLength={3000}
                onChange={(event) => updateForm("description", event.target.value)}
                placeholder="Add relevant details so your mentor can understand how to support you."
                rows={5}
                value={form.description}
              />
              <span className={fieldErrors.description ? "support-field-error" : "support-field-help"} id={fieldErrors.description ? "support-description-error" : "support-description-help"}>
                {fieldErrors.description ?? `${form.description.length}/3000 characters. Share only information relevant to this request.`}
              </span>
            </label>
            {form.category === "Mentor Appointment" && (
              <div className="support-appointment-fields support-field-wide">
                <div className="support-appointment-heading">
                  <CalendarClock aria-hidden="true" size={16} />
                  <span>Optional appointment preferences</span>
                </div>
                <div className="support-request-form-grid">
                  <label>
                    Preferred date and time
                    <input
                      aria-describedby={fieldErrors.preferredAt ? "support-date-error" : undefined}
                      aria-invalid={Boolean(fieldErrors.preferredAt)}
                      onChange={(event) => updateForm("preferredAt", event.target.value)}
                      type="datetime-local"
                      value={form.preferredAt}
                    />
                    {fieldErrors.preferredAt && <span className="support-field-error" id="support-date-error">{fieldErrors.preferredAt}</span>}
                  </label>
                  <label>
                    Session purpose
                    <select onChange={(event) => updateForm("sessionType", event.target.value)} value={form.sessionType}>
                      {["Academic Guidance", "Attendance Discussion", "Career Guidance", "General Mentoring", "Other"]
                        .map((type) => <option key={type}>{type}</option>)}
                    </select>
                  </label>
                  <label>
                    Preferred meeting mode
                    <select onChange={(event) => updateForm("meetingMode", event.target.value)} value={form.meetingMode}>
                      <option>In-person</option><option>Online</option>
                    </select>
                  </label>
                </div>
                <small>A requested time is only a preference. Your mentor must confirm any appointment.</small>
              </div>
            )}
          </div>
          <div className="support-form-footer">
            <span>Requests are visible only to authorized staff responsible for your support.</span>
            <button className="button button--primary" disabled={saving} type="submit">
              <Send aria-hidden="true" size={14} />{saving ? "Submitting…" : "Submit request"}
            </button>
          </div>
        </form>
      </section>

      <section aria-labelledby="support-request-history-title" className="management-panel support-history-panel">
        <div className="support-history-heading">
          <div>
            <div className="eyebrow eyebrow--muted">YOUR RECORDS</div>
            <h2 id="support-request-history-title">Request history</h2>
            {!loading && <p>{pagination.total} request{pagination.total === 1 ? "" : "s"} recorded</p>}
          </div>
          <button aria-label="Refresh support requests" className="table-icon-button" disabled={loading} onClick={() => void loadRequests()} type="button">
            <RefreshCw aria-hidden="true" size={16} />
          </button>
        </div>

        <div aria-label="Search and filter support requests" className="support-request-filters">
          <label className="support-search-field">
            <span>Search requests</span>
            <span className="support-search-input">
              <Search aria-hidden="true" size={15} />
              <input
                onChange={(event) => setSearchText(event.target.value)}
                placeholder="Subject or request ID"
                value={searchText}
              />
            </span>
          </label>
          <label>
            Category
            <select onChange={(event) => updateFilter("category", event.target.value)} value={filters.category}>
              <option value="">All categories</option>
              {filterCategories.map((category) => <option key={category}>{category}</option>)}
            </select>
          </label>
          <label>
            Priority
            <select onChange={(event) => updateFilter("priority", event.target.value)} value={filters.priority}>
              <option value="">All priorities</option>
              {["Low", "Medium", "High", "Urgent"].map((priority) => <option key={priority}>{priority}</option>)}
            </select>
          </label>
          <label>
            Status
            <select onChange={(event) => updateFilter("status", event.target.value)} value={filters.status}>
              <option value="">All statuses</option>
              {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label>
            Sort by
            <select onChange={(event) => updateFilter("sort", event.target.value)} value={filters.sort}>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="updated">Recently updated</option>
            </select>
          </label>
          <button className="support-reset-filters" onClick={resetFilters} type="button">
            <FilterX aria-hidden="true" size={14} />Reset filters
          </button>
        </div>

        {loading ? (
          <div aria-label="Loading support requests" className="support-request-skeleton-list" role="status">
            {[0, 1, 2].map((item) => <div className="support-request-skeleton" key={item} />)}
          </div>
        ) : requests.length === 0 ? (
          <div className="support-request-empty">
            <span className="support-empty-icon"><MessageSquareText aria-hidden="true" size={22} /></span>
            <strong>{pagination.total === 0 ? "No support requests yet" : "No requests match these filters"}</strong>
            <p>{pagination.total === 0
              ? "When you submit a request, you can track its status and replies here."
              : "Try changing the search or filters to find your request."}</p>
            {pagination.total === 0
              ? <button className="button button--primary" onClick={focusRequestForm} type="button">Create your first request</button>
              : <button className="support-reset-filters" onClick={resetFilters} type="button">Reset filters</button>}
          </div>
        ) : (
          <>
            <div className="support-request-list">
              {requests.map((item) => {
                const latestResponse = item.responseHistory?.at(-1);
                return (
                  <article className="support-request-card" key={item.id}>
                    <div className="support-request-card-top">
                      <div className="support-request-title">
                        <span className="support-request-id">{item.requestId}</span>
                        <h3>{item.subject}</h3>
                        <span>{requestCategoryLabel(item.category)}</span>
                      </div>
                      <span className={`support-status support-status--${statusClass(item.status)}`}>
                        {statusLabels[item.status] ?? item.status}
                      </span>
                    </div>
                    <p className="support-request-preview">{item.description}</p>
                    <div className="support-request-card-meta">
                      <span className={`support-priority support-priority--${statusClass(item.priority)}`}>
                        {item.priority} priority
                      </span>
                      <span><Clock3 aria-hidden="true" size={13} />Submitted {formatDate(item.createdAt)}</span>
                      <span>Updated {formatDate(item.updatedAt)}</span>
                      <span>Assigned to {item.assignedMentor?.name ?? "Not assigned"}</span>
                    </div>
                    {latestResponse && (
                      <div className="support-latest-response">
                        <strong>Latest update · {responseAuthor(latestResponse)}</strong>
                        <p>{latestResponse.response ?? latestResponse.message}</p>
                      </div>
                    )}
                    <div className="support-request-card-footer">
                      <span>{item.responseHistory?.length ?? 0} message{item.responseHistory?.length === 1 ? "" : "s"}</span>
                      <button className="text-link" disabled={detailsLoading} onClick={() => void openDetails(item)} type="button">
                        {detailsLoading ? "Loading…" : "View details"}<ChevronDown aria-hidden="true" size={14} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
            <div aria-label="Request pagination" className="support-pagination">
              <span>Showing {showingFrom}–{showingTo} of {pagination.total}</span>
              <div>
                <button
                  aria-label="Previous page"
                  className="table-icon-button"
                  disabled={loading || pagination.page <= 1}
                  onClick={() => setFilters((current) => ({ ...current, page: current.page - 1 }))}
                  type="button"
                ><ArrowLeft aria-hidden="true" size={15} /></button>
                <span>Page {pagination.page} of {Math.max(pagination.pages, 1)}</span>
                <button
                  aria-label="Next page"
                  className="table-icon-button"
                  disabled={loading || pagination.page >= pagination.pages}
                  onClick={() => setFilters((current) => ({ ...current, page: current.page + 1 }))}
                  type="button"
                ><ArrowRight aria-hidden="true" size={15} /></button>
              </div>
            </div>
          </>
        )}
      </section>

      <p className="support-privacy-note">
        <AlertCircle aria-hidden="true" size={14} />
        Support requests are reviewed by your assigned mentor and authorized institutional staff. Do not include passwords or unrelated sensitive information.
      </p>

      {detailsLoading && (
        <div className="support-detail-loading" role="status">
          <RefreshCw aria-hidden="true" size={16} />Loading request details…
        </div>
      )}
      {selectedRequest && (
        <SupportRequestDetails
          detailsRef={detailsRef}
          onClose={() => setSelectedRequest(null)}
          onReplyChange={setReply}
          onReplySubmit={submitReply}
          reply={reply}
          replyError={replyError}
          replySaving={replySaving}
          request={selectedRequest}
        />
      )}
      <span className="sr-only" aria-live="polite">
        {success || (health == null ? "Checking service connectivity." : systemOnline ? "Support service operational." : "Support service unavailable.")}
      </span>
      <CheckCircle2 className="sr-only" aria-hidden="true" />
    </div>
  );
}
