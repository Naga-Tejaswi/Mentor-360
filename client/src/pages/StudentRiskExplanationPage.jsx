import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpenCheck,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  FileWarning,
  HeartPulse,
  Info,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { Link } from "react-router-dom";
import { managementRequest } from "../api.js";

const factorIcons = {
  attendance: CalendarDays,
  internalAssessment: BookOpenCheck,
  assignment: ClipboardList,
  backlog: FileWarning,
};

const factorLinks = {
  attendance: { label: "View attendance", path: "/student/attendance" },
  internalAssessment: { label: "View academic records", path: "/student/academic-records" },
  assignment: { label: "View academic records", path: "/student/academic-records" },
  backlog: { label: "View academic records", path: "/student/academic-records" },
};

const statusLabels = {
  available: "Available",
  missing: "Missing",
  incomplete: "Incomplete",
};

function formatDate(value) {
  if (!value) return "Not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Not recorded"
    : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}

function formatPercentage(value) {
  return typeof value === "number" && Number.isFinite(value)
    ? `${value.toFixed(2).replace(/\.?0+$/, "")}%`
    : "Not available";
}

function getFactorValue(factor) {
  if (factor.value == null) {
    return factor.dataStatus === "incomplete" ? "Incomplete source data" : "Not available";
  }
  if (factor.component === "backlog") return `${factor.value} recorded`;
  return formatPercentage(factor.value);
}

function AssessmentOverview({ assessment }) {
  const isAvailable = assessment.status === "available";
  const completeness = assessment.completeness;
  const calculatedAt = assessment.calculatedAt
    ? new Date(assessment.calculatedAt)
    : null;
  const isValidDate = calculatedAt && !Number.isNaN(calculatedAt.getTime());

  return (
    <section aria-label="Support assessment overview" className="risk-overview">
      <article className={`risk-overview-card${isAvailable ? " risk-overview-card--status" : " risk-overview-card--unavailable"}`}>
        <span className="risk-overview-icon"><HeartPulse aria-hidden="true" size={19} /></span>
        <span className="risk-overview-label">Assessment status</span>
        <strong>{isAvailable ? assessment.category : "Assessment unavailable"}</strong>
        <span className="risk-overview-caption">
          {isAvailable
            ? "An early-support indicator for a human conversation"
            : "Insufficient verified data for a final result"}
        </span>
      </article>
      <article className="risk-overview-card">
        <span className="risk-overview-icon"><ShieldCheck aria-hidden="true" size={19} /></span>
        <span className="risk-overview-label">Recorded score</span>
        <strong>{isAvailable && assessment.score != null && assessment.maximumScore != null
          ? `${assessment.score} / ${assessment.maximumScore}`
          : "Not available"}</strong>
        <span className="risk-overview-caption">
          {isAvailable ? `Rule set ${assessment.ruleVersion}` : "Missing data is not scored as zero"}
        </span>
      </article>
      <article className="risk-overview-card">
        <span className="risk-overview-icon"><CheckCircle2 aria-hidden="true" size={19} /></span>
        <span className="risk-overview-label">Data completeness</span>
        <strong>{completeness
          ? `${completeness.availableFactors} of ${completeness.totalFactors} factors`
          : "Not available"}</strong>
        <span className="risk-overview-caption">
          {completeness ? `${completeness.percentage}% of required factors verified` : "Completeness was not reported"}
        </span>
      </article>
      <article className="risk-overview-card">
        <span className="risk-overview-icon"><CalendarDays aria-hidden="true" size={19} /></span>
        <span className="risk-overview-label">Last calculated</span>
        <strong>{isValidDate ? formatDate(calculatedAt) : "Not available"}</strong>
        <span className="risk-overview-caption">
          {isValidDate ? calculatedAt.toLocaleTimeString() : "No calculation timestamp recorded"}
        </span>
      </article>
    </section>
  );
}

function DataQualitySummary({ assessment, factors }) {
  const needsReview = factors.filter((factor) => factor.dataStatus !== "available");
  if (needsReview.length === 0) return null;

  const noAcademicRecords = factors
    .filter((factor) => ["internalAssessment", "assignment"].includes(factor.component))
    .every((factor) => factor.details?.recordCount === 0) &&
    !factors.find((factor) => factor.component === "backlog")?.details?.source;

  return (
    <section aria-labelledby="risk-data-quality-title" className="management-panel risk-data-quality">
      <div className="panel-heading">
        <div>
          <div className="eyebrow eyebrow--muted">DATA QUALITY</div>
          <h2 id="risk-data-quality-title">Records to review</h2>
        </div>
        <span className="risk-review-count">{needsReview.length} factor{needsReview.length === 1 ? "" : "s"}</span>
      </div>
      <div className="risk-quality-list">
        {noAcademicRecords && (
          <div className="risk-quality-note">
            <Info aria-hidden="true" size={17} />
            <p>No subject academic records have been entered. Missing marks, assignments, and backlog data are not treated as zero.</p>
          </div>
        )}
        {needsReview.map((factor) => {
          const LinkIcon = factorLinks[factor.component];
          const incompleteItems = factor.details?.missingFields ?? [];
          const hasBacklogConflict = factor.component === "backlog" && factor.details?.conflict;
          return (
            <article className="risk-quality-item" key={factor.component}>
              <span className={`risk-status risk-status--${factor.dataStatus}`}>
                {statusLabels[factor.dataStatus] ?? "Unavailable"}
              </span>
              <div className="risk-quality-copy">
                <h3>{factor.label}</h3>
                <p>{hasBacklogConflict
                  ? `The summary count (${factor.details.summaryCount}) does not match the subject records (${factor.details.derivedCount}).`
                  : factor.missingReason}</p>
                {incompleteItems.length > 0 && (
                  <ul>
                    {incompleteItems.slice(0, 5).map((item, index) => (
                      <li key={`${factor.component}-${item.subject}-${item.semester}-${index}`}>
                        {item.subject}{item.semester ? `, semester ${item.semester}` : ""}: {item.fields.join(", ")}
                      </li>
                    ))}
                    {incompleteItems.length > 5 && <li>{incompleteItems.length - 5} additional record(s) need review.</li>}
                  </ul>
                )}
                <small>Institution-controlled records can be corrected by: {factor.correctionRoles}.</small>
              </div>
              <Link className="text-link risk-quality-link" to={LinkIcon.path}>
                {LinkIcon.label}<ArrowUpRight aria-hidden="true" size={14} />
              </Link>
            </article>
          );
        })}
        <div className="risk-quality-note">
          <Info aria-hidden="true" size={17} />
          <p>
            {assessment.status === "insufficient"
              ? "No final score or support priority is shown until every required factor has complete, verified data."
              : "No record-freshness policy is configured, so records are not labelled outdated."}
            {" "}If a record appears inaccurate or is missing, contact your mentor or request an institutional record review.
          </p>
        </div>
        <Link className="secondary-button risk-request-link" to="/student/requests">
          Request help or a record review<ArrowUpRight aria-hidden="true" size={15} />
        </Link>
      </div>
    </section>
  );
}

function RuleSummary({ factor }) {
  return (
    <div className="risk-rule-summary">
      <strong>Configured support rule</strong>
      <span>Maximum contribution: {factor.maximumPoints ?? "Not configured"} points</span>
      <ul>
        {factor.thresholds.map((rule, index) => (
          <li key={`${factor.component}-${rule.minimum}-${index}`}>
            {factor.component === "backlog"
              ? `${rule.minimum}+ backlog${rule.minimum === 1 ? "" : "s"}`
              : `${rule.minimum}% or above`}
            {" → "}{rule.points} point{rule.points === 1 ? "" : "s"}
          </li>
        ))}
      </ul>
    </div>
  );
}

function AttendanceDetails({ details, value }) {
  const threshold = details.minimumAttendancePercentage;
  const belowThreshold = typeof value === "number" &&
    typeof threshold === "number" && value < threshold;
  return (
    <div className="risk-detail-grid">
      <div><span>Attended sessions</span><strong>{details.attendedCount ?? "Not available"}</strong></div>
      <div><span>Absent sessions</span><strong>{details.absentCount ?? "Not available"}</strong></div>
      <div><span>Sessions recorded</span><strong>{details.recordCount ?? "Not available"}</strong></div>
      <div><span>Subjects represented</span><strong>{details.subjectCount ?? "Not available"}</strong></div>
      <div><span>Record period</span><strong>{details.periodStart
        ? `${formatDate(details.periodStart)} – ${formatDate(details.periodEnd)}`
        : "Not available"}</strong></div>
      <div>
        <span>Institution minimum attendance</span>
        <strong>{typeof threshold === "number" ? formatPercentage(threshold) : "Not configured"}</strong>
      </div>
      {belowThreshold && (
        <p className="risk-threshold-alert" role="status">
          Recorded attendance is below the institution's configured minimum. Review the attendance records and contact your mentor.
        </p>
      )}
      {!details.minimumAttendancePercentage && (
        <p className="risk-detail-note">The institution has not configured a minimum attendance percentage.</p>
      )}
      {details.unlinkedSubjectRecordCount > 0 && (
        <p className="risk-detail-note">
          {details.unlinkedSubjectRecordCount} valid attendance record(s) could not be linked to a subject.
        </p>
      )}
    </div>
  );
}

function AcademicDetails({ factor }) {
  const subjects = factor.details?.subjects ?? [];
  const semesterTrend = factor.details?.semesterTrend ?? [];
  const semesterResults = factor.details?.semesterResults ?? [];
  const semesterResultTrend = factor.details?.semesterResultTrend ?? [];
  const isAssignment = factor.component === "assignment";

  return (
    <>
      {isAssignment && (
        <div className="risk-detail-grid">
          <div><span>Assignments completed</span><strong>{factor.details.completed ?? "Not available"}</strong></div>
          <div><span>Total assignments</span><strong>{factor.details.total ?? "Not available"}</strong></div>
          <div><span>Pending assignments</span><strong>{factor.details.pending ?? "Not available"}</strong></div>
        </div>
      )}
      <div className="risk-source-records">
        <h4>{isAssignment ? "Assignment records by subject" : "Internal marks by subject"}</h4>
        {subjects.length === 0
          ? <p>No subject-level records are available.</p>
          : (
            <ul>
              {subjects.map((subject, index) => (
                <li key={`${subject.subjectLabel}-${subject.semester}-${index}`}>
                  <span>{subject.subjectLabel}{subject.semester ? ` · Semester ${subject.semester}` : ""}</span>
                  <strong>
                    {isAssignment
                      ? `${subject.assignmentsCompleted ?? "—"} / ${subject.assignmentsTotal ?? "—"} completed`
                      : `${subject.internalMarks ?? "—"} / ${subject.maximumMarks ?? "—"} marks${subject.percentage == null ? "" : ` (${formatPercentage(subject.percentage)})`}`}
                  </strong>
                </li>
              ))}
            </ul>
          )}
        {!isAssignment && (
          <>
            <div className="risk-semester-trend">
              <h4>Recorded internal assessment by semester</h4>
              {semesterTrend.length >= 2
                ? (
                  <ul>
                    {semesterTrend.map((item) => (
                      <li key={item.semester}>
                        <span>Semester {item.semester}</span>
                        <strong>{formatPercentage(item.percentage)}</strong>
                      </li>
                    ))}
                  </ul>
                )
                : <p>A trend is not shown until complete marks are recorded for at least two semesters.</p>}
            </div>
            <div className="risk-semester-trend">
              <h4>Official semester results</h4>
              {semesterResults.length > 0
                ? (
                  <ul>
                    {semesterResults.map((result, index) => (
                      <li key={`${result.academicYear}-${result.semester}-${index}`}>
                        <span>
                          {result.academicYear
                            ? `Year ${result.academicYear} · Semester ${result.semester ?? "—"}`
                            : `Semester ${result.semester ?? "not recorded"}`}
                          {result.result ? ` · ${result.result}` : ""}
                        </span>
                        <strong>{result.percentage == null
                          ? "Percentage not recorded"
                          : formatPercentage(result.percentage)}</strong>
                      </li>
                    ))}
                  </ul>
                )
                : <p>No official semester result records are available.</p>}
              {semesterResultTrend.length >= 2 && (
                <div className="risk-result-trend">
                  <strong>Recorded result trend</strong>
                  <ul>
                    {semesterResultTrend.map((result, index) => (
                      <li key={`${result.academicYear}-${result.semester}-${index}`}>
                        <span>Year {result.academicYear ?? "—"} · Semester {result.semester ?? "—"}</span>
                        <strong>{formatPercentage(result.percentage)}</strong>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {semesterResults.some((result) => result.updatedAt) && (
                <p className="risk-detail-note">
                  Result record updated {formatDate(semesterResults
                    .filter((result) => result.updatedAt)
                    .map((result) => result.updatedAt)
                    .sort((left, right) => new Date(right) - new Date(left))[0])}.
                </p>
              )}
            </div>
          </>
        )}
        {isAssignment && (
          <p className="risk-detail-note">Due dates are not stored in these records, so overdue counts cannot be calculated.</p>
        )}
      </div>
    </>
  );
}

function BacklogDetails({ details, value }) {
  const semesters = details.affectedBySemester ?? [];
  return (
    <div className="risk-source-records">
      <p>Source: {details.source === "studentAcademicSummary"
        ? "verified academic summary"
        : details.source === "academicRecords" ? "complete subject backlog flags" : "not available"}</p>
      {value === 0 && <p>No backlogs are recorded in the verified source data.</p>}
      {value > 0 && semesters.length === 0 && (
        <p>The count is recorded, but subject or semester details are not available.</p>
      )}
      {semesters.length > 0 && (
        <ul>
          {semesters.map((item, index) => (
            <li key={`${item.semester}-${index}`}>
              <span>{item.semester == null ? "Semester not recorded" : `Semester ${item.semester}`}</span>
              <strong>{item.subjects.join(", ")}</strong>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function FactorCard({ factor }) {
  const Icon = factorIcons[factor.component] ?? HeartPulse;
  const link = factorLinks[factor.component];
  const value = factor.value;
  const hasConcern = factor.points > 0 && factor.dataStatus === "available";

  return (
    <article className="management-panel risk-factor-card">
      <div className="risk-factor-heading">
        <span className="risk-factor-icon"><Icon aria-hidden="true" size={18} /></span>
        <div>
          <h3>{factor.label}</h3>
          <span className={`risk-status risk-status--${factor.dataStatus}`}>
            {statusLabels[factor.dataStatus] ?? "Unavailable"}
          </span>
        </div>
        <div className="risk-factor-value">
          <strong>{getFactorValue(factor)}</strong>
          <span>{factor.points == null
            ? "Not scored"
            : `${factor.points} / ${factor.maximumPoints} points`}</span>
        </div>
      </div>
      <div className="risk-factor-content">
        <p className="risk-factor-explanation">{factor.explanation}</p>
        <p className="risk-factor-why">{factor.whyItMatters}</p>
        {factor.component === "attendance" && (
          <AttendanceDetails details={factor.details ?? {}} value={value} />
        )}
        {["internalAssessment", "assignment"].includes(factor.component) && (
          <AcademicDetails factor={factor} />
        )}
        {factor.component === "backlog" && (
          <BacklogDetails details={factor.details ?? {}} value={value} />
        )}
        {hasConcern && (
          <div className="risk-recommendation">
            <AlertTriangle aria-hidden="true" size={16} />
            <div>
              <strong>Support check-in may be helpful</strong>
              <p>{factor.suggestions?.[0] ?? "Discuss this recorded factor with your mentor."}</p>
            </div>
            <Link className="text-link" to="/student/mentor">My Mentor<ArrowUpRight aria-hidden="true" size={14} /></Link>
          </div>
        )}
        <RuleSummary factor={factor} />
        <Link className="text-link risk-factor-link" to={link.path}>
          {link.label}<ArrowUpRight aria-hidden="true" size={14} />
        </Link>
      </div>
    </article>
  );
}

function AssessmentUnavailable() {
  return (
    <section className="management-panel empty-state risk-empty-state">
      <HeartPulse aria-hidden="true" size={24} />
      <strong>Assessment unavailable</strong>
      <span>No assessment response was returned. Try again, or contact your mentor if the issue continues.</span>
    </section>
  );
}

export default function StudentRiskExplanationPage() {
  const [assessment, setAssessment] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadAssessment = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await managementRequest("get", "/student/risk-explanation");
      setAssessment(result.assessment ?? null);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load your support assessment.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAssessment();
  }, [loadAssessment]);

  const factors = assessment?.contributingFactors ?? [];
  const hasAnyAcademicRecords = factors.some((factor) =>
    ["internalAssessment", "assignment"].includes(factor.component) &&
      factor.details?.recordCount > 0) ||
    Boolean(factors.find((factor) => factor.component === "backlog")?.details?.source);

  return (
    <div className="admin-page risk-explanation-page">
      <nav aria-label="Breadcrumb" className="risk-breadcrumb">
        <Link to="/student/dashboard">Workspace</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Risk explanation</span>
      </nav>
      <div className="admin-page-heading risk-page-heading">
        <div>
          <div className="eyebrow eyebrow--muted">ACADEMIC SUPPORT</div>
          <h1>Support assessment</h1>
          <p>A transparent summary of recorded information that may help you and your mentor plan support.</p>
        </div>
        <button className="secondary-button" disabled={loading} onClick={() => void loadAssessment()} type="button">
          <RefreshCw aria-hidden="true" size={15} />{loading ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      {error && (
        <div className="form-message form-message--error risk-load-error" role="alert">
          <span>{error}</span>
          <button className="text-link" onClick={() => void loadAssessment()} type="button">Retry</button>
        </div>
      )}

      {loading ? (
        <div aria-label="Loading assessment" className="risk-loading-grid" role="status">
          {Array.from({ length: 4 }, (_, index) => <div className="risk-skeleton" key={index} />)}
        </div>
      ) : assessment ? (
        <>
          {assessment.status === "insufficient" && (
            <div className="risk-insufficient-banner" role="status">
              <AlertTriangle aria-hidden="true" size={18} />
              <div>
                <strong>Assessment unavailable — insufficient data</strong>
                <p>{hasAnyAcademicRecords
                  ? "Some source data is missing or incomplete. No final score or priority is calculated."
                  : "No academic records are available yet. Missing records are not counted as poor performance."}</p>
              </div>
            </div>
          )}
          <AssessmentOverview assessment={assessment} />
          <div className="risk-disclaimer">
            <Info aria-hidden="true" size={16} />
            <p>This is a rule-based early-support indicator, not a prediction, diagnosis, disciplinary decision, or judgment about you. It should only support a conversation with authorized staff.</p>
          </div>
          <DataQualitySummary assessment={assessment} factors={factors} />
          <section aria-labelledby="risk-factors-title" className="risk-factor-section">
            <div className="risk-section-heading">
              <div>
                <div className="eyebrow eyebrow--muted">TRANSPARENT COMPONENTS</div>
                <h2 id="risk-factors-title">Recorded factors</h2>
                <p>Only complete, verified factors contribute points. Configured rules and source coverage are shown for each factor.</p>
              </div>
            </div>
            {factors.length > 0
              ? <div className="risk-factor-grid">{factors.map((factor) => <FactorCard factor={factor} key={factor.component} />)}</div>
              : <AssessmentUnavailable />}
          </section>
          <section aria-label="Student support actions" className="management-panel risk-actions-panel">
            <div className="panel-heading">
              <div><div className="eyebrow eyebrow--muted">NEXT STEPS</div><h2>Explore your records or ask for help</h2></div>
            </div>
            <div className="risk-action-links">
              <Link to="/student/attendance"><CalendarDays aria-hidden="true" size={16} />Attendance</Link>
              <Link to="/student/academic-records"><BookOpenCheck aria-hidden="true" size={16} />Academic records</Link>
              <Link to="/student/mentor"><HeartPulse aria-hidden="true" size={16} />My Mentor</Link>
              <Link to="/student/mentoring-history"><ClipboardList aria-hidden="true" size={16} />Mentoring history</Link>
              <Link to="/student/requests"><ArrowUpRight aria-hidden="true" size={16} />Request support or record review</Link>
            </div>
          </section>
        </>
      ) : (
        <AssessmentUnavailable />
      )}
    </div>
  );
}
