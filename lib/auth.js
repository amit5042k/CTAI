import crypto from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { cookies, headers } from "next/headers";
import { findUserById } from "./db";
import { SESSION_SECRET } from "./secret";

const SECRET = new TextEncoder().encode(SESSION_SECRET);
const COOKIE_NAME = "ctai_token";
const SEVEN_DAYS = 60 * 60 * 24 * 7;

// Fingerprint of the user's password hash. Stored in the session so that
// changing or resetting a password signs out every existing session.
export function passwordVersion(user) {
  return crypto
    .createHash("sha256")
    .update(String(user?.passwordHash || ""))
    .digest("base64url")
    .slice(0, 16);
}

// Issue a session cookie for a full (DB) user row.
export async function startSession(user) {
  const token = await signSession({
    uid: user.id,
    role: user.role,
    pv: passwordVersion(user),
  });
  await setSessionCookie(token);
}

export async function signSession(payload) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(SECRET);
}

export async function verifySession(token) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, SECRET);
    return payload;
  } catch {
    return null;
  }
}

export async function setSessionCookie(token) {
  const jar = await cookies();
  jar.set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: SEVEN_DAYS,
    secure: await isHttps(),
  });
}

// Mark the cookie Secure when the site is reached over HTTPS. A Secure
// cookie set on a plain-HTTP site is silently dropped by the browser, so
// sign-in would appear to do nothing until SSL is switched on.
//
// The browser's Origin header is checked as well as the proxy's: Next.js
// fills in x-forwarded-proto itself ("http") when the hosting proxy does
// not send it, so on its own it cannot tell that the site is on HTTPS.
async function isHttps() {
  const h = await headers();
  const proto = (h.get("x-forwarded-proto") || "").split(",")[0].trim();
  const page = h.get("origin") || h.get("referer") || "";
  return proto === "https" || page.startsWith("https:");
}

export async function clearSessionCookie() {
  const jar = await cookies();
  jar.delete(COOKIE_NAME);
}

export async function getCurrentUser() {
  const token = (await cookies()).get(COOKIE_NAME)?.value;
  const session = await verifySession(token);
  if (!session?.uid) return null;
  const user = findUserById(session.uid);
  if (!user) return null;
  if (session.pv !== passwordVersion(user)) return null;
  const {
    passwordHash,
    twoFactorSecret,
    pendingTwoFactorSecret,
    ...safe
  } = user;
  return safe;
}

export const SESSION_COOKIE = COOKIE_NAME;
