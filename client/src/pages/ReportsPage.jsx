import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, FileText, Search } from "lucide-react";
import { managementRequest } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";

const reportLabels = {
  students: "Student list",
  assignments: "Mentor assignments",
  attendance: "Attendance summaries",
  academics: "Academic records",
  backlogs: "Backlog records",
  sessions: "Mentoring sessions",
  requests: "Student requests",
  feedback: "Feedback analytics",
  "support-indicators": "Student-support indicators",
  departments: "Department summaries",
  "institution-students": "Institution-wide student strength",
  "institution-attendance": "Institution-wide attendance",
  "institution-academics": "Institution-wide academic performance",
  "mentor-activity": "Mentor activity",
  "hod-monitoring": "HOD monitoring",
};

function initialDateRange() {
  const to = new Date();
  const from = new Date(to);
  from.setDate(from.getDate() - 29);
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}

function displayValue(value) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function reportParams(filters, page, format) {
  return {
    ...(filters.from ? { from: filters.from } : {}),
    ...(filters.to ? { to: filters.to } : {}),
    ...(filters.departmentId ? { departmentId: filters.departmentId } : {}),
    ...(filters.academicYear ? { academicYear: filters.academicYear } : {}),
    ...(filters.semester ? { semester: filters.semester } : {}),
    ...(filters.section.trim() ? { section: filters.section.trim() } : {}),
    ...(filters.mentorId ? { mentorId: filters.mentorId } : {}),
    ...(filters.search.trim() ? { search: filters.search.trim() } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    page,
    limit: 100,
    format,
  };
}

export default function ReportsPage() {
  const { user } = useAuth();
  const [available, setAvailable] = useState([]);
  const [filterOptions, setFilterOptions] = useState({ departments: [], mentors: [] });
  const [reportType, setReportType] = useState("");
  const [filters, setFilters] = useState({
    ...initialDateRange(),
    departmentId: "",
    academicYear: "",
    semester: "",
    section: "",
    mentorId: "",
    search: "",
    status: "",
  });
  const [report, setReport] = useState(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  useEffect(() => {
    let active = true;
    Promise.all([
      managementRequest("get", "/reports/types"),
      managementRequest("get", "/reports/filter-options"),
    ])
      .then(([response, options]) => {
        if (!active) return;
        const types = response.available ?? [];
        setAvailable(types);
        setReportType(types[0] ?? "");
        setFilterOptions({
          departments: options.departments ?? [],
          mentors: options.mentors ?? [],
        });
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.message ?? "Could not load available reports.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const loadReport = useCallback(async (nextPage = 1) => {
    if (!reportType) return;
    setLoading(true);
    setError("");
    try {
      const response = await managementRequest("get", `/reports/${reportType}`, {
        ...reportParams(filtersRef.current, nextPage, "json"),
      });
      setReport(response);
      setPage(nextPage);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load this report.");
    } finally {
      setLoading(false);
    }
  }, [reportType]);

  useEffect(() => {
    if (reportType) loadReport(1);
  }, [reportType, loadReport]);

  async function exportCsv() {
    setExporting(true);
    setError("");
    try {
      const filtersForExport = filters;
      const pageInfo = await managementRequest("get", `/reports/${reportType}`, reportParams(filtersForExport, 1, "json"));
      const pages = Math.max(1, pageInfo.pagination?.pages ?? 1);
      const csvPages = await Promise.all(Array.from({ length: pages }, (_, index) =>
        managementRequest("get", `/reports/${reportType}`, reportParams(filtersForExport, index + 1, "csv"))));
      const firstHeaderEnd = csvPages[0].indexOf("\r\n");
      const csv = firstHeaderEnd < 0
        ? csvPages[0]
        : [
            csvPages[0].slice(0, firstHeaderEnd),
            ...csvPages.map((pageCsv) => {
              const headerEnd = pageCsv.indexOf("\r\n");
              return headerEnd < 0 ? "" : pageCsv.slice(headerEnd + 2);
            }).filter(Boolean),
          ].join("\r\n");
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${reportType}-report-${new Date().toISOString().slice(0, 10)}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not export this report.");
    } finally {
      setExporting(false);
    }
  }

  const columns = useMemo(() => report?.columns ?? [], [report]);
  const items = report?.items ?? [];
  const pagination = report?.pagination;

  return (
    <div className="admin-page phase10-reports">
      <div className="admin-page-heading">
        <div><div className="eyebrow eyebrow--muted">AUTHORIZED DATA</div><h1>Reports</h1><p>Live records are filtered by your role and department permissions.</p></div>
        <span className="data-source-label"><FileText size={14} /> DATABASE REPORTS</span>
      </div>
      {error && <div className="form-message form-message--error" role="alert">{error}</div>}
      <form className="management-panel phase10-report-filters" onSubmit={(event) => {
        event.preventDefault();
        loadReport(1);
      }}>
        <label>Report
          <select aria-label="Report type" value={reportType} onChange={(event) => setReportType(event.target.value)}>
            {available.map((type) => <option key={type} value={type}>{reportLabels[type] ?? type}</option>)}
          </select>
        </label>
        <label>From<input aria-label="From date" name="from" type="date" value={filters.from} onChange={(event) => setFilters({ ...filters, from: event.target.value })} /></label>
        <label>To<input aria-label="To date" name="to" type="date" value={filters.to} onChange={(event) => setFilters({ ...filters, to: event.target.value })} /></label>
        {["Admin", "Principal"].includes(user.role) && (
          <label>Department
            <select aria-label="Department filter" value={filters.departmentId} onChange={(event) => setFilters({ ...filters, departmentId: event.target.value })}>
              <option value="">All departments</option>
              {filterOptions.departments.map((department) => <option key={department.id} value={department.id}>{department.name} ({department.code})</option>)}
            </select>
          </label>
        )}
        {["students", "institution-students", "attendance", "institution-attendance", "academics", "backlogs", "institution-academics", "support-indicators"].includes(reportType) && (
          <label>Year of study
            <select aria-label="Academic year filter" value={filters.academicYear} onChange={(event) => setFilters({ ...filters, academicYear: event.target.value })}>
              <option value="">All years</option>
              {Array.from({ length: 10 }, (_, index) => index + 1).map((year) => <option key={year} value={year}>{year}</option>)}
            </select>
          </label>
        )}
        {["students", "institution-students", "attendance", "institution-attendance", "academics", "backlogs", "institution-academics"].includes(reportType) && (
          <>
            <label>Semester
              <select aria-label="Semester filter" value={filters.semester} onChange={(event) => setFilters({ ...filters, semester: event.target.value })}>
                <option value="">All semesters</option>
                {Array.from({ length: 20 }, (_, index) => index + 1).map((semester) => <option key={semester} value={semester}>{semester}</option>)}
              </select>
            </label>
            {["students", "institution-students", "attendance", "institution-attendance", "backlogs"].includes(reportType) && (
              <label>Section<input aria-label="Section filter" maxLength={40} value={filters.section} onChange={(event) => setFilters({ ...filters, section: event.target.value })} /></label>
            )}
          </>
        )}
        {["assignments", "mentor-activity", "sessions", "requests", "attendance", "academics", "backlogs"].includes(reportType) && (
          <label>Mentor
            <select aria-label="Mentor filter" value={filters.mentorId} onChange={(event) => setFilters({ ...filters, mentorId: event.target.value })}>
              <option value="">All mentors</option>
              {filterOptions.mentors.map((mentor) => <option key={mentor.id} value={mentor.id}>{mentor.name}</option>)}
            </select>
          </label>
        )}
        {reportType === "requests" && user.role !== "Principal" && (
          <label>Status
            <select aria-label="Request status" value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value })}>
              <option value="">All statuses</option>
              <option value="Open">Open</option>
              <option value="In Progress">In Progress</option>
              <option value="Resolved">Resolved</option>
              <option value="Closed">Closed</option>
            </select>
          </label>
        )}
        <label className="phase10-search">Search
          <span><Search size={16} /><input aria-label="Report search" value={filters.search} maxLength={100} onChange={(event) => setFilters({ ...filters, search: event.target.value })} /></span>
        </label>
        <button className="button button--primary" disabled={loading || !reportType} type="submit">{loading ? "Loading…" : "Apply filters"}</button>
        <button className="button" disabled={exporting || !reportType} onClick={exportCsv} type="button"><Download size={16} />{exporting ? "Exporting…" : "Export CSV"}</button>
      </form>

      {report?.analytics && (
        <section className="management-panel phase10-report-summary" aria-label="Feedback analytics summary">
          <strong>Feedback average:</strong> {displayValue(report.analytics.summary.averageRating)} / 5
          <span>{report.analytics.summary.responseCount} responses · Minimum group threshold {report.analytics.minimumResponses}</span>
          <p>Confidential comments and feedback identities are excluded. Ratings are not definitive staff-performance measures.</p>
        </section>
      )}

      <section className="management-panel phase10-report-table">
        <div className="panel-heading"><div><div className="eyebrow eyebrow--muted">RESULTS</div><h2>{reportLabels[reportType] ?? "Report results"}</h2></div><span>{pagination?.total ?? 0} rows</span></div>
        {loading && !report
          ? <div className="loading-panel" role="status">Loading report…</div>
          : items.length === 0
            ? <div className="empty-state"><FileText size={22} /><strong>No report records</strong><span>Try adjusting the date range or search filters.</span></div>
            : <div className="table-scroll"><table className="management-table"><thead><tr>{columns.map((column) => <th key={column.key}>{column.label}</th>)}</tr></thead><tbody>{items.map((item, index) => <tr key={item.id ?? item.requestId ?? `${page}-${index}`}>{columns.map((column) => <td key={column.key}>{displayValue(item[column.key])}</td>)}</tr>)}</tbody></table></div>}
        {pagination?.pages > 1 && <div className="pagination-row"><span>Page {pagination.page} of {pagination.pages}</span><button className="button" disabled={page <= 1 || loading} onClick={() => loadReport(page - 1)} type="button">Previous</button><button className="button" disabled={page >= pagination.pages || loading} onClick={() => loadReport(page + 1)} type="button">Next</button></div>}
        {report?.aggregateOnly && <p className="leadership-privacy-note">This report contains aggregates only; individual records and confidential content are not available to your role.</p>}
      </section>
    </div>
  );
}
