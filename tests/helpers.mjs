// Shared by all checks: starts the built portal on a free port with an empty
// database, talks to it the way a browser does, and sets up a small school.

import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("..", import.meta.url));

// A new empty folder, removed again when the checks end.
export function tempFolder() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "ctai-"));
  process.on("exit", () => {
    try {
      fs.rmSync(folder, { recursive: true, force: true });
    } catch {
      // files of another user (Docker check); the system clears them later
    }
  });
  return folder;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.on("error", reject);
    probe.listen(0, () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

// The settings of whoever runs the checks must not leak into the portal
// under test, least of all their real database.
export function cleanEnv(settings = {}) {
  const env = { ...process.env };
  for (const name of ["NODE_ENV", "JWT_SECRET", "CTAI_DATA_DIR", "PORT"])
    delete env[name];
  return { ...env, ...settings };
}

export async function waitUntil(condition, what, seconds = 40) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    if (await condition().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Gave up waiting ${seconds} s for ${what}`);
}

// Starts server.js, exactly as the web host does.
export async function startPortal({
  folder = tempFolder(),
  root = ROOT,
  waitForSite = true,
} = {}) {
  if (waitForSite && !fs.existsSync(path.join(root, ".next", "BUILD_ID")))
    throw new Error("Build the portal first: npm run build");
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(root, "server.js")], {
    cwd: os.tmpdir(), // must not matter where it is started from
    env: cleanEnv({ PORT: String(port), CTAI_DATA_DIR: folder }),
  });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));

  const url = `http://localhost:${port}`;
  const send = (method) => (address, body, cookie, headers) =>
    request(url + address, { method, body, cookie, headers });
  const portal = {
    url,
    folder,
    log: () => log,
    get: (address, cookie, headers) =>
      request(url + address, { method: "GET", cookie, headers }),
    post: send("POST"),
    patch: send("PATCH"),
    remove: (address, cookie) =>
      request(url + address, { method: "DELETE", cookie }),
    signIn: (email, password, headers) =>
      portal.post("/api/auth/login", { email, password }, null, headers),
    stop: () =>
      new Promise((resolve) => {
        if (child.exitCode !== null) return resolve();
        child.on("exit", resolve);
        child.kill("SIGTERM");
      }),
  };
  try {
    await waitUntil(async () => {
      const status = (await fetch(url + "/login")).status;
      return waitForSite ? status === 200 : status > 0;
    }, "the portal to start");
  } catch (e) {
    await portal.stop();
    throw new Error(`${e.message}\n${log}`);
  }
  return portal;
}

async function request(address, { method, body, cookie, headers = {} }) {
  const isForm = body instanceof FormData;
  const hasBody = body !== undefined && body !== null;
  const res = await fetch(address, {
    method,
    redirect: "manual",
    headers: {
      ...(hasBody && !isForm ? { "Content-Type": "application/json" } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    body: !hasBody
      ? undefined
      : isForm || typeof body === "string"
        ? body
        : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // a page, not data
  }
  const setCookie = res.headers.get("set-cookie") || "";
  return {
    status: res.status,
    text,
    json,
    setCookie,
    cookie: setCookie.split(";")[0] || null,
    location: res.headers.get("location"),
    headers: res.headers,
  };
}

// What a reader sees on a page: no scripts, tags or React markers.
export function visibleText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/g, " ")
    .replace(/<!-- -->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

// One school with an admin, two teachers, two sections and four students.
// `cookies` holds a signed-in session for each person.
export async function createSchool(portal) {
  const must = (res) => {
    if (res.status !== 200)
      throw new Error(`Set-up failed: ${res.status} ${res.text}`);
    return res;
  };
  const owner = { email: "owner@portal.demo", password: "Demo@12345" };
  const superadmin = must(
    await portal.post("/api/auth/register", { name: "Owner", ...owner }),
  ).cookie;
  const school = must(
    await portal.post(
      "/api/superadmin/schools",
      { name: "Sunrise Public School", code: "SPS-DEL" },
      superadmin,
    ),
  ).json.school;
  must(
    await portal.post(
      "/api/superadmin/admins",
      {
        name: "Mrs. Kapoor",
        email: "principal@sps.demo",
        password: "Admin@1234",
        schoolId: school.id,
      },
      superadmin,
    ),
  );
  const session = async (email, password) =>
    must(await portal.signIn(email, password)).cookie;
  const admin = await session("principal@sps.demo", "Admin@1234");
  const enrol = async (person) =>
    must(await portal.post("/api/admin/users", person, admin)).json.user;
  const section = async (classLevel, classTeacherId) =>
    must(
      await portal.post(
        "/api/admin/sections",
        { classLevel, name: "A", classTeacherId },
        admin,
      ),
    ).json.section;

  const users = {};
  for (const [key, name] of [
    ["roy", "Ms. Roy"],
    ["mehta", "Mr. Mehta"],
  ])
    users[key] = await enrol({
      name,
      email: `${key}@sps.demo`,
      password: "Teach@123",
      role: "teacher",
    });
  const class5 = await section(5, users.roy.id);
  const class6 = await section(6, users.mehta.id);
  for (const [key, name, classLevel, sectionId] of [
    ["aarav", "Aarav Sharma", 5, class5.id],
    ["diya", "Diya Patel", 5, class5.id],
    ["kabir", "Kabir Khan", 6, class6.id],
    ["newchild", "New Child", 5, undefined], // not in a section yet
  ])
    users[key] = await enrol({
      name,
      email: `${key}@sps.demo`,
      password: "Learn@123",
      role: "student",
      classLevel,
      sectionId,
    });

  const cookies = { visitor: null, superadmin, admin };
  for (const key of ["roy", "mehta"])
    cookies[key] = await session(`${key}@sps.demo`, "Teach@123");
  for (const key of ["aarav", "diya", "kabir", "newchild"])
    cookies[key] = await session(`${key}@sps.demo`, "Learn@123");

  return {
    owner,
    school,
    users,
    cookies,
    class5,
    class6,
    unlock: (
      unitId,
      { section = class5, by = cookies.roy, open = true } = {},
    ) =>
      portal.post(
        "/api/teacher/unlocks",
        { sectionId: section.id, unitId, unlocked: open },
        by,
      ),
    answer: (unitId, exerciseId, response, cookie) =>
      portal.post(
        "/api/exercises/check",
        { unitId, exerciseId, response },
        cookie,
      ),
  };
}
