import { useState } from "react";
import { ArrowRight, LockKeyhole } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { setInitialPassword } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";
import BrandLogo from "../components/BrandLogo.jsx";

function readSetupToken() {
  return new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "";
}

export default function PasswordSetupPage() {
  const navigate = useNavigate();
  const { signOut } = useAuth();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const token = readSetupToken();

  async function submit(event) {
    event.preventDefault();
    setError("");
    if (password.length < 12 || new TextEncoder().encode(password).length > 72) {
      setError("Choose a password of at least 12 characters and no more than 72 bytes.");
      return;
    }
    if (password !== confirmation) {
      setError("The passwords do not match.");
      return;
    }
    if (!token) {
      setError("Password setup token is missing. Use the full secure setup link.");
      return;
    }

    setSaving(true);
    try {
      const result = await setInitialPassword(token, password);
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
      setMessage(result.message);
      await signOut();
      window.setTimeout(() => navigate("/login", { replace: true }), 900);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not set your password. Request a new setup link.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="login-page">
      <section aria-labelledby="password-setup-heading" className="login-card">
        <BrandLogo className="login-brand" to="/login" />
        <div className="login-eyebrow">SECURE ACCOUNT SETUP</div>
        <h1 id="password-setup-heading">Set your password</h1>
        <p className="login-intro">Choose a strong password for your institutional account.</p>
        {message ? (
          <div className="form-message form-message--success password-success" role="status">{message}</div>
        ) : (
          <form className="login-form" noValidate onSubmit={submit}>
            <label htmlFor="new-password">New password</label>
            <div className="login-input-wrap"><LockKeyhole aria-hidden="true" size={17} /><input autoComplete="new-password" id="new-password" minLength={12} onChange={(event) => setPassword(event.target.value)} required type="password" value={password} /></div>
            <label htmlFor="confirm-password">Confirm password</label>
            <div className="login-input-wrap"><LockKeyhole aria-hidden="true" size={17} /><input autoComplete="new-password" id="confirm-password" minLength={12} onChange={(event) => setConfirmation(event.target.value)} required type="password" value={confirmation} /></div>
            {error && <div className="login-error" role="alert">{error}</div>}
            <button className="login-submit" disabled={saving} type="submit">{saving ? "Setting password…" : "Set password"}{!saving && <ArrowRight aria-hidden="true" size={17} />}</button>
          </form>
        )}
        <div className="login-security"><LockKeyhole aria-hidden="true" size={14} /> One-time link · expires in 24 hours</div>
      </section>
    </main>
  );
}
