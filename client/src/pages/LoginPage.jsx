import { useState } from "react";
import {
  ArrowRight,
  Home,
  Eye,
  EyeOff,
  LockKeyhole,
  Mail,
} from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { landingPathForRole, useAuth } from "../auth/AuthContext.jsx";
import BrandLogo from "../components/BrandLogo.jsx";

function loginErrorMessage(error) {
  if (error.response?.data?.message) return error.response.data.message;
  if (error.code === "ECONNABORTED" || !error.response) {
    return "The sign-in service could not be reached. Check your connection and try again.";
  }
  return "We couldn't sign you in. Please try again.";
}

export default function LoginPage({ roleMode = null }) {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const isStudent = roleMode === "student";
  const isAdmin = roleMode === "admin";
  const identifierLabel = "Institutional email";
  const heading = isStudent ? "Student Portal" : isAdmin ? "Admin Portal" : "Welcome back";
  const subtitle = isStudent
    ? "Welcome back! Login to continue."
    : isAdmin
      ? "Secure administrator access."
      : "Sign in with your institutional account to continue.";
  const submitLabel = isStudent ? "Login as Student" : isAdmin ? "Login as Admin" : "Sign in";

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    const normalizedIdentifier = email.trim();
    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedIdentifier);
    if (!isEmail) {
      setError("Enter a valid institutional email address.");
      return;
    }
    if (password.length < 8 || new TextEncoder().encode(password).length > 72) {
      setError("Password must contain at least 8 characters and no more than 72 bytes.");
      return;
    }

    setIsSubmitting(true);
    try {
      const credentials = isStudent
        ? { identifier: normalizedIdentifier.toLowerCase(), password }
        : { email: normalizedIdentifier.toLowerCase(), password };
      const user = await signIn(credentials, roleMode);
      const requested = location.state?.from?.pathname;
      navigate(
        requested && !["/", "/login", "/student-login", "/admin-login"].includes(requested)
          ? requested
          : landingPathForRole(user.role),
        { replace: true },
      );
    } catch (loginError) {
      setError(loginErrorMessage(loginError));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className={`login-page${roleMode ? " login-page--portal" : ""}`}>
      <section aria-labelledby="login-heading" className="login-card">
        <Link aria-label="Back to Home" className="login-home-link" to="/">
          <Home aria-hidden="true" size={15} />
          Back to Home
        </Link>
        <div className="login-identity">
          <BrandLogo className="login-identity-brand" />
          <span className="login-project-title">
            Intelligent Mentor-Mentee Monitoring and Student Support System
          </span>
        </div>
        {!roleMode && <div className="login-eyebrow">STUDENT SUPPORT WORKSPACE</div>}
        <h1 id="login-heading">{heading}</h1>
        <p className="login-intro">{subtitle}</p>

        <form className="login-form" noValidate onSubmit={handleSubmit}>
          <label htmlFor="login-email">{isStudent ? "Student email" : identifierLabel}</label>
          <div className="login-input-wrap">
            <Mail aria-hidden="true" size={17} />
            <input
              autoComplete="username"
              id="login-email"
              maxLength={254}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@institution.edu"
              required
              type="email"
              value={email}
            />
          </div>
          <label htmlFor="login-password">Password</label>
          <div className="login-input-wrap">
            <LockKeyhole aria-hidden="true" size={17} />
            <input
              autoComplete="current-password"
              id="login-password"
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Enter your password"
              required
              type={showPassword ? "text" : "password"}
              value={password}
            />
            <button
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="login-password-toggle"
              onClick={() => setShowPassword((visible) => !visible)}
              type="button"
            >
              {showPassword ? <EyeOff aria-hidden="true" size={17} /> : <Eye aria-hidden="true" size={17} />}
            </button>
          </div>
          <div className="login-forgot-row"><Link to="/forgot-password">Forgot password?</Link></div>
          {error && (
            <div className="login-error" role="alert">
              {error}
            </div>
          )}
          <button className="login-submit" disabled={isSubmitting} type="submit">
            {isSubmitting ? "Signing in…" : submitLabel}
            {!isSubmitting && <ArrowRight aria-hidden="true" size={17} />}
          </button>
        </form>
        <div className="login-security">
          <LockKeyhole aria-hidden="true" size={14} />
          {isAdmin ? "Administrator access is provisioned by your institution" : "Protected institutional access"}
        </div>
        <div className="login-switch-link">
          {isStudent
            ? <>Administrator? <Link to="/admin-login">Admin login</Link></>
            : isAdmin
              ? <>Student? <Link to="/student-login">Student login</Link></>
              : <>Choose a portal: <Link to="/student-login">Student login</Link> · <Link to="/admin-login">Admin login</Link></>}
        </div>
      </section>
      <div aria-hidden="true" className="login-decoration login-decoration--one" />
      <div aria-hidden="true" className="login-decoration login-decoration--two" />
    </main>
  );
}
