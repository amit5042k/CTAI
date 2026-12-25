// Signing in and out, wrong passwords, two-step codes, session cookies.

import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, test } from "node:test";
import { createSchool, startPortal } from "./helpers.mjs";

const portal = await startPortal();
after(() => portal.stop());
const school = await createSchool(portal);
const { cookies, users, owner } = school;

const from = (address) => ({ "X-Forwarded-For": address });
const isSignedIn = async (cookie) =>
  !!(await portal.get("/api/me", cookie)).json?.user;

test("a class mistyping its passwords does not lock out the school", async () => {
  // A school usually has one public address for everybody.
  for (let i = 0; i < 120; i += 20) {
    const tries = await Promise.all(
      Array.from({ length: 20 }, (_, k) =>
        portal.signIn(`pupil${i + k}@sps.demo`, "wrong", from("203.0.113.7")),
      ),
    );
    assert.ok(tries.every((t) => t.status === 401));
  }
  const pupil = await portal.signIn(
    "diya@sps.demo",
    "Learn@123",
    from("203.0.113.7"),
  );
  assert.equal(pupil.status, 200);
});

test("one address trying hundreds of accounts is paused, others are not", async () => {
  let failures = 0;
  let paused = false;
  while (!paused && failures < 400) {
    const tries = await Promise.all(
      Array.from({ length: 20 }, (_, k) =>
        portal.signIn(
          `guess${failures + k}@x.demo`,
          "wrong",
          from("198.18.0.9"),
        ),
      ),
    );
    failures += 20;
    paused = tries.some((t) => t.status === 429);
  }
  assert.ok(paused, "never paused");
  assert.equal(
    (await portal.signIn("diya@sps.demo", "Learn@123", from("198.18.0.10")))
      .status,
    200,
  );
});

test("8 wrong passwords pause an account; the admin's new password works at once", async () => {
  for (let i = 0; i < 8; i++)
    assert.equal(
      (await portal.signIn("diya@sps.demo", `wrong${i}`)).status,
      401,
    );
  assert.equal((await portal.signIn("diya@sps.demo", "Learn@123")).status, 429);
  assert.equal(
    (await portal.signIn(" Diya@SPS.demo ", "Learn@123")).status,
    429,
  );
  assert.equal(
    (await portal.signIn("aarav@sps.demo", "Learn@123")).status,
    200,
  );

  await portal.patch(
    `/api/admin/users/${users.diya.id}`,
    { password: "Fresh@123" },
    cookies.admin,
  );
  assert.equal((await portal.signIn("diya@sps.demo", "Fresh@123")).status, 200);
  assert.equal((await portal.signIn("diya@sps.demo", "Learn@123")).status, 401);
  assert.equal(
    await isSignedIn(cookies.diya),
    false,
    "the old session must end",
  );
});

test("the superadmin's reset frees a paused school admin", async () => {
  const { admins } = (
    await portal.get("/api/superadmin/admins", cookies.superadmin)
  ).json;
  for (let i = 0; i < 9; i++)
    await portal.signIn("principal@sps.demo", "wrong");
  assert.equal(
    (await portal.signIn("principal@sps.demo", "Admin@1234")).status,
    429,
  );
  await portal.patch(
    `/api/superadmin/admins/${admins[0].id}`,
    { password: "Fresh@12345" },
    cookies.superadmin,
  );
  assert.equal(
    (await portal.signIn("principal@sps.demo", "Fresh@12345")).status,
    200,
  );
});

test("changing your own password signs your other devices out", async () => {
  const here = (await portal.signIn("aarav@sps.demo", "Learn@123")).cookie;
  const change = (currentPassword) =>
    portal.post(
      "/api/auth/change-password",
      { currentPassword, newPassword: "Other@123" },
      here,
    );
  assert.equal((await change("not it")).status, 401);
  const changed = await change("Learn@123");
  assert.equal(changed.status, 200);
  assert.equal(await isSignedIn(changed.cookie), true);
  assert.equal(await isSignedIn(cookies.aarav), false);
});

test("the sign-in cookie is limited to HTTPS exactly when the site uses HTTPS", async () => {
  for (const [site, headers, secure] of [
    [
      "plain http in the school network",
      { Origin: "http://192.168.1.5:3000" },
      false,
    ],
    ["https, and the web host says so", { "X-Forwarded-Proto": "https" }, true],
    [
      "https, but the web host does not say so",
      { Origin: "https://school.example" },
      true,
    ],
    [
      "https, known only from the page before",
      { Referer: "https://school.example/login" },
      true,
    ],
    ["nothing known", {}, false],
  ]) {
    const { setCookie } = await portal.signIn(
      "kabir@sps.demo",
      "Learn@123",
      headers,
    );
    assert.equal(/;\s*secure/i.test(setCookie), secure, site);
    assert.match(setCookie, /httponly/i, site);
    assert.match(setCookie, /samesite=lax/i, site);
  }
});

test("signing out removes the cookie", async () => {
  const { setCookie } = await portal.post(
    "/api/auth/logout",
    {},
    cookies.kabir,
  );
  assert.match(setCookie, /^ctai_token=;/);
});

test("each school has its own sign-in page", async () => {
  assert.match((await portal.get("/SPS-DEL")).text, /Sunrise Public School/);
  assert.equal((await portal.get("/sps-del")).status, 200);
  await portal.post(
    "/api/superadmin/schools",
    { name: "Hill School", code: "HILL" },
    cookies.superadmin,
  );
  const at = (schoolCode, email, password) =>
    portal.post("/api/auth/login", { email, password, schoolCode });
  assert.equal((await at("SPS-DEL", "roy@sps.demo", "Teach@123")).status, 200);
  assert.equal((await at("HILL", "roy@sps.demo", "Teach@123")).status, 403);
  assert.equal((await at("SPS-DEL", owner.email, owner.password)).status, 403);
});

test("nobody can create a second superadmin", async () => {
  const again = { name: "x", email: "x@x.demo", password: "Abcdefg@1" };
  assert.equal((await portal.post("/api/auth/register", again)).status, 403);
});

// The 6-digit code an authenticator app would show now (RFC 6238).
function currentCode(secret) {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...secret]
    .map((l) => letters.indexOf(l).toString(2).padStart(5, "0"))
    .join("");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const time = Buffer.alloc(8);
  time.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const hash = crypto.createHmac("sha1", key).update(time).digest();
  const value = hash.readUInt32BE(hash[19] & 15) & 0x7fffffff;
  return String(value % 1e6).padStart(6, "0");
}

test("two-step sign-in", async () => {
  const as = cookies.superadmin;
  const setup = (await portal.post("/api/auth/2fa/setup", {}, as)).json;
  assert.match(setup.qrDataUrl, /^data:image\/png/);
  const enable = (code) => portal.post("/api/auth/2fa/enable", { code }, as);
  assert.equal((await enable("000000")).status, 400);
  assert.equal((await enable(currentCode(setup.secret))).status, 200);

  const first = await portal.signIn(owner.email, owner.password);
  assert.equal(first.json.needs2FA, true);
  assert.equal(first.cookie, null, "the password alone must not sign in");
  const { challenge } = first.json;
  assert.equal(await isSignedIn(`ctai_token=${challenge}`), false);

  const verify = (code) =>
    portal.post("/api/auth/2fa/verify", { challenge, code });
  const second = await verify(currentCode(setup.secret));
  assert.equal(second.status, 200);
  assert.equal(await isSignedIn(second.cookie), true);
  for (let i = 0; i < 6; i++) await verify("000001");
  assert.equal(
    (await verify(currentCode(setup.secret))).status,
    429,
    "6 wrong codes pause it",
  );
  assert.equal(
    (await portal.post("/api/auth/2fa/setup", {}, cookies.roy)).status,
    403,
  );
});
