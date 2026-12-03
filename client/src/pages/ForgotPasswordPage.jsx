import { ArrowLeft, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";
import BrandLogo from "../components/BrandLogo.jsx";

export default function ForgotPasswordPage() {
  return (
    <main className="login-page">
      <section aria-labelledby="password-help-heading" className="login-card">
        <BrandLogo className="login-brand" />
        <div className="login-eyebrow">ACCOUNT SUPPORT</div>
        <h1 id="password-help-heading">Forgot your password?</h1>
        <p className="login-intro">
          For account security, password resets are issued by your institution administrator.
          Contact your department office to request a one-time setup link.
        </p>
        <div className="password-help-note">
          <ShieldCheck aria-hidden="true" size={18} />
          <span>Never share a password or one-time setup link with anyone.</span>
        </div>
        <div className="password-help-actions">
          <Link className="button button--secondary" to="/student-login">
            <ArrowLeft aria-hidden="true" size={16} /> Student sign in
          </Link>
          <Link className="button button--secondary" to="/administrator-login">Admin sign in</Link>
        </div>
      </section>
    </main>
  );
}
