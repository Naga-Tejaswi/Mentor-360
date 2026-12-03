import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  LockKeyhole,
  MessageSquareText,
  ShieldCheck,
} from "lucide-react";
import { useAuth } from "../auth/AuthContext.jsx";
import { managementRequest } from "../api.js";

const feedbackCategories = [
  "Academic Support",
  "Communication",
  "Availability",
  "Serious Concern",
  "Other",
];
const ratingFields = [
  ["communication", "Communication"],
  ["mentorAvailability", "Mentor availability"],
  ["academicGuidance", "Academic guidance"],
  ["concernResolution", "Concern resolution"],
];
const reviewActions = ["In Review", "Resolved", "Dismissed"];
const emptyForm = {
  category: feedbackCategories[0],
  ratings: {
    communication: "5",
    mentorAvailability: "5",
    academicGuidance: "5",
    concernResolution: "5",
  },
  confidentialComment: "",
  academicYear: "",
  semester: "",
  confirmed: false,
};

function formatAverage(value) {
  return value == null ? "Insufficient responses" : `${Number(value).toFixed(2)} / 5`;
}

function displayDate(value, includeTime = false) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return includeTime ? date.toLocaleString() : date.toLocaleDateString();
}

function normalizeAnalytics(response) {
  return response?.data ?? response?.analytics ?? response ?? {};
}

export default function FeedbackPage({ embedded = false }) {
  const { user } = useAuth();
  const isStudent = user.role === "Student";
  const canViewIndividual = user.role === "HOD";
  const canReviewConcerns = ["Admin", "HOD"].includes(user.role);
  const [analytics, setAnalytics] = useState(null);
  const [policy, setPolicy] = useState(null);
  const [individualFeedback, setIndividualFeedback] = useState([]);
  const [ownFeedback, setOwnFeedback] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [reviewEdits, setReviewEdits] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingReview, setSavingReview] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadFeedback = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const tasks = [
        managementRequest("get", "/feedback/policy"),
        ...(isStudent ? [managementRequest("get", "/feedback/mine")] : []),
        ...(!isStudent ? [managementRequest("get", "/feedback/analytics")] : []),
      ];
      if (canViewIndividual) tasks.push(managementRequest("get", "/feedback/manage"));
      if (canReviewConcerns) tasks.push(managementRequest("get", "/feedback/reviews"));
      const responses = await Promise.all(tasks);
      setPolicy(responses[0]);
      setOwnFeedback(isStudent ? (responses[1]?.data ?? []) : []);
      setAnalytics(isStudent ? null : normalizeAnalytics(responses[1]));
      let nextIndex = 2;
      if (canViewIndividual) {
        const individualResponse = responses[nextIndex];
        setIndividualFeedback(individualResponse.feedback ?? individualResponse.data ?? []);
        nextIndex += 1;
      } else {
        setIndividualFeedback([]);
      }
      if (!isStudent) setOwnFeedback([]);
      if (canReviewConcerns) {
        const reviewResponse = responses[nextIndex];
        setReviews(reviewResponse.reviews ?? reviewResponse.data ?? []);
      } else {
        setReviews([]);
      }
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load feedback data.");
    } finally {
      setLoading(false);
    }
  }, [canReviewConcerns, canViewIndividual, isStudent]);

  useEffect(() => {
    loadFeedback();
  }, [loadFeedback]);

  const analyticsMetrics = useMemo(() => analytics?.overall ?? analytics?.summary ?? analytics ?? {}, [analytics]);

  async function submitFeedback(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (!form.confirmed) {
      setError("Confirm that you want to submit this feedback before continuing.");
      return;
    }
    setSaving(true);
    try {
      await managementRequest("post", "/feedback", {
        category: form.category,
        ratings: Object.fromEntries(
          ratingFields.map(([field]) => [field, Number(form.ratings[field])]),
        ),
        confidentialComment: form.confidentialComment.trim(),
        academicYear: form.academicYear.trim(),
        semester: form.semester.trim(),
        confirmed: true,
      });
      setForm(emptyForm);
      setMessage("Feedback submitted. Thank you for helping improve student support.");
      await loadFeedback();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not submit feedback.");
    } finally {
      setSaving(false);
    }
  }

  async function saveReview(item) {
    const id = item.id ?? item._id;
    const update = reviewEdits[id] ?? {};
    if (!update.action) return;
    setSavingReview(id);
    setError("");
    setMessage("");
    try {
      await managementRequest("patch", `/feedback/${id}/review`, {
        action: update.action,
      });
      setMessage("Concern review updated and logged.");
      await loadFeedback();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not update the concern review.");
    } finally {
      setSavingReview("");
    }
  }

  function setReviewField(id, field, value) {
    setReviewEdits((current) => ({
      ...current,
      [id]: { ...current[id], [field]: value },
    }));
  }

  if (loading && !analytics) {
    return <div className="loading-panel" role="status">Loading feedback data…</div>;
  }

  const departmentSummaries = analytics?.departmentSummary ?? [];
  const mentorTrends = analytics?.mentorTrends ?? [];
  const trends = analytics?.ratingTrends ?? [];
  const minResponses = analytics?.minimumResponses ?? policy?.minimumResponses ?? 5;
  const insufficient = analytics?.insufficient ?? {};

  return (
    <div className={embedded ? "feedback-page" : "admin-page feedback-page"}>
      {!embedded && <div className="admin-page-heading">
        <div>
          <div className="eyebrow eyebrow--muted">{isStudent ? "YOUR VOICE MATTERS" : "STUDENT SUPPORT QUALITY"}</div>
          <h1>{isStudent ? "Mentor feedback" : "Feedback analytics"}</h1>
          <p>Feedback helps improve support practices. Ratings are not definitive measures of staff performance.</p>
        </div>
        <span className="data-source-label"><ShieldCheck size={14} /> CONFIDENTIAL FEEDBACK</span>
      </div>
      }

      {error && <div className="form-message form-message--error" role="alert">{error}</div>}
      {message && <div className="form-message form-message--success" role="status">{message}</div>}

      {isStudent && (
        <>
        <form className="management-panel feedback-form" onSubmit={submitFeedback}>
          <div className="feedback-policy-note">
            <LockKeyhole aria-hidden="true" size={18} />
            <span>
              {policy == null
                ? "Privacy settings could not be confirmed. Reload before submitting feedback."
                : <>Feedback is treated as confidential. {policy.anonymousFeedbackEnabled
                ? "Anonymous submission is enabled: your identity is restricted to authorized serious-concern review and is not included in ordinary analytics."
                : "Anonymous submission is disabled: your identity is visible only to authorized reviewers in restricted workflows."}</>}
            </span>
          </div>
          <h2>Share your mentoring experience</h2>
          <div className="feedback-form-grid">
            <label>Feedback category
              <select required value={form.category} onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))}>
                {feedbackCategories.map((category) => <option key={category}>{category}</option>)}
              </select>
            </label>
            <label>Academic year<input required maxLength={9} pattern="\d{4}-\d{4}" placeholder="2026-2027" value={form.academicYear} onChange={(event) => setForm((current) => ({ ...current, academicYear: event.target.value }))} /></label>
            <label>Semester<input required maxLength={40} placeholder="Semester 1" value={form.semester} onChange={(event) => setForm((current) => ({ ...current, semester: event.target.value }))} /></label>
          </div>
          <div className="feedback-rating-grid">
            {ratingFields.map(([field, label]) => (
              <label key={field}>{label}
                <select required value={form.ratings[field]} onChange={(event) => setForm((current) => ({ ...current, ratings: { ...current.ratings, [field]: event.target.value } }))}>
                  <option value="1">1 · Needs improvement</option>
                  <option value="2">2 · Fair</option>
                  <option value="3">3 · Satisfactory</option>
                  <option value="4">4 · Good</option>
                  <option value="5">5 · Excellent</option>
                </select>
              </label>
            ))}
          </div>
          <label className="feedback-comments-label">Optional confidential comments
            <textarea maxLength={3000} rows={4} value={form.confidentialComment} onChange={(event) => setForm((current) => ({ ...current, confidentialComment: event.target.value }))} placeholder="Share constructive feedback. Avoid including unnecessary sensitive personal information." />
          </label>
          {form.category === "Serious Concern" && <div className="feedback-concern-toggle"><AlertTriangle aria-hidden="true" size={16} /><span><strong>This will enter the restricted serious-concern review workflow.</strong><small>Authorized reviewers can access submitted comments and identifying details only as permitted by the configured anonymity policy.</small></span></div>}
          <label className="feedback-confirmation">
            <input checked={form.confirmed} onChange={(event) => setForm((current) => ({ ...current, confirmed: event.target.checked }))} type="checkbox" />
            <span>I confirm that this feedback is accurate to my experience and I want to submit it for the selected academic period.</span>
          </label>
          <button className="button button--primary" disabled={saving || !form.confirmed || !policy} type="submit">{saving ? "Submitting…" : "Submit feedback"}</button>
        </form>
        <section aria-labelledby="student-feedback-history-heading" className="management-panel">
          <div className="panel-heading">
            <div><div className="eyebrow eyebrow--muted">YOUR SUBMISSIONS</div><h2 id="student-feedback-history-heading">Feedback history</h2></div>
          </div>
          {ownFeedback.length === 0
            ? <div className="empty-state"><MessageSquareText size={22} /><strong>No feedback submissions yet</strong><span>Your submitted feedback history will appear here. Confidential comments are not displayed.</span></div>
            : <div className="table-scroll"><table className="management-table"><thead><tr><th>Submitted</th><th>Academic term</th><th>Category</th><th>Status</th></tr></thead><tbody>{ownFeedback.map((item) => <tr key={item.id}><td>{displayDate(item.submittedAt)}</td><td>{item.academicYear} · {item.semester}</td><td>{item.category}</td><td>{item.status}</td></tr>)}</tbody></table></div>}
        </section>
        </>
      )}

      {!isStudent && (
        <>
          <section aria-label="Feedback summary" className="feedback-summary-grid">
            <article className="feedback-summary-card"><span>Overall average</span><strong>{formatAverage(analyticsMetrics.averageRating ?? analyticsMetrics.average ?? analyticsMetrics.overallAverage)}</strong><small>Ratings summarize reported experiences, not staff performance.</small></article>
            <article className="feedback-summary-card"><span>Responses</span><strong>{analyticsMetrics.responseCount ?? analyticsMetrics.count ?? "—"}</strong><small>{analyticsMetrics.insufficientResponses ? `Overall average withheld: fewer than ${minResponses} responses.` : "Groups below the minimum threshold are not identified."}</small></article>
            <article className="feedback-summary-card"><span>Minimum for trends</span><strong>{minResponses}</strong><small>Groups below this threshold are not identified.</small></article>
          </section>

          <section className="management-panel feedback-analytics-panel">
            <div className="panel-heading"><div><div className="eyebrow eyebrow--muted">AGGREGATED DATA</div><h2><BarChart3 size={17} /> Rating trends</h2></div></div>
            {trends.length === 0
              ? <div className="empty-state"><BarChart3 size={22} /><strong>Insufficient responses for trends</strong><span>No academic period currently meets the minimum of {minResponses} responses. {insufficient.periodCount ?? 0} period group(s) are withheld.</span></div>
              : <div className="table-scroll"><table className="management-table"><thead><tr><th>Academic term</th><th>Responses</th><th>Average rating</th></tr></thead><tbody>{trends.map((trend, index) => <tr key={`${trend.academicYear}-${trend.semester}-${index}`}><td>{trend.academicYear} · {trend.semester}</td><td>{trend.responseCount}</td><td>{formatAverage(trend.averageRating)}</td></tr>)}</tbody></table></div>}
          </section>

          <section className="management-panel feedback-analytics-panel">
            <div className="panel-heading"><div><div className="eyebrow eyebrow--muted">DEPARTMENT SUMMARIES</div><h2>Department-level results</h2></div></div>
            {departmentSummaries.length === 0
              ? <div className="empty-state"><ClipboardCheck size={22} /><strong>Insufficient department responses</strong><span>{insufficient.departmentCount ?? 0} department group(s) are withheld below the minimum of {minResponses} responses.</span></div>
              : <div className="table-scroll"><table className="management-table"><thead><tr><th>Department</th><th>Responses</th><th>Average rating</th></tr></thead><tbody>{departmentSummaries.map((item, index) => <tr key={`${item.departmentName}-${index}`}><td>{item.departmentName ?? "Department"}</td><td>{item.responseCount}</td><td>{formatAverage(item.averageRating)}</td></tr>)}</tbody></table></div>}
          </section>

          <section className="management-panel feedback-analytics-panel">
            <div className="panel-heading"><div><div className="eyebrow eyebrow--muted">MENTOR TRENDS</div><h2>Mentor-level results</h2></div></div>
            {mentorTrends.length === 0
              ? <div className="empty-state"><ShieldCheck size={22} /><strong>Insufficient mentor responses</strong><span>{insufficient.mentorCount ?? 0} mentor group(s) are withheld below the minimum of {minResponses} responses. Individual comments are not included.</span></div>
              : <div className="table-scroll"><table className="management-table"><thead><tr><th>Mentor summary</th><th>Responses</th><th>Average rating</th></tr></thead><tbody>{mentorTrends.map((item, index) => <tr key={`${item.mentorName}-${index}`}><td>{item.mentorName ?? "Mentor"}</td><td>{item.responseCount}</td><td>{formatAverage(item.averageRating)}</td></tr>)}</tbody></table></div>}
          </section>
        </>
      )}

      {canViewIndividual && (
        <section className="management-panel feedback-analytics-panel">
          <div className="panel-heading"><div><div className="eyebrow eyebrow--muted">RESTRICTED WORKFLOW</div><h2>Individual feedback</h2></div></div>
          {individualFeedback.length === 0
            ? <div className="empty-state"><MessageSquareText size={22} /><strong>No individual feedback available</strong><span>Individual feedback is limited to authorized administrative workflows.</span></div>
            : <div className="feedback-individual-list">{individualFeedback.map((item) => <article className="feedback-individual-card" key={item.id ?? item._id}><div className="feedback-item-heading"><div><strong>{item.category}</strong><span>{item.academicYear} · {item.semester} · {displayDate(item.submittedAt)}</span></div><span className="status-pill">{item.status}</span></div><div className="feedback-ratings-inline">{ratingFields.map(([field, label]) => <span key={field}>{label}: {item.ratings?.[field] ?? "—"}/5</span>)}</div></article>)}</div>}
        </section>
      )}

      {canReviewConcerns && (
        <section className="management-panel feedback-analytics-panel">
          <div className="panel-heading"><div><div className="eyebrow eyebrow--muted">RESTRICTED REVIEW</div><h2><AlertTriangle size={17} /> Serious concerns</h2></div></div>
          {reviews.length === 0
            ? <div className="empty-state"><CheckCircle2 size={22} /><strong>No concerns awaiting review</strong><span>Authorized reviewers will see assigned serious concerns here.</span></div>
            : <div className="feedback-individual-list">{reviews.map((item) => {
              const id = item.id ?? item._id;
              const edit = reviewEdits[id] ?? {};
              const nextActions = item.status === "Open"
                ? reviewActions
                : item.status === "In Review"
                  ? reviewActions.filter((action) => action !== "In Review")
                  : [];
              return <article className="feedback-individual-card" key={id}><div className="feedback-item-heading"><div><strong>{item.submitter?.name ?? "Restricted submission"}</strong><span>{item.category} · {item.academicYear} · {item.semester} · {item.status}</span></div></div>{item.confidentialComment && <p className="confidential-comment"><LockKeyhole size={13} /> {item.confidentialComment}</p>}{item.reviewHistory?.length > 0 && <details className="feedback-review-history"><summary>Review action history</summary>{item.reviewHistory.map((action, index) => <p key={`${action.action}-${action.at}-${index}`}>{action.action} · {displayDate(action.at, true)}</p>)}</details>}<div className="feedback-review-controls"><label>Review action<select value={edit.action ?? ""} onChange={(event) => setReviewField(id, "action", event.target.value)}><option value="">Select an action</option>{nextActions.map((action) => <option key={action}>{action}</option>)}</select></label><button className="button button--primary" disabled={savingReview === id || !edit.action} onClick={() => saveReview(item)} type="button">{savingReview === id ? "Saving…" : "Log review action"}</button></div></article>;
            })}</div>}
        </section>
      )}

      <p className="feedback-disclaimer">Feedback ratings are one source of student experience data. They should be interpreted with context and must not be used as a definitive staff-performance measurement.</p>
    </div>
  );
}
