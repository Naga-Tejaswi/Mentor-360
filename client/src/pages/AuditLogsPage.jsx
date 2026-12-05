import { useCallback, useEffect, useRef, useState } from "react";
import { ClipboardCheck } from "lucide-react";
import { managementRequest } from "../api.js";

function auditRange() {
  const to = new Date();
  const from = new Date(to);
  from.setDate(from.getDate() - 29);
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}

export default function AuditLogsPage() {
  const [filters, setFilters] = useState({ ...auditRange(), search: "" });
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  const load = useCallback(async (nextPage = 1) => {
    setLoading(true);
    setError("");
    try {
      const data = await managementRequest("get", "/admin/audit-logs", {
        ...filtersRef.current,
        page: nextPage,
        limit: 25,
      });
      setResult(data);
      setPage(nextPage);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load audit events.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(1);
  }, [load]);

  const items = result?.items ?? [];
  const pagination = result?.pagination;

  return (
    <div className="admin-page">
      <div className="admin-page-heading"><div><div className="eyebrow eyebrow--muted">ADMINISTRATOR ONLY</div><h1>Audit logs</h1><p>Review administrative and sensitive data-access events. Secrets and confidential notes are not recorded here.</p></div><span className="data-source-label"><ClipboardCheck size={14} /> AUDIT TRAIL</span></div>
      {error && <div className="form-message form-message--error" role="alert">{error}</div>}
      <form className="management-panel phase10-report-filters" onSubmit={(event) => {
        event.preventDefault();
        load(1);
      }}>
        <label>From<input aria-label="From date" type="date" value={filters.from} onChange={(event) => setFilters({ ...filters, from: event.target.value })} /></label>
        <label>To<input aria-label="To date" type="date" value={filters.to} onChange={(event) => setFilters({ ...filters, to: event.target.value })} /></label>
        <label className="phase10-search">Search
          <input aria-label="Audit search" maxLength={100} value={filters.search} onChange={(event) => setFilters({ ...filters, search: event.target.value })} />
        </label>
        <button className="button button--primary" disabled={loading} type="submit">{loading ? "Loading…" : "Apply filters"}</button>
      </form>
      <section className="management-panel phase10-report-table">
        <div className="panel-heading"><div><div className="eyebrow eyebrow--muted">EVENT HISTORY</div><h2>Recent administrative actions</h2></div><span>{pagination?.total ?? 0} events</span></div>
        {loading && !result
          ? <div className="loading-panel" role="status">Loading audit logs…</div>
          : items.length === 0
            ? <div className="empty-state"><ClipboardCheck size={22} /><strong>No audit events found</strong><span>Events will appear here as authorized actions occur.</span></div>
            : <div className="table-scroll"><table className="management-table"><thead><tr><th>Timestamp</th><th>Actor</th><th>Action</th><th>Entity</th><th>Summary</th></tr></thead><tbody>{items.map((item) => <tr key={item.id}><td>{new Date(item.timestamp).toLocaleString()}</td><td>{item.actor ? `${item.actor.name} · ${item.actorRole ?? item.actor.role}` : `Unknown user · ${item.actorRole ?? "Unknown"}`}</td><td>{item.action}</td><td>{item.entityType} · {item.entityId}</td><td>{item.summary}</td></tr>)}</tbody></table></div>}
        {pagination?.pages > 1 && <div className="pagination-row"><span>Page {pagination.page} of {pagination.pages}</span><button className="button" disabled={page <= 1 || loading} onClick={() => load(page - 1)} type="button">Previous</button><button className="button" disabled={page >= pagination.pages || loading} onClick={() => load(page + 1)} type="button">Next</button></div>}
      </section>
    </div>
  );
}
