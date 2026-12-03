import { useEffect, useState } from "react";
import { ArrowLeft, UserRoundCog } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { managementRequest } from "../api.js";

export default function FacultyProfilePage() {
  const { id } = useParams();
  const [faculty, setFaculty] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    managementRequest("get", `/faculty/${id}`)
      .then((data) => {
        if (active) setFaculty({
          ...data.data,
          name: data.data.fullName,
          email: data.data.institutionalEmail,
          department: data.data.departmentId,
        });
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.message ?? "Could not load faculty profile.");
      });
    return () => {
      active = false;
    };
  }, [id]);

  return (
    <div className="admin-page">
      <Link className="text-link" to="/faculty"><ArrowLeft size={15} /> Back to faculty</Link>
      {error && <div className="form-message form-message--error" role="alert">{error}</div>}
      {!faculty && !error && <div className="loading-panel" role="status">Loading faculty profile…</div>}
      {faculty && (
        <>
          <div className="admin-page-heading"><div><div className="eyebrow eyebrow--muted">FACULTY PROFILE</div><h1>{faculty.name}</h1><p>{faculty.facultyId} · {faculty.email}</p></div><span className="placeholder-icon"><UserRoundCog size={24} /></span></div>
          <section aria-label="Faculty profile and mentor workload" className="management-panel profile-panel">
            <dl className="details-list">
              <div><dt>Department ID</dt><dd>{faculty.departmentInfo?.name ?? faculty.department?.name ?? faculty.department ?? "—"}</dd></div>
              <div><dt>Designation</dt><dd>{faculty.designation}</dd></div>
              <div><dt>Mentor availability</dt><dd>{faculty.mentorAvailability ? "Available" : "Unavailable"}</dd></div>
              <div><dt>Current workload</dt><dd>{faculty.assignedMenteeCount ?? faculty.currentMenteeCount ?? 0} / {faculty.maxMenteeCapacity}</dd></div>
              <div><dt>Account status</dt><dd>{faculty.status}</dd></div>
              <div><dt>Created</dt><dd>{faculty.createdAt ? new Date(faculty.createdAt).toLocaleString() : "—"}</dd></div>
              <div><dt>Last updated</dt><dd>{faculty.updatedAt ? new Date(faculty.updatedAt).toLocaleString() : "—"}</dd></div>
            </dl>
          </section>
        </>
      )}
    </div>
  );
}
