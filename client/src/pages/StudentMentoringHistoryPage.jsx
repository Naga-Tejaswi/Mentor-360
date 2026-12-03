import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, CalendarCheck2 } from "lucide-react";
import { managementRequest } from "../api.js";

const SESSION_TYPES = [
  "Academic Guidance",
  "Attendance Discussion",
  "Career Guidance",
  "General Mentoring",
  "Other",
];

function sessionDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export default function StudentMentoringHistoryPage() {
  const [sessions, setSessions] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 0, total: 0 });
  const [filters, setFilters] = useState({ status: "", type: "", from: "", to: "", page: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setError("");
    const query = { page: filters.page, pageSize: 20 };
    if (filters.status) query.status = filters.status;
    if (filters.type) query.type = filters.type;
    if (filters.from) query.from = filters.from;
    if (filters.to) query.to = filters.to;
    try {
      const result = await managementRequest("get", "/student/mentoring-history", query);
      setSessions(result.sessions ?? []);
      setPagination(result.pagination ?? { page: filters.page, pages: 0, total: 0 });
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load mentoring history.");
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  function updateFilter(field, value) {
    setFilters((current) => ({ ...current, [field]: value, page: 1 }));
  }

  return (
    <div className="admin-page mentor-page mentor-history-page">
      <div className="admin-page-heading">
        <div>
          <div className="eyebrow eyebrow--muted">STUDENT SUPPORT</div>
          <h1>Mentoring history</h1>
          <p>Session summaries and follow-up plans shared with you.</p>
        </div>
      </div>
      {error && <div className="mentor-error" role="alert"><span>{error}</span><button onClick={loadSessions} type="button">Retry</button></div>}
      <section className="management-panel mentor-panel">
        <div className="mentor-history-filters">
          <label>Status
            <select onChange={(event) => updateFilter("status", event.target.value)} value={filters.status}>
              <option value="">All statuses</option>
              <option>Scheduled</option>
              <option>Completed</option>
              <option>Cancelled</option>
            </select>
          </label>
          <label>Session type
            <select onChange={(event) => updateFilter("type", event.target.value)} value={filters.type}>
              <option value="">All types</option>
              {SESSION_TYPES.map((type) => <option key={type}>{type}</option>)}
            </select>
          </label>
          <label>From<input onChange={(event) => updateFilter("from", event.target.value)} type="date" value={filters.from} /></label>
          <label>To<input onChange={(event) => updateFilter("to", event.target.value)} type="date" value={filters.to} /></label>
          <button className="mentor-reset-button" onClick={() => setFilters({ status: "", type: "", from: "", to: "", page: 1 })} type="button">Reset filters</button>
        </div>
        {loading ? <div className="loading-panel" role="status">Loading mentoring history…</div>
          : sessions.length === 0
            ? <div className="empty-state"><CalendarCheck2 size={22} /><strong>No mentoring sessions found</strong><span>Student-visible sessions will appear when recorded by your mentor.</span></div>
            : <div className="table-scroll"><table className="management-table">
              <thead><tr><th>Date</th><th>Mentor</th><th>Session</th><th>Mode</th><th>Status</th><th>Summary</th><th>Action plan</th><th>Follow-up</th><th>Feedback</th></tr></thead>
              <tbody>{sessions.map((session) => (
                <tr key={session.id}>
                  <td>{sessionDate(session.sessionDate)}</td>
                  <td>{session.mentor?.name ?? "Not available"}</td>
                  <td>{session.type}</td>
                  <td>{session.sessionMode ?? "Not recorded"}</td>
                  <td>{session.status}</td>
                  <td>{session.studentVisibleSummary || "No summary shared yet"}</td>
                  <td>{session.actionPlan || "No action plan shared"}</td>
                  <td>{session.followUpDate ? sessionDate(session.followUpDate) : "Not recorded"}{session.followUpCompleted ? " · Complete" : ""}</td>
                  <td>{session.studentFeedback ? `Submitted · ${session.studentFeedback.rating}/5` : session.status === "Completed" ? "Feedback available on My Mentor" : "Not available"}</td>
                </tr>
              ))}</tbody>
            </table></div>}
        {!loading && pagination.pages > 1 && (
          <nav aria-label="Mentoring history pages" className="mentor-pagination">
            <span>Page {pagination.page} of {pagination.pages} · {pagination.total} sessions</span>
            <div>
              <button disabled={pagination.page <= 1} onClick={() => setFilters((current) => ({ ...current, page: current.page - 1 }))} type="button"><ArrowLeft size={14} />Previous</button>
              <button disabled={pagination.page >= pagination.pages} onClick={() => setFilters((current) => ({ ...current, page: current.page + 1 }))} type="button">Next<ArrowRight size={14} /></button>
            </div>
          </nav>
        )}
      </section>
    </div>
  );
}
