import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Award,
  BookOpenCheck,
  CalendarDays,
  ClipboardList,
  GraduationCap,
  RefreshCw,
  TrendingUp,
} from "lucide-react";
import { managementRequest } from "../api.js";

const EMPTY_RECORDS = [];
const EMPTY_SEMESTER_RESULTS = [];

function displayMark(value, maximum) {
  if (value == null || maximum == null) return "Not recorded";
  return `${value} / ${maximum}`;
}

function displayPercentage(value) {
  return value == null ? "Not recorded" : `${Number(value).toFixed(1)}%`;
}

function displayGpa(value) {
  return value == null ? "Not available" : Number(value).toFixed(2);
}

function EmptyState({ children }) {
  return <div className="academic-empty-state">{children}</div>;
}

export default function StudentAcademicRecordsPage() {
  const [academicData, setAcademicData] = useState(null);
  const [selectedSemester, setSelectedSemester] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadRecords = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await managementRequest("get", "/student/academic-records");
      setAcademicData(response.data);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load academic records.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRecords();
  }, [loadRecords]);

  const records = academicData?.records ?? EMPTY_RECORDS;
  const semesterResults = academicData?.semesterResults ?? EMPTY_SEMESTER_RESULTS;
  const semesters = useMemo(
    () => [...new Set([
      ...records.map((record) => record.semester),
      ...semesterResults.map((result) => result.semester),
    ])]
      .filter((semester) => Number.isInteger(semester))
      .sort((left, right) => right - left),
    [records, semesterResults],
  );
  const currentSemester = semesters.includes(Number(selectedSemester))
    ? Number(selectedSemester)
    : semesters[0] ?? null;
  const selectedRecords = records.filter((record) => record.semester === currentSemester);
  const selectedResults = semesterResults
    .filter((result) => result.semester === currentSemester)
    .sort((left, right) => right.academicYear - left.academicYear);
  const latestResult = [...semesterResults].sort(
    (left, right) => right.academicYear - left.academicYear || right.semester - left.semester,
  )[0];
  const latestCgpa = [...semesterResults]
    .sort((left, right) => right.academicYear - left.academicYear || right.semester - left.semester)
    .find((result) => result.cgpa != null)?.cgpa ?? null;
  const gpaResults = semesterResults.filter((result) => result.sgpa != null || result.cgpa != null);
  const subjectCount = new Set(selectedRecords.map(
    (record) => record.subject?.id ?? record.subject?.code ?? record.id,
  )).size;

  const summaryCards = [
    {
      label: "Latest semester SGPA",
      value: displayGpa(latestResult?.sgpa),
      detail: latestResult
        ? `Semester ${latestResult.semester} · academic year ${latestResult.academicYear}`
        : "Awaiting official semester results.",
      icon: GraduationCap,
    },
    {
      label: "Overall CGPA",
      value: displayGpa(latestCgpa),
      detail: latestCgpa == null
        ? "No institution-calculated CGPA is recorded."
        : "Latest official CGPA on record.",
      icon: Award,
    },
    {
      label: "Subjects recorded",
      value: String(subjectCount),
      detail: currentSemester == null
        ? "No academic period has been recorded."
        : `Semester ${currentSemester} subject records.`,
      icon: BookOpenCheck,
    },
    {
      label: "Backlog count",
      value: academicData?.backlogCount == null ? "Not available" : String(academicData.backlogCount),
      detail: academicData?.backlogCount == null
        ? "Backlog information has not been entered."
        : "Official student-level count.",
      icon: ClipboardList,
    },
  ];

  if (loading && !academicData) {
    return (
      <div className="admin-page academic-records-page" role="status">
        <div className="academic-page-heading">
          <div className="academic-skeleton academic-skeleton--title" />
          <div className="academic-skeleton academic-skeleton--description" />
        </div>
        <div className="academic-summary-grid" aria-hidden="true">
          {summaryCards.map((card) => <div className="academic-skeleton academic-skeleton--card" key={card.label} />)}
        </div>
        <span className="academic-loading-label">Loading official academic records…</span>
      </div>
    );
  }

  return (
    <div className="admin-page academic-records-page">
      <header className="academic-page-heading">
        <div>
          <div className="eyebrow eyebrow--muted">STUDENT PORTAL</div>
          <h1>Academic Performance</h1>
          <p>Review semester results and subject marks recorded by your institution.</p>
        </div>
        <button
          className="academic-refresh-button"
          disabled={loading}
          onClick={loadRecords}
          type="button"
        >
          <RefreshCw aria-hidden="true" size={16} />
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </header>

      {error && (
        <div className="academic-error" role="alert">
          <AlertCircle aria-hidden="true" size={18} />
          <span>{error}</span>
          <button disabled={loading} onClick={loadRecords} type="button">Retry</button>
        </div>
      )}

      <div className="academic-summary-grid">
        {summaryCards.map(({ label, value, detail, icon: Icon }) => (
          <article className="academic-summary-card" key={label}>
            <div className="academic-summary-card__label">
              <Icon aria-hidden="true" size={17} />
              <span>{label}</span>
            </div>
            <strong>{value}</strong>
            <small>{detail}</small>
          </article>
        ))}
      </div>

      <section aria-labelledby="academic-subject-heading" className="academic-panel">
        <div className="academic-panel-heading">
          <div>
            <h2 id="academic-subject-heading">Subject-wise marks</h2>
            <p>Official assessment data available for the selected semester.</p>
          </div>
          <label className="academic-semester-filter">
            <CalendarDays aria-hidden="true" size={16} />
            <span>Semester</span>
            <select
              aria-label="Select semester"
              disabled={semesters.length === 0}
              onChange={(event) => setSelectedSemester(event.target.value)}
              value={currentSemester ?? ""}
            >
              {semesters.length === 0 && <option value="">No semesters recorded</option>}
              {semesters.map((semester) => (
                <option key={semester} value={semester}>Semester {semester}</option>
              ))}
            </select>
          </label>
        </div>

        {error && !academicData ? (
          <EmptyState>Academic records are unavailable until the request succeeds.</EmptyState>
        ) : selectedRecords.length === 0 ? (
          <EmptyState>
            {currentSemester == null
              ? "No subject records have been entered yet."
              : `No subject marks are recorded for semester ${currentSemester}.`}
          </EmptyState>
        ) : (
          <div className="academic-table-scroll">
            <table className="academic-results-table">
              <thead>
                <tr>
                  <th scope="col">Subject</th>
                  <th scope="col">Credits</th>
                  <th scope="col">Internal assessment</th>
                  <th scope="col">Assignment marks / completion</th>
                  <th scope="col">Practical / lab</th>
                  <th scope="col">Grade / points</th>
                  <th scope="col">Official record</th>
                </tr>
              </thead>
              <tbody>
                {selectedRecords.map((record) => (
                  <tr key={record.id}>
                    <td>
                      <strong>{record.subject?.code ?? "Code not recorded"}</strong>
                      <span>{record.subject?.name ?? "Subject name not recorded"}</span>
                    </td>
                    <td>Not configured</td>
                    <td>{displayMark(record.internalMarks, record.maxMarks)}</td>
                    <td>
                      <strong>{displayMark(record.assignmentMarks, record.assignmentMaxMarks)}</strong>
                      <span>
                        {record.assignmentsCompleted == null || record.assignmentsTotal == null
                          ? "Completion not recorded"
                          : `${record.assignmentsCompleted} of ${record.assignmentsTotal} completed`}
                      </span>
                    </td>
                    <td>{displayMark(record.practicalMarks, record.practicalMaxMarks)}</td>
                    <td>Not configured</td>
                    <td>
                      {record.backlog == null
                        ? "Not recorded"
                        : record.backlog
                          ? "Backlog recorded"
                          : "No backlog recorded"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {selectedRecords.some((record) => record.academicRemarks || record.improvementRecommendations) && (
          <div aria-label="Academic guidance" className="academic-guidance-list">
            {selectedRecords.filter((record) => record.academicRemarks || record.improvementRecommendations).map((record) => (
              <article className="academic-guidance-item" key={`${record.id}-guidance`}>
                <h3>{record.subject?.code ?? record.subject?.name ?? "Subject"} · Semester {record.semester}</h3>
                {record.academicRemarks && <p><strong>Academic remarks:</strong> {record.academicRemarks}</p>}
                {record.improvementRecommendations && <p><strong>Improvement recommendations:</strong> {record.improvementRecommendations}</p>}
              </article>
            ))}
          </div>
        )}
      </section>

      <div className="academic-lower-grid">
        <section aria-labelledby="academic-history-heading" className="academic-panel">
          <div className="academic-panel-heading academic-panel-heading--compact">
            <div>
              <h2 id="academic-history-heading">Semester examination history</h2>
              <p>Available examination outcomes and publication details.</p>
            </div>
          </div>
          {selectedResults.length === 0 ? (
            <EmptyState>No examination results are recorded for this semester.</EmptyState>
          ) : (
            <div className="academic-table-scroll">
              <table className="academic-history-table">
                <thead>
                  <tr>
                    <th scope="col">Academic year</th>
                    <th scope="col">Examination</th>
                    <th scope="col">Outcome</th>
                    <th scope="col">Percentage</th>
                    <th scope="col">SGPA / CGPA</th>
                    <th scope="col">Academic remarks</th>
                    <th scope="col">Published</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedResults.map((result) => (
                    <tr key={result.id}>
                      <td>Academic year {result.academicYear}</td>
                      <td>Not recorded</td>
                      <td>{result.result ?? "Awaiting result"}</td>
                      <td>{displayPercentage(result.percentage)}</td>
                      <td>
                        {result.sgpa == null && result.cgpa == null
                          ? "Not recorded"
                          : `SGPA ${displayGpa(result.sgpa)} · CGPA ${displayGpa(result.cgpa)}`}
                      </td>
                      <td>{result.remarks || "No remarks recorded"}</td>
                      <td>Not recorded</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section aria-labelledby="academic-trends-heading" className="academic-panel academic-trend-panel">
          <div className="academic-panel-heading academic-panel-heading--compact">
            <div>
              <h2 id="academic-trends-heading">Academic performance trend</h2>
              <p>Semester GPA history is shown when verified GPA data is available.</p>
            </div>
            <TrendingUp aria-hidden="true" className="academic-trend-icon" size={19} />
          </div>
          {gpaResults.length === 0 ? (
            <EmptyState>
              <span>SGPA and CGPA trends are unavailable.</span>
              <span>Verified institution-calculated GPA values will appear here when recorded.</span>
            </EmptyState>
          ) : (
            <div className="academic-table-scroll">
              <table className="academic-history-table">
                <thead>
                  <tr>
                    <th scope="col">Academic period</th>
                    <th scope="col">SGPA</th>
                    <th scope="col">CGPA</th>
                  </tr>
                </thead>
                <tbody>
                  {gpaResults
                    .slice()
                    .sort((left, right) => left.academicYear - right.academicYear || left.semester - right.semester)
                    .map((result) => (
                      <tr key={result.id}>
                        <td>Year {result.academicYear} · Semester {result.semester}</td>
                        <td>{displayGpa(result.sgpa)}</td>
                        <td>{displayGpa(result.cgpa)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <p className="academic-data-note">
        Marks, percentages, and outcomes are displayed only when recorded by authorized institutional staff.
        This page does not calculate grades, GPA, or official result documents.
      </p>
    </div>
  );
}
