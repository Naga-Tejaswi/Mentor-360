import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "./AuthContext.jsx";

export function RequireAuth({ children, roles }) {
  const { user, isLoading, hasSignedOut } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="auth-loading" role="status">
        Checking your session…
      </div>
    );
  }
  if (!user) {
    if (hasSignedOut) return <Navigate replace to="/" />;
    const loginPath = roles?.length === 1 && roles[0] === "Student"
      ? "/student-login"
      : roles?.length === 1 && roles[0] === "Admin"
        ? "/administrator-login"
        : roles?.length && roles.every((role) =>
            ["Faculty/Mentor", "HOD", "Principal"].includes(role),
          )
          ? "/admin-login"
          : "/";
    return <Navigate replace state={{ from: location }} to={loginPath} />;
  }
  if (roles && !roles.includes(user.role)) {
    return <Navigate replace to="/forbidden" />;
  }
  return children;
}

export function GuestOnly({ children }) {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return (
      <div className="auth-loading" role="status">
        Checking your session…
      </div>
    );
  }
  if (user) {
    return <Navigate replace to="/" />;
  }
  return children;
}
