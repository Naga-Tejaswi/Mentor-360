import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  getCsrfToken,
  getCurrentUser,
  login as loginRequest,
  logout as logoutRequest,
} from "../api.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [hasSignedOut, setHasSignedOut] = useState(false);

  useEffect(() => {
    let active = true;

    async function restoreSession() {
      try {
        await getCsrfToken();
        const currentUser = await getCurrentUser();
        if (active) setUser(currentUser);
      } catch (error) {
        if (active && error.response?.status !== 401) {
          console.error("Unable to restore the sign-in session.", error);
        }
      } finally {
        if (active) setIsLoading(false);
      }
    }

    restoreSession();
    return () => {
      active = false;
    };
  }, []);

  const signIn = useCallback(async (credentials, flow) => {
    await getCsrfToken();
    const signedInUser = flow
      ? await loginRequest(credentials, flow)
      : await loginRequest(credentials);
    setHasSignedOut(false);
    setUser(signedInUser);
    return signedInUser;
  }, []);

  const signOut = useCallback(async () => {
    try {
      await logoutRequest();
      setHasSignedOut(true);
      navigate("/", { replace: true });
      setUser(null);
    } catch (error) {
      if (error.response?.status === 401) {
        setHasSignedOut(true);
        navigate("/", { replace: true });
        setUser(null);
        return;
      }
      throw error;
    }
  }, [navigate]);

  const updateCurrentUser = useCallback((updates) => {
    setUser((current) => current ? { ...current, ...updates } : current);
  }, []);

  const value = useMemo(
    () => ({ user, isLoading, hasSignedOut, signIn, signOut, updateCurrentUser }),
    [user, isLoading, hasSignedOut, signIn, signOut, updateCurrentUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside an AuthProvider.");
  }
  return context;
}

export function landingPathForRole(role) {
  return {
    Admin: "/admin/dashboard",
    Principal: "/principal/dashboard",
    HOD: "/hod/dashboard",
    "Faculty/Mentor": "/mentor/dashboard",
    Student: "/student/dashboard",
  }[role] ?? "/forbidden";
}
