// Progress, accounts, CSV import, separate schools, logos, and whether
// everything is still there after a restart.

import assert from "node:assert/strict";
import { after, test } from "node:test";
import { chapter, rightAnswer, wrongAnswer } from "./curriculum.mjs";
import { createSchool, startPortal, visibleText } from "./helpers.mjs";

let portal = await startPortal();
after(() => portal.stop());
const school = await createSchool(portal);
const { cookies, users, class5, class6 } = school;
await school.unlock("c5-ct-1");
await school.unlock("c5-ct-3");

// "… Aarav Sharma Class 5-A 0 1 / 15 7% …" on the teacher's dashboard
async function dashboardRow(name, teacher) {
  const text = visibleText(
    (await portal.get("/dashboard/teacher", teacher)).text,
  );
  assert.ok(text.includes(name), `${name} is not on the dashboard`);
  return text.slice(text.indexOf(name), text.indexOf(name) + 60);
}

test("progress: in progress from the first answer, completed when all are right", async () => {
  const { questions } = chapter("c5-ct-1");
  const answer = async (q, response) =>
    (await school.answer("c5-ct-1", q.id, response, cookies.aarav)).json;
  for (const [i, q] of questions.entries()) {
    const wrong = await answer(q, wrongAnswer(q));
    assert.equal(wrong.correct, false);
    assert.equal(wrong.progress.status, "in_progress");
    const right = await answer(q, rightAnswer(q));
    assert.equal(right.correct, true);
    const last = i === questions.length - 1;
    assert.equal(
      right.progress.status,
      last ? "completed" : "in_progress",
      `after question ${i + 1}`,
    );
  }
  const later = await answer(questions[1], wrongAnswer(questions[1]));
  assert.equal(
    later.progress.status,
    "completed",
    "a later mistake undoes nothing",
  );
});

test("the teacher sees it, in Indian time, and the page carries no answers", async () => {
  assert.match(await dashboardRow("Aarav Sharma", cookies.roy), /1 \/ 15/);
  const dashboard = await portal.get("/dashboard/teacher", cookies.roy);
  assert.doesNotMatch(dashboard.text, /answerIndex|explanation|lessonPlan/);
  assert.ok(
    dashboard.text.length < 60_000,
    `the page is ${dashboard.text.length} characters long`,
  );

  const student = await portal.get(
    `/dashboard/teacher/student/${users.aarav.id}`,
    cookies.roy,
  );
  const today = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format();
  assert.ok(visibleText(student.text).includes(today), `should show ${today}`);
});

test("a student who moves up starts at zero, and gets the old progress back on return", async () => {
  const move = (classLevel, sectionId) =>
    portal.patch(
      `/api/admin/users/${users.aarav.id}`,
      { classLevel, sectionId },
      cookies.admin,
    );
  assert.equal((await move(6, class6.id)).status, 200);
  assert.match(await dashboardRow("Aarav Sharma", cookies.mehta), /0 \/ 14/);
  assert.equal(
    (await school.answer("c5-ct-1", "q1", "1", cookies.aarav)).status,
    403,
  );
  assert.equal(
    (await move(5, class6.id)).status,
    400,
    "a section of another class",
  );
  assert.equal((await move(5, class5.id)).status, 200);
  assert.match(await dashboardRow("Aarav Sharma", cookies.roy), /1 \/ 15/);
});

test("incomplete or wrong account details are refused", async () => {
  const good = {
    name: "New Person",
    email: "new@x.demo",
    password: "abcdef",
    role: "teacher",
  };
  for (const [what, change, status = 400] of [
    ["blank name", { name: "   " }],
    ["blank email", { email: " " }],
    ["not an email", { email: "abc" }],
    ["short password", { password: "abc" }],
    ["email already used", { email: "ROY@sps.demo" }, 409],
    ["role admin", { role: "admin", password: "abcdefgh" }],
    ["role superadmin", { role: "superadmin", password: "abcdefgh" }],
    ["class 9", { role: "student", classLevel: 9 }],
    [
      "section of another class",
      { role: "student", classLevel: 5, sectionId: class6.id },
    ],
  ]) {
    const res = await portal.post(
      "/api/admin/users",
      { ...good, ...change },
      cookies.admin,
    );
    assert.equal(res.status, status, `${what}: ${res.text}`);
  }
  const rename = (name) =>
    portal.patch(`/api/admin/users/${users.roy.id}`, { name }, cookies.admin);
  assert.equal((await rename("  ")).status, 400);
  assert.equal((await rename("  Ms. A. Roy ")).json.user.name, "Ms. A. Roy");
});

test("password hashes never leave the server", async () => {
  const list = await portal.get("/api/admin/users", cookies.admin);
  assert.match(list.text, /aarav@sps\.demo/);
  assert.doesNotMatch(list.text, /passwordHash|twoFactorSecret|\$2[aby]\$/);
});

test("CSV import checks every row, adds the good ones and never adds anyone twice", async () => {
  const send = (rows, options = {}) =>
    portal.post("/api/admin/users/import", { rows, ...options }, cookies.admin);
  for (const broken of [[], [null], ["text"], "no list"])
    assert.equal((await send(broken)).status, 400);

  const rows = [
    { name: "Isha Rao", class: "6", section: "A" },
    { name: "Om Das", class: "6-A" },
    { name: "Zoya Ali", class: "Class 6 A" },
    { name: "Ved Jain", class: "VI", section: "6-A" },
    {
      name: "Has Mail",
      class: "5",
      section: "a",
      email: "Has@Mail.demo",
      password: "secret1",
    },
    { name: "New Section", class: "7", section: "C" },
    { name: "Wrong Class", class: "Nursery", section: "A" },
    { name: "", class: "6", section: "A" },
    { name: "Same Mail", class: "5", section: "A", email: "has@mail.demo" },
  ];
  const problems = async (res) =>
    (await res).json.results.map((r) => r.errors.length > 0);
  assert.deepEqual(await problems(send(rows)), [
    false,
    false,
    false,
    false,
    false,
    true,
    true,
    true,
    true,
  ]);
  const before = (await portal.get("/api/admin/users", cookies.admin)).json
    .users.length;

  const real = { dryRun: false, createSections: true };
  const added = (await send(rows, real)).json.results.filter((r) => r.created);
  assert.deepEqual(
    added.map((r) => r.name),
    ["Isha Rao", "Om Das", "Zoya Ali", "Ved Jain", "Has Mail", "New Section"],
  );
  assert.match(added[0].email, /^isha\.rao@sps-del\.ctai$/);
  assert.equal(
    (await portal.signIn(added[0].email, added[0].password)).status,
    200,
  );

  const again = (await send(rows, real)).json.results.filter((r) => r.created);
  assert.equal(again.length, 0, "the same sheet twice");
  const after = (await portal.get("/api/admin/users", cookies.admin)).json.users
    .length;
  assert.equal(after, before + 6);
});

test("one school cannot see or change another", async () => {
  const hill = (
    await portal.post(
      "/api/superadmin/schools",
      { name: "Hill School", code: "HILL" },
      cookies.superadmin,
    )
  ).json.school;
  await portal.post(
    "/api/superadmin/admins",
    {
      name: "Hill Admin",
      email: "hill@hill.demo",
      password: "Admin@1234",
      schoolId: hill.id,
    },
    cookies.superadmin,
  );
  const other = (await portal.signIn("hill@hill.demo", "Admin@1234")).cookie;
  assert.doesNotMatch(
    (await portal.get("/api/admin/users", other)).text,
    /sps\.demo/,
  );
  for (const res of [
    await portal.patch(
      `/api/admin/users/${users.diya.id}`,
      { name: "z" },
      other,
    ),
    await portal.remove(`/api/admin/users/${users.diya.id}`, other),
    await portal.patch(
      `/api/admin/sections/${class5.id}`,
      { name: "Z" },
      other,
    ),
    await portal.remove(`/api/admin/sections/${class5.id}`, other),
    await school.unlock("c5-ct-2", { by: other }),
  ])
    assert.ok([403, 404].includes(res.status), String(res.status));
  const intruder = {
    name: "A",
    email: "a@x.demo",
    password: "abcdef",
    role: "student",
    classLevel: 5,
    sectionId: class5.id,
  };
  assert.equal(
    (await portal.post("/api/admin/users", intruder, other)).status,
    400,
  );
});

test("a school code cannot clash with another school or a page of the portal", async () => {
  for (const code of [
    "hill",
    "admin",
    "login",
    "api",
    "curriculum",
    "dashboard",
    "superadmin",
    "register",
    "two words",
    "a/b",
  ]) {
    const res = await portal.post(
      "/api/superadmin/schools",
      { name: "X", code },
      cookies.superadmin,
    );
    assert.ok([400, 409].includes(res.status), `${code}: ${res.status}`);
  }
});

test("school logos: shown, limited in type and size, and unable to run code", async () => {
  const address = `/api/superadmin/schools/${school.school.id}/logo`;
  const shown = `/api/schools/${school.school.id}/logo`;
  const upload = (content, type) => {
    const form = new FormData();
    form.append("logo", new Blob([content], { type }), "logo");
    return portal.post(address, form, cookies.superadmin);
  };
  assert.equal(
    (
      await upload(
        "<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>",
        "image/svg+xml",
      )
    ).status,
    200,
  );
  const logo = await portal.get(shown);
  assert.equal(logo.headers.get("content-type"), "image/svg+xml");
  assert.match(
    logo.headers.get("content-security-policy") || "",
    /default-src 'none'|sandbox/,
  );
  assert.ok((await portal.get("/SPS-DEL")).text.includes(shown));
  assert.equal((await upload("<html>", "text/html")).status, 400);
  assert.equal(
    (await upload(new Uint8Array(1_100_000), "image/png")).status,
    400,
  );
  assert.equal((await portal.remove(address, cookies.superadmin)).status, 200);
  assert.equal((await portal.get(shown)).status, 404);
});

test("the image resizer, which the portal does not use, stays switched off", async () => {
  assert.equal(
    (await portal.get("/_next/image?url=%2Fx.png&w=640&q=75")).status,
    404,
  );
});

test("deleting a section keeps its students; deleting a person ends their session", async () => {
  assert.equal(
    (await portal.remove(`/api/admin/sections/${class6.id}`, cookies.admin))
      .status,
    200,
  );
  const { users: left } = (await portal.get("/api/admin/users", cookies.admin))
    .json;
  assert.equal(left.find((u) => u.id === users.kabir.id).sectionId, null);
  assert.equal(
    (await portal.remove(`/api/admin/users/${users.kabir.id}`, cookies.admin))
      .status,
    200,
  );
  assert.equal(
    (await portal.get("/api/me", cookies.kabir)).json?.user ?? null,
    null,
  );
});

test("after a restart everything is still there, and people stay signed in", async () => {
  const everything = async () =>
    (await portal.get("/api/admin/users", cookies.admin)).text;
  const before = await everything();
  assert.doesNotMatch(portal.log(), /error|unhandled/i);
  await portal.stop();
  portal = await startPortal({ folder: portal.folder });
  assert.equal(await everything(), before);
  assert.match(await dashboardRow("Aarav Sharma", cookies.roy), /1 \/ 15/);
});
