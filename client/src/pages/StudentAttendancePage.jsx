import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  GraduationCap,
  Percent,
  RotateCcw,
  UserRound,
  XCircle,
} from "lucide-react";
import { managementRequest } from "../api.js";

const AttendanceTrendChart = lazy(() => import("../components/AttendanceTrendChart.jsx"));

const pageSize = 20;
const blankFilters = { subjectId: "", sessionCode: "", from: "", to: "", status: "" };
const weekdayLabels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const monthFormatter = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });

function monthDate(monthKey) {
  const [year, month] = monthKey.split("-").map(Number);
  return new Date(year, month - 1, 1);
}

function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function dateLabel(value, options = { year: "numeric", month: "short", day: "numeric" }) {
  if (!value) return "Not available";
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return Number.isNaN(date.getTime()) ? "Not available" : date.toLocaleDateString(undefined, options);
}

function percentage(value) {
  return value == null ? "Not available" : `${Number(value).toFixed(1)}%`;
}

function eligibilityLabel(status) {
  return ({
    eligible: "Eligible",
    shortage: "Shortage",
    unconfigured: "Not configured",
    no_records: "No records",
  })[status] ?? "Not available";
}

function eligibilityClass(status) {
  return status === "eligible"
    ? "attendance-status attendance-status--eligible"
    : status === "shortage"
      ? "attendance-status attendance-status--shortage"
      : "attendance-status attendance-status--unconfigured";
}

function buildCalendarWeeks(month, records) {
  const firstDay = monthDate(month);
  const year = firstDay.getFullYear();
  const monthIndex = firstDay.getMonth();
  const dayCount = new Date(year, monthIndex + 1, 0).getDate();
  const mondayOffset = (firstDay.getDay() + 6) % 7;
  const byDate = new Map(records.map((record) => [record.date, record]));
  const cells = [
    ...Array(mondayOffset).fill(null),
    ...Array.from({ length: dayCount }, (_, index) => {
      const day = index + 1;
      const date = `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      return { day, date, record: byDate.get(date) ?? null };
    }),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, index) => cells.slice(index * 7, index * 7 + 7));
}

function SummaryCard({ icon: Icon, label, value, detail, tone = "blue" }) {
  return (
    <article className="attendance-summary-card">
      <span className={`attendance-summary-icon attendance-summary-icon--${tone}`}>
        <Icon aria-hidden="true" size={17} />
      </span>
      <span className="attendance-summary-label">{label}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
    </article>
  );
}

function ShortageDetail({ summary }) {
  if (summary.eligibilityStatus !== "shortage") return null;
  if (summary.additionalClassesRequired === null) {
    return <span>A 100% target cannot be reached through future attendance alone once absences are recorded.</span>;
  }
  return (
    <span>
      Based on recorded classes, attend the next {summary.additionalClassesRequired} classes to reach the target, if no further classes are missed. Future schedules are not known.
    </span>
  );
}

export default function StudentAttendancePage() {
  const [filters, setFilters] = useState(blankFilters);
  const [page, setPage] = useState(1);
  const [attendance, setAttendance] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [calendarMonth, setCalendarMonth] = useState(() => monthKey(new Date()));
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    managementRequest("get", "/student/attendance", {
      ...(filters.subjectId ? { subjectId: filters.subjectId } : {}),
      ...(filters.sessionCode ? { sessionCode: filters.sessionCode } : {}),
      ...(filters.from ? { from: filters.from } : {}),
      ...(filters.to ? { to: filters.to } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      page,
      pageSize,
    })
      .then((response) => {
        if (active) setAttendance(response);
      })
      .catch((requestError) => {
        if (active) {
          setError(requestError.response?.data?.message ?? "Could not load your attendance. Please try again.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filters, page, reloadKey]);

  const calendarWeeks = useMemo(
    () => buildCalendarWeeks(calendarMonth, attendance?.calendar ?? []),
    [attendance?.calendar, calendarMonth],
  );
  const monthlyTrend = useMemo(() => (attendance?.monthlyTrend ?? []).map((item) => ({
    date: dateLabel(`${item.month}-01`, { month: "short", year: "2-digit" }),
    attended: item.percentage,
  })), [attendance?.monthlyTrend]);
  const summary = attendance?.summary;
  const pagination = attendance?.pagination;
  const hasFilters = Object.values(filters).some(Boolean);

  function updateFilter(field, value) {
    setFilters((current) => ({ ...current, [field]: value }));
    setPage(1);
  }

  function resetFilters() {
    setFilters(blankFilters);
    setPage(1);
  }

  function moveCalendarMonth(amount) {
    setCalendarMonth((current) => {
      const next = monthDate(current);
      next.setMonth(next.getMonth() + amount);
      return monthKey(next);
    });
  }

  return (
    <div className="student-attendance-page">
      <header className="student-attendance-heading">
        <div>
          <span className="student-attendance-eyebrow">STUDENT PORTAL</span>
          <h1>My Attendance</h1>
          <p>Review your recorded classes, subject attendance, and current standing.</p>
        </div>
        <span aria-live="polite" className="student-attendance-live">
          {loading && attendance ? "Updating records…" : <><span aria-hidden="true" />Database records</>}
        </span>
      </header>

      {error && (
        <div className="form-message form-message--error attendance-error" role="alert">
          <span>{error}</span>
          <button className="button button--secondary" onClick={() => setReloadKey((current) => current + 1)} type="button">Retry</button>
        </div>
      )}

      <section aria-label="Attendance filters" className="attendance-filter-panel">
        <label>
          Subject
          <select aria-label="Filter by subject" disabled={loading && !attendance} onChange={(event) => updateFilter("subjectId", event.target.value)} value={filters.subjectId}>
            <option value="">All subjects</option>
            {(attendance?.subjects ?? []).map((subject) => (
              <option key={subject.id} value={subject.id}>{subject.code} · {subject.name}</option>
            ))}
          </select>
        </label>
        <label>
          Class session
          <input aria-label="Filter by class session" maxLength="40" onChange={(event) => updateFilter("sessionCode", event.target.value)} placeholder="e.g. Lecture 1" value={filters.sessionCode} />
        </label>
        <label>
          From date
          <input aria-label="Attendance from date" onChange={(event) => updateFilter("from", event.target.value)} type="date" value={filters.from} />
        </label>
        <label>
          To date
          <input aria-label="Attendance to date" onChange={(event) => updateFilter("to", event.target.value)} type="date" value={filters.to} />
        </label>
        <label>
          Status
          <select aria-label="Filter by attendance status" onChange={(event) => updateFilter("status", event.target.value)} value={filters.status}>
            <option value="">All statuses</option>
            <option value="present">Present</option>
            <option value="absent">Absent</option>
          </select>
        </label>
        <button className="button button--secondary attendance-reset-button" disabled={!hasFilters} onClick={resetFilters} type="button">
          <RotateCcw aria-hidden="true" size={14} /> Reset filters
        </button>
      </section>

      {loading && !attendance ? (
        <div aria-label="Loading attendance" className="attendance-loading-grid" role="status">
          {Array.from({ length: 5 }, (_, index) => <div className="attendance-skeleton" key={index} />)}
        </div>
      ) : attendance ? (
        <>
          {summary?.totalClasses === 0 && (
            <div className="attendance-alert attendance-alert--info" role="status">
              <CalendarDays aria-hidden="true" size={18} />
              <div><strong>{hasFilters ? "No attendance matches these filters" : "No attendance records available"}</strong><span>{hasFilters ? "Try a different subject, date range, or status, or reset the filters." : "Your attendance will appear here after classes are recorded."}</span></div>
            </div>
          )}
          {summary?.eligibilityStatus === "shortage" && (
            <div className="attendance-alert attendance-alert--warning" role="status">
              <AlertTriangle aria-hidden="true" size={18} />
              <div>
                <strong>
                  Attendance{hasFilters ? " in the selected records" : ""} is below the institution&apos;s {attendance.thresholdPercentage}% requirement.
                </strong>
                <ShortageDetail summary={summary} />
              </div>
            </div>
          )}
          {summary?.eligibilityStatus === "unconfigured" && summary.totalClasses > 0 && (
            <div className="attendance-alert attendance-alert--info" role="status">
              <ClipboardCheck aria-hidden="true" size={18} />
              <div><strong>Attendance requirement not configured</strong><span>Your institution has not set a minimum attendance percentage. Eligibility cannot be determined.</span></div>
            </div>
          )}

          <section aria-label="Attendance summary" className="attendance-summary-grid">
            <SummaryCard detail="Attended / conducted" icon={Percent} label="Overall attendance" tone={summary?.eligibilityStatus === "shortage" ? "amber" : "blue"} value={percentage(summary?.percentage)} />
            <SummaryCard detail="In the selected records" icon={CalendarDays} label="Classes conducted" value={summary?.totalClasses ?? 0} />
            <SummaryCard detail="Present records" icon={CheckCircle2} label="Classes attended" tone="green" value={summary?.attendedClasses ?? 0} />
            <SummaryCard detail="Absent records" icon={XCircle} label="Classes absent" tone={summary?.absentClasses ? "amber" : "green"} value={summary?.absentClasses ?? 0} />
            <SummaryCard
              detail={attendance.thresholdPercentage == null ? "Institution requirement unavailable" : `Minimum ${attendance.thresholdPercentage}% required`}
              icon={GraduationCap}
              label="Eligibility"
              tone={summary?.eligibilityStatus === "shortage" ? "amber" : summary?.eligibilityStatus === "eligible" ? "green" : "blue"}
              value={eligibilityLabel(summary?.eligibilityStatus)}
            />
          </section>

          <div className="attendance-analytics-grid">
            <section aria-labelledby="attendance-trend-heading" className="attendance-card attendance-trend-card">
              <div className="attendance-card-heading">
                <div><h2 id="attendance-trend-heading">Monthly attendance trend</h2><p>Calculated from recorded classes in the selected filters.</p></div>
              </div>
              {monthlyTrend.length < 2 ? (
                <div className="attendance-chart-empty">
                  <Clock3 aria-hidden="true" size={20} />
                  <span>{monthlyTrend.length === 0 ? "No attendance data for this trend." : "A trend will appear when records span at least two months."}</span>
                </div>
              ) : (
                <>
                  <div aria-label="Monthly attendance percentage chart" className="attendance-chart">
                    <Suspense fallback={<div className="attendance-chart-empty" role="status">Loading attendance trend…</div>}>
                      <AttendanceTrendChart data={monthlyTrend} />
                    </Suspense>
                  </div>
                  <p className="attendance-chart-footnote">Each point is attended classes divided by classes recorded in that month.</p>
                </>
              )}
            </section>

            <section aria-labelledby="attendance-calendar-heading" className="attendance-card attendance-calendar-card">
              <div className="attendance-card-heading attendance-calendar-heading">
                <div><h2 id="attendance-calendar-heading">Attendance calendar</h2><p>Recorded classes by date.</p></div>
                <div className="attendance-calendar-controls">
                  <button aria-label="Previous month" className="icon-button" onClick={() => moveCalendarMonth(-1)} type="button"><ArrowLeft aria-hidden="true" size={15} /></button>
                  <strong>{monthFormatter.format(monthDate(calendarMonth))}</strong>
                  <button aria-label="Next month" className="icon-button" onClick={() => moveCalendarMonth(1)} type="button"><ArrowRight aria-hidden="true" size={15} /></button>
                </div>
              </div>
              <div aria-label={monthFormatter.format(monthDate(calendarMonth))} className="attendance-calendar-grid" role="grid">
                {weekdayLabels.map((label) => <span aria-label={label} className="attendance-calendar-weekday" key={label} role="columnheader">{label}</span>)}
                {calendarWeeks.flat().map((cell, index) => cell ? (
                  <span
                    aria-label={`${dateLabel(cell.date)}${cell.record ? `, ${cell.record.attendedClasses} present of ${cell.record.totalClasses} recorded` : ", no classes recorded"}`}
                    className={`attendance-calendar-day${cell.record ? cell.record.absentClasses > 0 ? " attendance-calendar-day--absent" : " attendance-calendar-day--present" : ""}`}
                    key={cell.date}
                    role="gridcell"
                    title={cell.record ? `${cell.record.attendedClasses} present, ${cell.record.absentClasses} absent` : "No classes recorded"}
                  >
                    {cell.day}
                  </span>
                ) : <span aria-hidden="true" className="attendance-calendar-day attendance-calendar-day--blank" key={`blank-${calendarMonth}-${index}`} />)}
              </div>
              <div className="attendance-calendar-legend"><span><i className="attendance-calendar-dot attendance-calendar-dot--present" />Present only</span><span><i className="attendance-calendar-dot attendance-calendar-dot--absent" />Includes absence</span></div>
            </section>
          </div>

          <section aria-labelledby="subject-attendance-heading" className="attendance-card attendance-table-card">
            <div className="attendance-card-heading">
              <div><h2 id="subject-attendance-heading">Subject-wise attendance</h2><p>Percentages are attended classes divided by classes conducted.</p></div>
            </div>
            {attendance.subjectSummary.length === 0 ? (
              <div className="attendance-inline-empty">Subject attendance will appear when records are available.</div>
            ) : (
              <div className="attendance-table-scroll">
                <table className="attendance-table">
                  <thead><tr><th scope="col">Subject code</th><th scope="col">Subject</th><th scope="col">Conducted</th><th scope="col">Attended</th><th scope="col">Absent</th><th scope="col">Attendance</th><th scope="col">Status</th></tr></thead>
                  <tbody>
                    {attendance.subjectSummary.map((subject) => (
                      <tr key={subject.subjectId}>
                        <td data-label="Subject code">{subject.subjectCode ?? "Not available"}</td>
                        <td data-label="Subject">{subject.subjectName ?? "Not available"}</td>
                        <td data-label="Conducted">{subject.totalClasses}</td>
                        <td data-label="Attended">{subject.attendedClasses}</td>
                        <td data-label="Absent">{subject.absentClasses}</td>
                        <td data-label="Attendance">
                          <div className="attendance-progress-cell">
                            <span>{percentage(subject.percentage)}</span>
                            {subject.percentage == null ? <span className="attendance-progress-unavailable">Not available</span> : <div aria-label={`${subject.subjectName} attendance ${percentage(subject.percentage)}`} aria-valuemax="100" aria-valuemin="0" aria-valuenow={subject.percentage} className="attendance-progress-track" role="progressbar"><span style={{ width: `${Math.min(100, Math.max(0, subject.percentage))}%` }} /></div>}
                          </div>
                        </td>
                        <td data-label="Status"><span className={eligibilityClass(subject.eligibilityStatus)}>{eligibilityLabel(subject.eligibilityStatus)}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section aria-labelledby="attendance-records-heading" className="attendance-card attendance-table-card">
            <div className="attendance-card-heading">
              <div><h2 id="attendance-records-heading">Attendance records</h2><p>{pagination.totalRecords} recorded class{pagination.totalRecords === 1 ? "" : "es"} · Sorted newest first</p></div>
            </div>
            {attendance.records.length === 0 ? (
              <div className="attendance-inline-empty">{hasFilters ? "No records match the selected filters. Adjust or reset the filters to see more results." : "No attendance records are available yet."}</div>
            ) : (
              <div className="attendance-table-scroll">
                <table className="attendance-table attendance-history-table">
                  <thead><tr><th scope="col">Attendance date</th><th scope="col">Subject</th><th scope="col">Class period</th><th scope="col">Status</th><th scope="col">Remarks</th><th scope="col">Recorded by</th><th scope="col">Recorded at</th></tr></thead>
                  <tbody>
                    {attendance.records.map((record) => (
                      <tr key={record.id}>
                        <td data-label="Attendance date">{dateLabel(record.sessionDate)}</td>
                        <td data-label="Subject"><strong>{record.subject?.code ?? "—"}</strong>{record.subject?.name ? <span className="attendance-subject-name">{record.subject.name}</span> : null}</td>
                        <td data-label="Class period">{record.sessionCode ?? "Default session"}</td>
                        <td data-label="Status"><span className={`attendance-record-status attendance-record-status--${record.attended ? "present" : "absent"}`}>{record.status}</span></td>
                        <td data-label="Remarks">Not recorded</td>
                        <td data-label="Recorded by"><span className="attendance-recorder"><UserRound aria-hidden="true" size={14} />{record.recorder?.name ?? "Not available"}</span></td>
                        <td data-label="Recorded at">{record.recordedAt ? new Date(record.recordedAt).toLocaleString() : "Not available"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <nav aria-label="Attendance record pages" className="attendance-pagination">
              <span>Page {pagination.page} of {Math.max(1, pagination.totalPages)}</span>
              <div>
                <button className="button button--secondary" disabled={page <= 1 || loading} onClick={() => setPage((current) => current - 1)} type="button">Previous</button>
                <button className="button button--secondary" disabled={page >= pagination.totalPages || loading} onClick={() => setPage((current) => current + 1)} type="button">Next</button>
              </div>
            </nav>
          </section>
        </>
      ) : (
        <div className="attendance-card attendance-load-error">
          <CalendarDays aria-hidden="true" size={21} />
          <strong>Attendance could not be loaded</strong>
          <span>Your attendance request failed. Retry when your connection is available.</span>
          <button className="button button--secondary" onClick={() => setReloadKey((current) => current + 1)} type="button">Retry</button>
        </div>
      )}
    </div>
  );
}
