import { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  CalendarDays,
  Check,
  GraduationCap,
  LockKeyhole,
  Mail,
  Pencil,
  Phone,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { managementRequest } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";

const emptyProfileForm = {
  fullName: "",
  phoneNumber: "",
  personalEmail: "",
  address: "",
};

function profileFormFrom(profile) {
  return {
    fullName: profile.fullName ?? "",
    phoneNumber: profile.phoneNumber ?? "",
    personalEmail: profile.personalEmail ?? "",
    address: profile.address ?? "",
  };
}

function validateProfileForm(form) {
  const errors = {};
  const fullName = form.fullName.trim();
  const phoneNumber = form.phoneNumber.trim();
  const personalEmail = form.personalEmail.trim();
  const address = form.address.trim();

  if (!fullName) errors.fullName = "Full name is required.";
  else if (fullName.length > 120) errors.fullName = "Full name must be 120 characters or fewer.";
  if (phoneNumber && (
    phoneNumber.length > 25 ||
    !/^\+?[0-9().\s-]+$/.test(phoneNumber) ||
    phoneNumber.replace(/\D/g, "").length < 7 ||
    phoneNumber.replace(/\D/g, "").length > 15
  )) errors.phoneNumber = "Enter a valid phone number.";
  if (personalEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(personalEmail)) {
    errors.personalEmail = "Enter a valid personal email address.";
  } else if (personalEmail.length > 254) {
    errors.personalEmail = "Personal email must be 254 characters or fewer.";
  }
  if (address.length > 500) errors.address = "Address must be 500 characters or fewer.";
  return errors;
}

function initials(name = "") {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase() || "S";
}

function display(value) {
  return value == null || String(value).trim() === "" ? "Not provided" : value;
}

function formatDate(value) {
  if (!value) return "Not available";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Not available"
    : date.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
}

function Detail({ label, value, icon: Icon, wide = false }) {
  return (
    <div className={`account-profile-detail${wide ? " account-profile-detail--wide" : ""}`}>
      <span className="account-profile-detail-icon"><Icon aria-hidden="true" size={16} /></span>
      <div>
        <dt>{label}</dt>
        <dd>{display(value)}</dd>
      </div>
    </div>
  );
}

export default function StudentAccountProfilePage() {
  const { updateCurrentUser } = useAuth();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [editOpen, setEditOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [profileForm, setProfileForm] = useState(emptyProfileForm);
  const [fieldErrors, setFieldErrors] = useState({});
  const [passwords, setPasswords] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const response = await managementRequest("get", "/student/profile");
      if (!response.profile) {
        throw new Error("The profile response was incomplete. Please try again.");
      }
      setProfile(response.profile);
      setProfileForm(profileFormFrom(response.profile));
    } catch (requestError) {
      setLoadError(
        requestError.response?.data?.message ??
        requestError.message ??
        "Could not load your profile. Please try again.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  function beginEdit() {
    setProfileForm(profileFormFrom(profile));
    setFieldErrors({});
    setError("");
    setMessage("");
    setEditOpen(true);
  }

  function cancelEdit() {
    setProfileForm(profileFormFrom(profile));
    setFieldErrors({});
    setError("");
    setEditOpen(false);
  }

  function updateProfileField(field, value) {
    setProfileForm((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  async function saveProfile(event) {
    event.preventDefault();
    const validationErrors = validateProfileForm(profileForm);
    setFieldErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await managementRequest("patch", "/student/profile", {
        fullName: profileForm.fullName.trim(),
        phoneNumber: profileForm.phoneNumber.trim(),
        personalEmail: profileForm.personalEmail.trim(),
        address: profileForm.address.trim(),
      });
      setProfile(response.profile);
      setProfileForm(profileFormFrom(response.profile));
      if (response.user) updateCurrentUser(response.user);
      setFieldErrors({});
      setEditOpen(false);
      setMessage(response.message ?? "Profile updated successfully.");
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not update your profile.");
    } finally {
      setSaving(false);
    }
  }

  async function changePassword(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (passwords.newPassword !== passwords.confirmPassword) {
      setError("The new password and confirmation do not match.");
      return;
    }
    if (passwords.newPassword.length < 12 || new TextEncoder().encode(passwords.newPassword).length > 72) {
      setError("Choose a password of at least 12 characters and no more than 72 bytes.");
      return;
    }
    if (passwords.currentPassword === passwords.newPassword) {
      setError("Your new password must be different from your current password.");
      return;
    }

    setSaving(true);
    try {
      const response = await managementRequest("post", "/student/change-password", {
        currentPassword: passwords.currentPassword,
        newPassword: passwords.newPassword,
      });
      setPasswords({ currentPassword: "", newPassword: "", confirmPassword: "" });
      setPasswordOpen(false);
      setMessage(response.message ?? "Password changed successfully.");
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not change your password.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="loading-panel" role="status">Loading your profile…</div>;
  }
  if (loadError || !profile) {
    return (
      <section className="account-profile-page">
        <div className="form-message form-message--error" role="alert">
          {loadError || "Your profile could not be displayed."}
        </div>
        <button className="button button--secondary" onClick={loadProfile} type="button">Try again</button>
      </section>
    );
  }

  const studentName = profile.fullName || "Student";
  const department = profile.department?.name;
  const fieldError = (field) => fieldErrors[field] && (
    <span className="account-profile-field-error" id={`profile-${field}-error`} role="alert">
      {fieldErrors[field]}
    </span>
  );
  const fieldProps = (field) => ({
    "aria-describedby": fieldErrors[field] ? `profile-${field}-error` : undefined,
    "aria-invalid": Boolean(fieldErrors[field]),
  });

  return (
    <div className="account-profile-page">
      {message && <div className="form-message form-message--success" role="status">{message}</div>}
      {error && <div className="form-message form-message--error" role="alert">{error}</div>}

      <section aria-label="Student identity" className="account-profile-card">
        <header className="account-profile-hero">
          <div className="account-profile-identity">
            {profile.profilePhotoUrl ? (
              <img alt="" className="account-profile-avatar" src={profile.profilePhotoUrl} />
            ) : (
              <div aria-label={`${studentName} initials`} className="account-profile-avatar account-profile-avatar--initials">
                {initials(studentName)}
              </div>
            )}
            <div className="account-profile-heading">
              <span className="account-profile-eyebrow">STUDENT RECORD</span>
              <h1>{studentName}</h1>
              <p><span className="account-profile-id-label">STUDENT ID</span>{display(profile.studentId)}</p>
              <div aria-label="Student account details" className="account-profile-badges">
                <span><GraduationCap aria-hidden="true" size={14} />Student</span>
                {department && <span>{department}</span>}
                {profile.course && <span>{profile.course}</span>}
                {profile.academicYear != null && <span>Year {profile.academicYear}</span>}
                {profile.section && <span>Section {profile.section}</span>}
              </div>
            </div>
          </div>
          {!editOpen && (
            <button className="account-profile-edit-icon" onClick={beginEdit} type="button">
              <Pencil aria-hidden="true" size={15} /> Edit Profile
            </button>
          )}
        </header>
      </section>

      {editOpen ? (
        <form className="account-profile-edit-form" onSubmit={saveProfile}>
          <section aria-labelledby="personal-information-title" className="account-profile-info-card">
            <div className="account-profile-section-heading">
              <div>
                <span className="account-profile-kicker">YOUR DETAILS</span>
                <h2 id="personal-information-title">Personal Information</h2>
              </div>
            </div>
            <div className="account-profile-form-grid">
              <label className="account-profile-field" htmlFor="profile-full-name">
                Full name <span aria-hidden="true">*</span>
                <input
                  autoComplete="name"
                  id="profile-full-name"
                  maxLength={120}
                  onChange={(event) => updateProfileField("fullName", event.target.value)}
                  aria-required="true"
                  value={profileForm.fullName}
                  {...fieldProps("fullName")}
                />
                {fieldError("fullName")}
              </label>
              <label className="account-profile-field" htmlFor="profile-phone">
                Mobile number
                <input
                  autoComplete="tel"
                  id="profile-phone"
                  maxLength={25}
                  onChange={(event) => updateProfileField("phoneNumber", event.target.value)}
                  type="tel"
                  value={profileForm.phoneNumber}
                  {...fieldProps("phoneNumber")}
                />
                {fieldError("phoneNumber")}
              </label>
              <label className="account-profile-field" htmlFor="profile-personal-email">
                Personal email
                <input
                  autoComplete="email"
                  id="profile-personal-email"
                  inputMode="email"
                  maxLength={254}
                  onChange={(event) => updateProfileField("personalEmail", event.target.value)}
                  type="text"
                  value={profileForm.personalEmail}
                  {...fieldProps("personalEmail")}
                />
                {fieldError("personalEmail")}
              </label>
              <label className="account-profile-field account-profile-field--wide" htmlFor="profile-address">
                Address
                <textarea
                  autoComplete="street-address"
                  id="profile-address"
                  maxLength={500}
                  onChange={(event) => updateProfileField("address", event.target.value)}
                  rows={3}
                  value={profileForm.address}
                  {...fieldProps("address")}
                />
                {fieldError("address")}
              </label>
            </div>
          </section>
          <section aria-labelledby="academic-information-title" className="account-profile-info-card account-profile-academic">
            <div className="account-profile-section-heading account-profile-academic-heading">
              <h2 id="academic-information-title">Academic Information</h2>
              <span className="account-profile-controlled-badge">Institution-Controlled</span>
            </div>
            <p className="account-profile-academic-note">Official academic details are managed by your institution.</p>
            <dl className="account-profile-details">
              <Detail icon={GraduationCap} label="Department" value={department} />
              <Detail icon={BookOpen} label="Course / degree" value={profile.course} />
              <Detail icon={GraduationCap} label="Year of study" value={profile.academicYear} />
              <Detail icon={CalendarDays} label="Admission year" value={profile.admissionYear} />
              <Detail icon={CalendarDays} label="Current semester" value={profile.semester} />
              <Detail icon={GraduationCap} label="Section" value={profile.section} />
            </dl>
          </section>
          <div className="account-profile-form-actions account-profile-save-actions">
            <button className="button button--secondary" disabled={saving} onClick={cancelEdit} type="button">Cancel</button>
            <button className="primary-button" disabled={saving} type="submit">
              <Check aria-hidden="true" size={15} />{saving ? "Saving…" : "Save Changes"}
            </button>
          </div>
        </form>
      ) : (
        <div className="account-profile-info-grid">
          <section aria-labelledby="personal-information-title" className="account-profile-info-card">
            <div className="account-profile-section-heading">
              <div>
                <span className="account-profile-kicker">YOUR DETAILS</span>
                <h2 id="personal-information-title">Personal Information</h2>
              </div>
            </div>
            <dl className="account-profile-details">
              <Detail icon={UserRound} label="Full name" value={profile.fullName} />
              <Detail icon={CalendarDays} label="Date of birth" value={profile.dateOfBirth} />
              <Detail icon={UserRound} label="Gender" value={profile.gender} />
              <Detail icon={Mail} label="Institutional email" value={profile.institutionalEmail} />
              <Detail icon={Mail} label="Personal email" value={profile.personalEmail} />
              <Detail icon={Phone} label="Mobile number" value={profile.phoneNumber} />
              <Detail icon={UserRound} label="Address" value={profile.address} wide />
            </dl>
          </section>
          <section aria-labelledby="academic-information-title" className="account-profile-info-card account-profile-academic">
            <div className="account-profile-section-heading account-profile-academic-heading">
              <h2 id="academic-information-title">Academic Information</h2>
              <span className="account-profile-controlled-badge">Institution-Controlled</span>
            </div>
            <p className="account-profile-academic-note">Official academic details are managed by your institution.</p>
            <dl className="account-profile-details">
              <Detail icon={GraduationCap} label="Department" value={department} />
              <Detail icon={BookOpen} label="Course / degree" value={profile.course} />
              <Detail icon={GraduationCap} label="Year of study" value={profile.academicYear} />
              <Detail icon={CalendarDays} label="Admission year" value={profile.admissionYear} />
              <Detail icon={CalendarDays} label="Current semester" value={profile.semester} />
              <Detail icon={GraduationCap} label="Section" value={profile.section} />
              <Detail icon={CalendarDays} label="Academic batch" value={profile.academicBatch} />
            </dl>
          </section>
        </div>
      )}

      <div className="account-profile-security-grid">
        <section aria-labelledby="account-information-title" className="account-profile-panel">
          <div className="account-profile-panel-heading">
            <span className="account-profile-panel-icon"><ShieldCheck aria-hidden="true" size={18} /></span>
            <div>
              <h2 id="account-information-title">Account Information</h2>
              <p>Details associated with your institutional account</p>
            </div>
          </div>
          <div className="account-profile-created">
            <span>Institutional email</span>
            <strong>{display(profile.institutionalEmail)}</strong>
          </div>
          <div className="account-profile-created">
            <span>Registration number</span>
            <strong>{display(profile.studentId)}</strong>
          </div>
          <div className="account-profile-created">
            <span>Account created</span>
            <strong>{formatDate(profile.accountCreatedAt)}</strong>
          </div>
          <div className="account-profile-created">
            <span>Account status</span>
            <strong>{display(profile.accountStatus)}</strong>
          </div>
          <div className="account-profile-created">
            <span>Last login</span>
            <strong>{profile.lastLoginAt ? formatDate(profile.lastLoginAt) : "Not available"}</strong>
          </div>
        </section>

        <section aria-labelledby="password-security-title" className="account-profile-panel">
          <div className="account-profile-panel-heading">
            <span className="account-profile-panel-icon"><LockKeyhole aria-hidden="true" size={18} /></span>
            <div>
              <h2 id="password-security-title">Password &amp; Security</h2>
              <p>Update your password to keep your account secure</p>
            </div>
          </div>
          {!passwordOpen ? (
            <button
              className="button button--secondary account-profile-action"
              onClick={() => {
                setError("");
                setMessage("");
                setPasswordOpen(true);
              }}
              type="button"
            >
              <LockKeyhole aria-hidden="true" size={15} /> Change Password
            </button>
          ) : (
            <form className="account-profile-form" onSubmit={changePassword}>
              <label htmlFor="current-password">Current password</label>
              <input
                autoComplete="current-password"
                id="current-password"
                onChange={(event) => setPasswords((current) => ({ ...current, currentPassword: event.target.value }))}
                required
                type="password"
                value={passwords.currentPassword}
              />
              <label htmlFor="new-password">New password</label>
              <input
                autoComplete="new-password"
                id="new-password"
                onChange={(event) => setPasswords((current) => ({ ...current, newPassword: event.target.value }))}
                required
                type="password"
                value={passwords.newPassword}
              />
              <label htmlFor="confirm-password">Confirm new password</label>
              <input
                autoComplete="new-password"
                id="confirm-password"
                onChange={(event) => setPasswords((current) => ({ ...current, confirmPassword: event.target.value }))}
                required
                type="password"
                value={passwords.confirmPassword}
              />
              <div className="account-profile-form-actions">
                <button className="button button--secondary" onClick={() => {
                  setPasswords({ currentPassword: "", newPassword: "", confirmPassword: "" });
                  setPasswordOpen(false);
                  setError("");
                }} type="button">Cancel</button>
                <button className="primary-button" disabled={saving} type="submit">
                  <Check aria-hidden="true" size={15} />{saving ? "Updating…" : "Update password"}
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
