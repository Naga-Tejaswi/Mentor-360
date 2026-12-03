import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { managementRequest } from "../api.js";
import StudentAcademicRecordsPage from "./StudentAcademicRecordsPage.jsx";

vi.mock("../api.js", () => ({ managementRequest: vi.fn() }));

describe("student academic records", () => {
  afterEach(cleanup);

  beforeEach(() => {
    vi.clearAllMocks();
    managementRequest.mockResolvedValue({
      data: {
        records: [{
          id: "record-1",
          semester: 3,
          subject: { id: "subject-1", code: "CS301", name: "Networks" },
          internalMarks: 34,
          maxMarks: 40,
          assignmentMarks: 18,
          assignmentMaxMarks: 20,
          assignmentsCompleted: 4,
          assignmentsTotal: 5,
          practicalMarks: 27,
          practicalMaxMarks: 30,
          backlog: false,
          academicRemarks: "Good progress",
          improvementRecommendations: "Continue lab practice",
        }],
        semesterResults: [{
          id: "result-1",
          academicYear: 2,
          semester: 3,
          result: "Pass",
          percentage: 82,
          sgpa: 8.2,
          cgpa: 8.0,
          remarks: "Verified result",
        }],
        backlogCount: 0,
      },
    });
  });

  it("shows stored assignment, practical, remark, and recommendation data", async () => {
    render(<StudentAcademicRecordsPage />);

    expect(await screen.findByText("18 / 20")).toBeInTheDocument();
    expect(screen.getByText("4 of 5 completed")).toBeInTheDocument();
    expect(screen.getByText("27 / 30")).toBeInTheDocument();
    expect(screen.getByText("Good progress")).toBeInTheDocument();
    expect(screen.getByText("Continue lab practice")).toBeInTheDocument();
    expect(screen.getByText("Verified result")).toBeInTheDocument();
    expect(managementRequest).toHaveBeenCalledWith("get", "/student/academic-records");
  });
});
