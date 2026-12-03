import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const cookieName = "mentor_csrf";

function secret() {
  const value = process.env.CSRF_SECRET || process.env.JWT_SECRET;
  if (!value || Buffer.byteLength(value) < 32) {
    throw new Error("CSRF_SECRET must contain at least 32 characters.");
  }
  return value;
}

function signature(token) {
  return createHmac("sha256", secret()).update(token).digest("hex");
}

function isValidCookie(value) {
  if (typeof value !== "string") return null;
  const [token, providedSignature] = value.split(".");
  if (!token || !providedSignature) return null;
  const expected = Buffer.from(signature(token));
  const provided = Buffer.from(providedSignature);
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
    return null;
  }
  return token;
}

export function issueCsrfToken(request, response) {
  const existing = isValidCookie(request.cookies?.[cookieName]);
  const token = existing || randomBytes(32).toString("hex");
  response.cookie(cookieName, `${token}.${signature(token)}`, {
    httpOnly: false,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
  });
  response.json({ csrfToken: token });
}

export function requireCsrf(request, response, next) {
  const cookieToken = isValidCookie(request.cookies?.[cookieName]);
  const headerToken = request.get("x-csrf-token");
  if (!cookieToken || typeof headerToken !== "string") {
    response.status(403).json({ status: "error", message: "Security token missing. Refresh the page and try again." });
    return;
  }
  const expected = Buffer.from(cookieToken);
  const provided = Buffer.from(headerToken);
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
    response.status(403).json({ status: "error", message: "Security token invalid. Refresh the page and try again." });
    return;
  }
  next();
}
