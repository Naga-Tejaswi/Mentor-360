import { ArrowRight, GraduationCap, ShieldCheck } from "lucide-react";
import { Link, Navigate } from "react-router-dom";
import { landingPathForRole, useAuth } from "../auth/AuthContext.jsx";
import BrandLogo from "../components/BrandLogo.jsx";

export default function PortalLandingPage() {
  const { user, isLoading } = useAuth();
  if (isLoading) return <div className="auth-loading" role="status">Checking your session…</div>;
  if (user) return <Navigate replace to={landingPathForRole(user.role)} />;

  return (
    <main className="portal-landing">
      <header className="portal-landing-header">
        <BrandLogo className="login-brand" />
        <span className="portal-secure-label"><ShieldCheck size={16} /> College support portal</span>
      </header>
      <section aria-labelledby="portal-title" className="portal-landing-content">
        <div className="portal-landing-copy">
          <span className="portal-landing-eyebrow">STUDENT SUCCESS, CONNECTED</span>
          <h1 id="portal-title">The right support starts with a conversation.</h1>
          <p>Access your academic progress, mentoring support, and college services through one secure portal.</p>
        </div>
        <div className="portal-login-options">
          <Link className="portal-login-card portal-login-card--student" to="/student-login">
            <span className="portal-login-icon"><GraduationCap aria-hidden="true" size={24} /></span>
            <span className="portal-login-card-copy">
              <strong>Student Login</strong>
              <span>View your profile, attendance, academics, and mentor support.</span>
            </span>
            <ArrowRight aria-hidden="true" className="portal-login-arrow" size={19} />
          </Link>
          <Link className="portal-login-card portal-login-card--admin" to="/admin-login">
            <span className="portal-login-icon"><ShieldCheck aria-hidden="true" size={23} /></span>
            <span className="portal-login-card-copy">
              <strong>Admin Login</strong>
              <span>Manage institutional records and authorized support workflows.</span>
            </span>
            <ArrowRight aria-hidden="true" className="portal-login-arrow" size={19} />
          </Link>
        </div>
        <p className="portal-other-roles">Faculty, mentors, HODs, and principals? <Link to="/login">Institutional sign in</Link></p>
      </section>
      <footer className="portal-landing-footer">Your information is protected by role-based institutional access.</footer>
    </main>
  );
}
