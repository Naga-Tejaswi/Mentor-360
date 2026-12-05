import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { managementRequest } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";
import DepartmentAnnouncementsPage from "./DepartmentAnnouncementsPage.jsx";

vi.mock("../api.js", () => ({ managementRequest: vi.fn() }));
vi.mock("../auth/AuthContext.jsx", () => ({ useAuth: vi.fn() }));

describe("department announcements page", () => {
  afterEach(cleanup);

  beforeEach(() => {
    vi.clearAllMocks();
    useAuth.mockReturnValue({ user: { role: "HOD", department: "department-1" } });
    managementRequest.mockImplementation(async (_method, path) => {
      if (path === "/department/announcements") {
        return {
          department: { id: "department-1", name: "Computing", code: "COMP" },
          announcements: [{
            id: "announcement-1",
            title: "Exam timetable",
            body: "Please review the updated timetable.",
            audience: "all",
            publishedAt: "2026-12-01T10:00:00.000Z",
            createdBy: "HOD",
          }],
        };
      }
      if (path === "/department/observations") {
        return { observations: [] };
      }
      return {};
    });
  });

  it("shows department scope and lets an HOD publish an announcement", async () => {
    render(<DepartmentAnnouncementsPage />);

    expect(await screen.findByText("Computing · COMP. Updates are scoped to your account’s department.")).toBeInTheDocument();
    expect(screen.getByText("Exam timetable")).toBeInTheDocument();
    const form = screen.getByRole("heading", { name: "New department announcement" }).closest("section");
    fireEvent.change(within(form).getByLabelText("Title"), { target: { value: "Lab schedule" } });
    fireEvent.change(within(form).getByLabelText("Announcement"), { target: { value: "Labs begin Monday." } });
    fireEvent.click(within(form).getByRole("button", { name: "Publish announcement" }));

    await waitFor(() => {
      expect(managementRequest).toHaveBeenCalledWith("post", "/department/announcements", expect.objectContaining({
        title: "Lab schedule",
        body: "Labs begin Monday.",
      }));
    });
    expect(await screen.findByRole("status")).toHaveTextContent("Announcement published");
  });

  it("shows announcements to students without exposing HOD authoring controls", async () => {
    useAuth.mockReturnValue({ user: { role: "Student", department: "department-1" } });
    render(<DepartmentAnnouncementsPage />);

    expect(await screen.findByText("Exam timetable")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "New department announcement" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Record a department observation" })).not.toBeInTheDocument();
    expect(managementRequest).not.toHaveBeenCalledWith("get", "/department/observations", expect.anything());
  });

  it("uses the institution announcement workflow for Principals", async () => {
    useAuth.mockReturnValue({ user: { role: "Principal" } });
    managementRequest.mockImplementation(async (method, path) => {
      if (method === "get" && path === "/institution/announcements") {
        return { announcements: [] };
      }
      return {};
    });
    render(<DepartmentAnnouncementsPage />);

    const form = await screen.findByRole("heading", { name: "New institutional announcement" })
      .then((heading) => heading.closest("section"));
    fireEvent.change(within(form).getByLabelText("Title"), { target: { value: "Campus notice" } });
    fireEvent.change(within(form).getByLabelText("Announcement"), { target: { value: "Classes start at 9." } });
    fireEvent.change(within(form).getByLabelText("Audience"), { target: { value: "hods" } });
    fireEvent.click(within(form).getByRole("button", { name: "Publish announcement" }));

    await waitFor(() => {
      expect(managementRequest).toHaveBeenCalledWith("post", "/institution/announcements", expect.objectContaining({
        title: "Campus notice",
        body: "Classes start at 9.",
        audience: "hods",
      }));
    });
    expect(await screen.findByRole("status")).toHaveTextContent("Institutional announcement published");
  });
});
