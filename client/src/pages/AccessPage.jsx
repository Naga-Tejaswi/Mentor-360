import { ArrowLeft, ShieldAlert } from "lucide-react";
import { Link } from "react-router-dom";

export function ForbiddenPage() {
  return (
    <AccessPage
      action={
        <Link className="button button--secondary" to="/">
          <ArrowLeft aria-hidden="true" size={16} /> Go to your workspace
        </Link>
      }
      description="Your account is signed in, but it does not have permission to view this page."
      title="Access denied"
    />
  );
}

export function UnauthorizedPage() {
  return (
    <AccessPage
      action={
        <Link className="button button--secondary" to="/login">
          <ArrowLeft aria-hidden="true" size={16} /> Sign in
        </Link>
      }
      description="You need an institutional account to access this workspace."
      title="Sign-in required"
    />
  );
}

function AccessPage({ action, description, title }) {
  return (
    <main className="access-page">
      <section className="access-card">
        <span className="placeholder-icon">
          <ShieldAlert aria-hidden="true" size={26} />
        </span>
        <div className="eyebrow eyebrow--muted">MENTOR 360 WORKSPACE</div>
        <h1>{title}</h1>
        <p>{description}</p>
        {action}
      </section>
    </main>
  );
}
