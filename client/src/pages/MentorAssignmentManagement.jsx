import { useCallback, useEffect, useState } from "react";
import { CalendarDays, Network, RefreshCw, UsersRound } from "lucide-react";
import { managementRequest } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";

const today = new Date().toISOString().slice(0, 10);
const emptyResult = { items: [], pagination: null, counts: null, filterOptions: { sections: [] } };

function formatDate(value) {
  if (!value) return "Not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not recorded" : date.toLocaleDateString();
}

function getItems(response) {
  return response.items ?? response.data ?? [];
}

export default function MentorAssignmentManagement() {
  const { user } = useAuth();
  const [result, setResult] = useState(emptyResult);
  const [departments, setDepartments] = useState([]);
  const [faculty, setFaculty] = useState([]);
  const [filters, setFilters] = useState({
    search: "",
    department: "",
    academicYear: "",
    section: "",
    mentorId: "",
    status: "",
    sortBy: "name",
    sortOrder: "asc",
  });
  const [searchInput, setSearchInput] = useState("");
  const [selectedStudents, setSelectedStudents] = useState([]);
  const [mentorId, setMentorId] = useState("");
  const [assignmentDate, setAssignmentDate] = useState(today);
  const [reassigning, setReassigning] = useState(null);
  const [reassignmentMentorId, setReassignmentMentorId] = useState("");
  const [reassignmentDate, setReassignmentDate] = useState(today);
  const [history, setHistory] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadStudents = useCallback(async (page = 1) => {
    setLoading(true);
    setError("");
    try {
      const data = await managementRequest("get", "/students", {
        page,
        limit: 20,
        ...(user?.role === "HOD"
          ? {}
          : filters.department ? { departmentId: filters.department } : {}),
        ...(filters.academicYear ? { academicYear: filters.academicYear } : {}),
        ...(filters.section ? { section: filters.section } : {}),
        ...(filters.mentorId ? { mentorId: filters.mentorId } : {}),
        ...(filters.status ? { status: filters.status } : {}),
        search: filters.search,
        sortBy: filters.sortBy,
        sortOrder: filters.sortOrder,
      });
      setResult({
        ...data,
        items: getItems(data),
        filterOptions: data.filterOptions ?? { sections: [] },
      });
      setSelectedStudents([]);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load student mentor assignments.");
    } finally {
      setLoading(false);
    }
  }, [filters, user?.role]);

  const loadOptions = useCallback(async () => {
    try {
      const [facultyData, departmentData] = await Promise.all([
        managementRequest("get", "/faculty", {
          limit: 100,
          ...(user?.role === "HOD"
            ? { departmentId: user.department }
            : filters.department ? { departmentId: filters.department } : {}),
        }),
        user?.role === "HOD"
          ? managementRequest("get", `/departments/${user.department}`)
          : managementRequest("get", "/departments", { status: "active", limit: 100 }),
      ]);
      setFaculty(getItems(facultyData));
      setDepartments(user?.role === "HOD"
        ? departmentData.department ? [departmentData.department] : []
        : getItems(departmentData));
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load departments or eligible mentors.");
    }
  }, [filters.department, user?.department, user?.role]);

  useEffect(() => {
    loadStudents();
  }, [loadStudents]);

  useEffect(() => {
    loadOptions();
  }, [loadOptions]);

  const students = result.items;
  const selected = students.filter((student) => selectedStudents.includes(student.id));
  const selectedDepartment = selected[0]?.departmentId;
  const selectedMentors = faculty.filter((mentor) =>
    !selectedDepartment || mentor.departmentId === selectedDepartment,
  );
  const activeAssignedCount = students.filter((student) => student.assignedMentor).length;
  const unassignedCount = students.length - activeAssignedCount;

  function updateFilter(field, value) {
    setFilters((current) => ({ ...current, [field]: value }));
  }

  function toggleStudent(student) {
    setSelectedStudents((current) => {
      if (current.includes(student.id)) return current.filter((id) => id !== student.id);
      if (current.length && selectedDepartment !== student.departmentId) {
        setError("Select students from one department at a time so each receives an eligible mentor.");
        return current;
      }
      setError("");
      return [...current, student.id];
    });
  }

  async function assignSelected(event) {
    event.preventDefault();
    if (!mentorId || !selected.length || !assignmentDate) return;
    const targetMentor = faculty.find((item) => item.id === mentorId);
    if (!window.confirm(`Assign ${selected.length} student(s) to ${targetMentor?.fullName ?? "this mentor"}?`)) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await managementRequest("post", "/assignments/bulk", {
        assignments: selected.map((student) => ({
          studentId: student.id,
          facultyId: mentorId,
          assignmentDate,
        })),
      });
      const count = response.data?.length ?? response.items?.length ?? selected.length;
      setMessage(`${count} student(s) assigned successfully.`);
      setSelectedStudents([]);
      setMentorId("");
      await loadStudents(result.pagination?.page ?? 1);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not create mentor assignments.");
    } finally {
      setSaving(false);
    }
  }

  function beginReassignment(student) {
    setReassigning(student);
    setReassignmentMentorId("");
    setReassignmentDate(today);
    setError("");
    setMessage("");
  }

  async function saveReassignment(event) {
    event.preventDefault();
    if (!reassigning?.assignedMentor?.assignmentId || !reassignmentMentorId || !reassignmentDate) return;
    const targetMentor = faculty.find((item) => item.id === reassignmentMentorId);
    if (!window.confirm(`Reassign ${reassigning.fullName} to ${targetMentor?.fullName ?? "this mentor"}? Previous assignment and mentoring-session history will be retained.`)) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await managementRequest(
        "post",
        `/assignments/${reassigning.assignedMentor.assignmentId}/reassign`,
        { facultyId: reassignmentMentorId, assignmentDate: reassignmentDate, confirmed: true },
      );
      setMessage(`${reassigning.fullName} was reassigned successfully.`);
      setReassigning(null);
      await loadStudents(result.pagination?.page ?? 1);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not reassign the student.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleHistory(student) {
    const assignmentId = student.assignedMentor?.assignmentId;
    if (!assignmentId) return;
    if (history[assignmentId]) {
      setHistory((current) => ({ ...current, [assignmentId]: null }));
      return;
    }
    try {
      const response = await managementRequest("get", `/assignments/${assignmentId}/history`);
      setHistory((current) => ({ ...current, [assignmentId]: response.data ?? null }));
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load assignment history.");
    }
  }

  const isHod = user?.role === "HOD";

  return (
    <div className="admin-page">
      <div className="admin-page-heading">
        <div>
          <div className="eyebrow eyebrow--muted">STUDENT SUPPORT</div>
          <h1>Mentor assignments</h1>
          <p>{isHod
            ? "Assign, reassign, and review mentors for students in your department."
            : "Manage student mentor assignments and preserve the full assignment history."}</p>
        </div>
        <button className="button button--secondary" disabled={loading} onClick={() => loadStudents()} type="button">
          <RefreshCw aria-hidden="true" size={15} /> Refresh
        </button>
      </div>
      {message && <div className="form-message form-message--success" role="status">{message}</div>}
      {error && <div className="form-message form-message--error" role="alert">{error}</div>}

      <section aria-label="Student mentor assignment records" className="management-panel">
        <div className="panel-heading">
          <div>
            <div className="eyebrow eyebrow--muted">ASSIGNMENT MANAGEMENT</div>
            <h2>Student assignments</h2>
            <p>{result.pagination?.total ?? 0} students · {activeAssignedCount} assigned and {unassignedCount} unassigned on this page</p>
          </div>
        </div>
        <form className="table-toolbar" onSubmit={(event) => {
          event.preventDefault();
          updateFilter("search", searchInput.trim());
        }}>
          <label className="search-box">
            <input
              aria-label="Search students"
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search name, registration no. or email"
              value={searchInput}
            />
          </label>
          {user?.role !== "HOD" && (
            <select aria-label="Filter by department" onChange={(event) => updateFilter("department", event.target.value)} value={filters.department}>
              <option value="">All departments</option>
              {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
            </select>
          )}
          <select aria-label="Filter by year of study" onChange={(event) => updateFilter("academicYear", event.target.value)} value={filters.academicYear}>
            <option value="">All years</option>
            {Array.from({ length: 10 }, (_, index) => index + 1).map((year) => <option key={year} value={year}>Year {year}</option>)}
          </select>
          <select aria-label="Filter by section" onChange={(event) => updateFilter("section", event.target.value)} value={filters.section}>
            <option value="">All sections</option>
            {(result.filterOptions?.sections ?? []).map((section) => <option key={section} value={section}>{section}</option>)}
          </select>
          <select aria-label="Filter by mentor" onChange={(event) => updateFilter("mentorId", event.target.value)} value={filters.mentorId}>
            <option value="">All mentors</option>
            {faculty.map((mentor) => <option key={mentor.id} value={mentor.id}>{mentor.fullName}{mentor.facultyId ? ` · ${mentor.facultyId}` : ""}</option>)}
          </select>
          <select aria-label="Filter by account status" onChange={(event) => updateFilter("status", event.target.value)} value={filters.status}>
            <option value="">All account statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
          <select aria-label="Sort student assignments" onChange={(event) => {
            const [sortBy, sortOrder] = event.target.value.split(":");
            setFilters((current) => ({ ...current, sortBy, sortOrder }));
          }} value={`${filters.sortBy}:${filters.sortOrder}`}>
            <option value="name:asc">Name A–Z</option>
            <option value="name:desc">Name Z–A</option>
            <option value="registration:asc">Registration no. A–Z</option>
            <option value="registration:desc">Registration no. Z–A</option>
            <option value="year:asc">Year ascending</option>
            <option value="year:desc">Year descending</option>
            <option value="createdAt:desc">Recently added</option>
          </select>
          <button className="button button--secondary" type="submit">Search</button>
        </form>

        {selected.length > 0 && (
          <form className="assignment-toolbar" onSubmit={assignSelected}>
            <strong>{selected.length} unassigned student(s) selected</strong>
            <label>
              Eligible mentor
              <select onChange={(event) => setMentorId(event.target.value)} required value={mentorId}>
                <option value="">Select mentor</option>
                {selectedMentors.map((mentor) => {
                  const load = mentor.assignedMenteeCount ?? 0;
                  const capacity = mentor.maxMenteeCapacity ?? 0;
                  const eligible = mentor.status === "active" && mentor.mentorAvailability && load < capacity;
                  return <option disabled={!eligible} key={mentor.id} value={mentor.id}>
                    {mentor.fullName} · {mentor.facultyId} · {load}/{capacity}
                  </option>;
                })}
              </select>
            </label>
            <label>
              <span>Assignment date</span>
              <span className="assignment-date-control"><CalendarDays aria-hidden="true" size={15} />
                <input max={today} onChange={(event) => setAssignmentDate(event.target.value)} required type="date" value={assignmentDate} />
              </span>
            </label>
            <button className="primary-button" disabled={saving || !mentorId} type="submit">{saving ? "Saving…" : "Assign selected"}</button>
          </form>
        )}

        <div aria-label="Student assignment table" className="table-scroll" role="region" tabIndex="0">
          <table className="management-table">
            <thead>
              <tr><th>Select</th><th>Student</th><th>Department</th><th>Year / section</th><th>Assigned mentor</th><th>Assignment date</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {students.map((student) => {
                const assignedMentor = student.assignedMentor;
                const isSelected = selectedStudents.includes(student.id);
                return (
                  <tr key={student.id}>
                    <td>
                      {!assignedMentor && student.accountStatus === "active" && (
                        <input
                          aria-label={`Select ${student.fullName} for mentor assignment`}
                          checked={isSelected}
                          onChange={() => toggleStudent(student)}
                          type="checkbox"
                        />
                      )}
                    </td>
                    <td><strong>{student.fullName}</strong><span className="table-subtext">{student.studentId} · {student.institutionalEmail}</span></td>
                    <td>{student.departmentInfo?.name ?? "Department unavailable"}</td>
                    <td>Year {student.academicYear} · {student.section} · Semester {student.semester}</td>
                    <td>{assignedMentor ? <>
                      <strong>{assignedMentor.name ?? "Mentor unavailable"}</strong>
                      <span className="table-subtext">{assignedMentor.facultyId ?? "Faculty ID unavailable"} · {assignedMentor.designation ?? "Designation not recorded"}</span>
                      <span className="table-subtext">{assignedMentor.email ?? "Institutional email unavailable"}</span>
                    </> : <span className="table-subtext">Not assigned</span>}</td>
                    <td>{formatDate(assignedMentor?.assignmentDate)}</td>
                    <td>
                      {assignedMentor ? <div className="table-actions">
                        <button className="table-action-text" onClick={() => beginReassignment(student)} type="button">Reassign</button>
                        <button className="table-action-text" onClick={() => toggleHistory(student)} type="button">
                          {history[assignedMentor.assignmentId] ? "Hide history" : "View history"}
                        </button>
                      </div> : <span className="table-subtext">{student.accountStatus === "active" ? "Select to assign" : "Inactive account"}</span>}
                    </td>
                  </tr>
                );
              })}
              {loading && <tr><td colSpan="7"><div className="loading-panel" role="status">Loading students and assignments…</div></td></tr>}
              {!loading && students.length === 0 && <tr><td colSpan="7"><div className="empty-state"><UsersRound aria-hidden="true" size={23} /><strong>No students found</strong><span>Adjust the filters or search to find student records.</span></div></td></tr>}
            </tbody>
          </table>
        </div>
        {result.pagination && <div className="pagination-row">
          <span>{result.pagination.total} students</span>
          <div>
            <button className="button button--secondary" disabled={loading || result.pagination.page <= 1} onClick={() => loadStudents(result.pagination.page - 1)} type="button">Previous</button>
            <span>Page {result.pagination.page} of {Math.max(1, result.pagination.pages)}</span>
            <button className="button button--secondary" disabled={loading || result.pagination.page >= result.pagination.pages} onClick={() => loadStudents(result.pagination.page + 1)} type="button">Next</button>
          </div>
        </div>}
      </section>

      {reassigning && (
        <section aria-labelledby="reassign-heading" className="management-panel">
          <div className="panel-heading">
            <div><div className="eyebrow eyebrow--muted">REASSIGNMENT</div><h2 id="reassign-heading">Change mentor for {reassigning.fullName}</h2></div>
            <button className="button button--secondary" onClick={() => setReassigning(null)} type="button">Cancel</button>
          </div>
          <form className="assignment-toolbar" onSubmit={saveReassignment}>
            <label>
              New mentor
              <select onChange={(event) => setReassignmentMentorId(event.target.value)} required value={reassignmentMentorId}>
                <option value="">Select eligible mentor</option>
                {faculty.filter((mentor) => mentor.departmentId === reassigning.departmentId && mentor.id !== reassigning.assignedMentor?.id)
                  .map((mentor) => {
                    const load = mentor.assignedMenteeCount ?? 0;
                    const capacity = mentor.maxMenteeCapacity ?? 0;
                    const eligible = mentor.status === "active" && mentor.mentorAvailability && load < capacity;
                    return <option disabled={!eligible} key={mentor.id} value={mentor.id}>
                      {mentor.fullName} · {mentor.facultyId} · {load}/{capacity}
                    </option>;
                  })}
              </select>
            </label>
            <label>Assignment date<input max={today} onChange={(event) => setReassignmentDate(event.target.value)} required type="date" value={reassignmentDate} /></label>
            <button className="primary-button" disabled={saving || !reassignmentMentorId} type="submit">{saving ? "Saving…" : "Confirm reassignment"}</button>
          </form>
        </section>
      )}

      <section aria-label="Eligible mentor capacity" className="management-panel">
        <div className="panel-heading"><div><div className="eyebrow eyebrow--muted">CAPACITY</div><h2>Faculty mentor workload and capacity</h2></div></div>
        {loading ? <div className="loading-panel" role="status">Loading mentor capacity…</div> : faculty.length === 0
          ? <div className="empty-state"><Network aria-hidden="true" size={23} /><strong>No faculty records found</strong><span>Faculty mentor capacity appears here when recorded.</span></div>
          : <div className="table-scroll"><table className="management-table">
            <thead><tr><th>Mentor</th><th>Department</th><th>Designation</th><th>Institutional email</th><th>Current workload</th><th>Capacity</th></tr></thead>
            <tbody>{faculty.map((mentor) => {
              const load = mentor.assignedMenteeCount ?? 0;
              const capacity = mentor.maxMenteeCapacity ?? 0;
              const eligible = mentor.status === "active" && mentor.mentorAvailability && load < capacity;
              return <tr key={mentor.id}>
                <td><strong>{mentor.fullName}</strong><span className="table-subtext">{mentor.facultyId}</span></td>
                <td>{departments.find((department) => department.id === mentor.departmentId)?.name ?? "Department unavailable"}</td>
                <td>{mentor.designation}</td>
                <td>{mentor.institutionalEmail}</td>
                <td>{load} mentees</td>
                <td><span className={`status-badge status-badge--${eligible ? "active" : "inactive"}`}>{load} / {capacity}{eligible ? "" : " · unavailable"}</span></td>
              </tr>;
            })}</tbody>
          </table></div>}
      </section>

      {Object.entries(history).filter(([, value]) => value).map(([assignmentId, assignment]) => (
        <section aria-label={`Assignment history for ${assignment.studentId}`} className="management-panel" key={assignmentId}>
          <div className="panel-heading"><div><div className="eyebrow eyebrow--muted">AUDIT HISTORY</div><h2>Assignment history · {assignment.studentId}</h2></div></div>
          <ol className="assignment-history-list">
            {(assignment.reassignmentHistory ?? []).map((item, index) => <li key={`${assignmentId}-${item.endedAt}-${index}`}>
              <strong>{item.mentorName ?? item.facultyCode ?? "Previous mentor"}</strong>
              <span>{item.facultyCode ?? "Faculty ID unavailable"} · {item.designation ?? "Designation not recorded"}</span>
              <span>{formatDate(item.assignmentDate)} – {formatDate(item.endedAt)}</span>
            </li>)}
            <li>
              <strong>{assignment.mentorName ?? assignment.facultyCode ?? "Current mentor"}</strong>
              <span>{assignment.facultyCode ?? "Faculty ID unavailable"} · {assignment.designation ?? "Designation not recorded"}</span>
              <span>{formatDate(assignment.assignmentDate)} – Current</span>
            </li>
          </ol>
          {(assignment.reassignmentHistory ?? []).length === 0 && <p className="form-help">No previous reassignment has been recorded.</p>}
        </section>
      ))}
    </div>
  );
}
