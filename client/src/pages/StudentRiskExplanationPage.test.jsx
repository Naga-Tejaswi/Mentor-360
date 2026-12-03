import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import StudentRiskExplanationPage from "./StudentRiskExplanationPage.jsx";

const api = vi.hoisted(() => ({ managementRequest: vi.fn() }));

vi.mock("../api.js", () => api);

function factor(overrides = {}) {
  return {
    component: "attendance",
    label: "Attendance",
    value: 72,
    unit: "%",
    points: 10,
    maximumPoints: 40,
    thresholds: [
      { minimum: 85, points: 0 },
      { minimum: 75, points: 10 },
      { minimum: 60, points: 25 },
      { minimum: 0, points: 40 },
    ],
    dataStatus: "available",
    details: {
      recordCount: 25,
      validRecordCount: 25,
      incompleteRecordCount: 0,
      attendedCount: 18,
      absentCount: 7,
      subjectCount: 2,
      periodStart: "2026-08-01T00:00:00.000Z",
      periodEnd: "2026-10-01T00:00:00.000Z",
      minimumAttendancePercentage: 75,
      subjects: [],
    },
    whyItMatters: "Attendance supports a mentor check-in.",
    missingReason: "No attendance sessions are recorded.",
    correctionRoles: "Admin or the assigned mentor",
    explanation: "Attendance: 72% contributes 10 support-risk points.",
    suggestions: ["Review attendance records."],
    ...overrides,
  };
}

function assessment(overrides = {}) {
  return {
    score: 20,
    maximumScore: 95,
    category: "Low Support Need",
    status: "available",
    completeness: { availableFactors: 4, totalFactors: 4, percentage: 100 },
    contributingFactors: [factor()],
    missingComponents: [],
    incompleteComponents: [],
    calculatedAt: "2026-10-01T10:00:00.000Z",
    ruleVersion: "phase8-v1",
    ...overrides,
  };
}

function renderPage() {
  return render(
    <MemoryRouter>
      <StudentRiskExplanationPage />
    </MemoryRouter>,
  );
}

describe("student risk explanation", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("shows the configured score maximum, actual attendance, institutional threshold, and navigation", async () => {
    api.managementRequest.mockResolvedValue({
      assessment: assessment({
        contributingFactors: [
          factor(),
          factor({
            component: "internalAssessment",
            label: "Internal assessment",
            value: 69.5,
            unit: "%",
            points: 10,
            explanation: "Internal assessment: 69.5% contributes 10 support-risk points.",
            whyItMatters: "Recorded marks are compared with maximum marks.",
            details: {
              recordCount: 1,
              completeRecordCount: 1,
              incompleteRecordCount: 0,
              subjects: [],
              semesterTrend: [],
              semesterResults: [{
                academicYear: 2026,
                semester: 1,
                percentage: 69.5,
                result: "Pass",
                updatedAt: "2026-10-01T00:00:00.000Z",
              }],
              semesterResultTrend: [],
            },
          }),
        ],
      }),
    });
    renderPage();

    expect(await screen.findByText("20 / 95")).toBeInTheDocument();
    expect(screen.getByText("Attendance: 72% contributes 10 support-risk points.")).toBeInTheDocument();
    expect(screen.getByText("18")).toBeInTheDocument();
    expect(screen.getByText("7")).toBeInTheDocument();
    expect(screen.getByText("75%")).toBeInTheDocument();
    expect(screen.getByText("Official semester results")).toBeInTheDocument();
    expect(screen.getAllByText("69.5%").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: /view attendance/i })).toHaveAttribute(
      "href",
      "/student/attendance",
    );
    expect(screen.getByRole("link", { name: /request support or record review/i })).toHaveAttribute(
      "href",
      "/student/requests",
    );
    expect(screen.getByText(/below the institution's configured minimum/i)).toBeInTheDocument();
  });

  it("does not invent an attendance eligibility threshold when none is configured", async () => {
    api.managementRequest.mockResolvedValue({
      assessment: assessment({
        contributingFactors: [
          factor({ details: { ...factor().details, minimumAttendancePercentage: null } }),
        ],
      }),
    });
    renderPage();

    expect(await screen.findByText("Not configured")).toBeInTheDocument();
    expect(screen.getByText(/has not configured a minimum attendance percentage/i)).toBeInTheDocument();
    expect(screen.queryByText(/below the institution's configured minimum/i)).not.toBeInTheDocument();
  });

  it("withholds the final score for incomplete source records and explains the correction path", async () => {
    api.managementRequest.mockResolvedValue({
      assessment: assessment({
        score: null,
        category: "Insufficient Data",
        status: "insufficient",
        completeness: { availableFactors: 2, totalFactors: 4, percentage: 50 },
        missingComponents: ["internalAssessment", "assignment"],
        incompleteComponents: ["internalAssessment"],
        contributingFactors: [
          factor(),
          factor({
            component: "internalAssessment",
            label: "Internal assessment",
            value: null,
            points: null,
            dataStatus: "incomplete",
            missingReason: "Internal marks or their maximum marks are missing.",
            correctionRoles: "Admin, Principal, or the department HOD",
            details: {
              recordCount: 1,
              completeRecordCount: 0,
              incompleteRecordCount: 1,
              missingFields: [{
                subject: "CS101 · Programming",
                semester: 2,
                fields: ["internalMarks"],
              }],
              subjects: [{
                subjectLabel: "CS101 · Programming",
                semester: 2,
                internalMarks: null,
                maximumMarks: 50,
                percentage: null,
              }],
            },
            thresholds: [],
          }),
          factor({
            component: "assignment",
            label: "Assignment completion",
            value: null,
            points: null,
            dataStatus: "missing",
            missingReason: "No assignment totals have been entered.",
            details: { recordCount: 0, subjects: [], missingFields: [] },
            thresholds: [],
          }),
          factor({
            component: "backlog",
            label: "Backlogs",
            value: 0,
            unit: "",
            points: 0,
            dataStatus: "available",
            details: { source: "studentAcademicSummary", affectedBySemester: [] },
            thresholds: [{ minimum: 0, points: 0 }],
          }),
        ],
      }),
    });
    renderPage();

    expect(await screen.findByText("Assessment unavailable — insufficient data")).toBeInTheDocument();
    expect(screen.getAllByText("Not available").length).toBeGreaterThan(0);
    expect(screen.getByText(/Internal marks or their maximum marks are missing/i)).toBeInTheDocument();
    expect(screen.getByText(/CS101 · Programming, semester 2: internalMarks/i)).toBeInTheDocument();
    expect(screen.getByText(/Admin, Principal, or the department HOD/i)).toBeInTheDocument();
    expect(screen.getByText(/No final score or support priority is shown/i)).toBeInTheDocument();
    expect(screen.queryByText(/20 \/ 95/)).not.toBeInTheDocument();
  });

  it("offers a working retry after an API error", async () => {
    api.managementRequest
      .mockRejectedValueOnce({ response: { data: { message: "Assessment service unavailable." } } })
      .mockResolvedValueOnce({ assessment: assessment() });
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByRole("alert")).toHaveTextContent("Assessment service unavailable.");
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("20 / 95")).toBeInTheDocument();
    expect(api.managementRequest).toHaveBeenCalledTimes(2);
  });
});
