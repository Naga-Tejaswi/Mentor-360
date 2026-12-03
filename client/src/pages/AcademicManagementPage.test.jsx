import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { managementRequest } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";
import AcademicManagementPage from "./AcademicManagementPage.jsx";

vi.mock("../api.js", () => ({ managementRequest: vi.fn() }));
vi.mock("../auth/AuthContext.jsx", () => ({ useAuth: vi.fn() }));

const departmentId = "department-1";
const studentId = "student-profile-1";

describe("mentor attendance and academic management", () => {
  afterEach(cleanup);

  beforeEach(() => {
    vi.clearAllMocks();
    useAuth.mockReturnValue({
      user: {
        id: "mentor-1",
        role: "Faculty/Mentor",
        department: departmentId,
      },
    });
    managementRequest.mockImplementation((method, path) => {
      if (method !== "get") return Promise.resolve({});
      if (path === `/departments/${departmentId}`) {
        return Promise.resolve({ department: { id: departmentId, code: "CS", name: "Computing" } });
      }
      if (path === "/subjects") {
        return Promise.resolve({ data: [{ id: "subject-1", code: "CS301", name: "Networks" }] });
      }
      if (path === "/attendance/management/students") {
        return Promise.resolve({
          data: [{
            id: studentId,
            studentId: "S-101",
            name: "Sam Student",
            academicYear: 2,
            semester: 3,
            section: "A",
          }],
          options: { academicYears: [2], sections: ["A"] },
          pagination: { page: 1, totalPages: 1, total: 1 },
        });
      }
      if (path === "/attendance/management") {
        return Promise.resolve({
          data: [],
          summary: { totalClasses: 0, attendedClasses: 0, absentClasses: 0, percentage: null },
          subjectSummary: [],
          pagination: { page: 1, totalPages: 0, total: 0 },
        });
      }
      if (path === `/students/${studentId}/academics`) {
        return Promise.resolve({
          data: { records: [], semesterResults: [], backlogCount: null },
        });
      }
      return Promise.resolve({});
    });
  });

  it("allows mentors to manage academic records from their assigned-student workspace", async () => {
    const user = userEvent.setup();
    render(<AcademicManagementPage />);

    expect(await screen.findByText("Manage class attendance and verified academic records for students assigned to you.")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /academic records/i }));
    await user.selectOptions(screen.getByLabelText("Student"), studentId);

    expect(await screen.findByRole("button", { name: /add subject/i })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "S-101 · Sam Student" })).toBeInTheDocument();
    await waitFor(() => expect(managementRequest).toHaveBeenCalledWith(
      "get",
      `/students/${studentId}/academics`,
    ));
    expect(managementRequest).toHaveBeenCalledWith(
      "get",
      "/attendance/management/students",
      expect.objectContaining({ departmentId }),
    );
  });
});
