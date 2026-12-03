import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { normalizeRole } from "./rbac.js";

export function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) {
    throw new Error("JWT_SECRET must contain at least 32 characters.");
  }
  return secret;
}

export function getSessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api",
    maxAge: 15 * 60 * 1000,
  };
}

export function signAccessToken(user) {
  return jwt.sign(
    { ver: user.tokenVersion ?? 0 },
    getJwtSecret(),
    {
      algorithm: "HS256",
      subject: user._id.toString(),
      issuer: "mentor-support-api",
      audience: "mentor-support-client",
      expiresIn: "15m",
    },
  );
}

export async function requireAuth(request, response, next) {
  const token = request.cookies?.mentor_session;
  if (!token) {
    response.status(401).json({ status: "error", message: "Please sign in to continue." });
    return;
  }

  let payload;
  const secret = getJwtSecret();
  try {
    payload = jwt.verify(token, secret, {
      algorithms: ["HS256"],
      issuer: "mentor-support-api",
      audience: "mentor-support-client",
    });
  } catch {
    response.status(401).json({ status: "error", message: "Your session has expired. Please sign in again." });
    return;
  }

  if (typeof payload === "string" || !payload.sub || !Number.isInteger(payload.ver)) {
    response.status(401).json({ status: "error", message: "Your session is invalid. Please sign in again." });
    return;
  }

  const user = await User.findById(payload.sub).select("+tokenVersion");
  if (!user || user.status !== "active" || user.tokenVersion !== payload.ver) {
    response.clearCookie("mentor_session", getSessionCookieOptions());
    response.status(401).json({ status: "error", message: "Your session is no longer active. Please sign in again." });
    return;
  }

  request.authUser = user;
  next();
}

export function requireRole(...roles) {
  return (request, response, next) => {
    if (!request.authUser) {
      response.status(401).json({ status: "error", message: "Please sign in to continue." });
      return;
    }
    const allowedRoles = roles.map(normalizeRole);
    if (!allowedRoles.includes(normalizeRole(request.authUser.role))) {
      response.status(403).json({ status: "error", message: "You do not have permission to access this resource." });
      return;
    }
    next();
  };
}
