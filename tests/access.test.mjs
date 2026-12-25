// Who may see and change what: chapter locks, answer keys, other people's
// pages and other schools.

import assert from "node:assert/strict";
import { after, test } from "node:test";
import { chapter } from "./curriculum.mjs";
import { createSchool, startPortal, visibleText } from "./helpers.mjs";

const portal = await startPortal();
after(() => portal.stop());
const school = await createSchool(portal);
const { cookies, users } = school;

const OPEN = "c5-ct-1"; // unlocked for section 5-A below
const LOCKED = "c5-ct-2";
const OTHER_CLASS = "c6-ct-1";
await school.unlock(OPEN);

test("only a section's own teacher can unlock its chapters", async () => {
  assert.equal((await school.unlock("c5-ct-3")).status, 200);
  assert.equal((await school.unlock("c5-ct-3", { open: false })).status, 200);
  for (const by of [cookies.mehta, cookies.aarav, cookies.superadmin])
    assert.equal((await school.unlock(LOCKED, { by })).status, 403);
  assert.equal((await school.unlock(LOCKED, { by: null })).status, 401);
  assert.equal((await school.unlock(OTHER_CLASS)).status, 400);
});

const PEOPLE = [
  // who, chapter, may open it, what the page says instead
  ["visitor", OPEN, false, "Sign in"],
  ["visitor", LOCKED, false, "Sign in"],
  ["aarav", OPEN, true],
  ["aarav", LOCKED, false, "locked"],
  ["aarav", OTHER_CLASS, false, "This chapter is for Class 6"],
  ["newchild", OPEN, false, "not been placed in a section"],
  ["roy", LOCKED, true],
  ["admin", LOCKED, true],
  ["superadmin", OTHER_CLASS, true],
];

for (const [who, unitId, open, message] of PEOPLE) {
  test(`${who} ${open ? "can" : "cannot"} open ${unitId}`, async () => {
    const c = chapter(unitId);
    const address = `/curriculum/${c.classLevel}/${unitId}`;
    const page = await portal.get(address, cookies[who]);
    const text = visibleText(page.text);
    assert.equal(page.status, 200);
    assert.ok(text.includes(c.outcomes[0]), "the outline is always shown");
    assert.equal(text.includes(c.examples[0].problem), open, "worked example");
    assert.equal(text.includes(c.questions[0].prompt), open, "first question");
    if (message) assert.ok(text.includes(message), `should say "${message}"`);

    const answer = await school.answer(unitId, "q1", 0, cookies[who]);
    if (open) assert.notEqual(answer.status, 403);
    else {
      assert.equal(answer.status, who === "visitor" ? 401 : 403);
      assert.doesNotMatch(answer.text, /correctAnswer|explanation/);
    }
  });
}

test("a chapter page never carries the answers or, for students, the teacher notes", async () => {
  for (const who of ["visitor", "aarav", "newchild"])
    for (const unitId of [OPEN, LOCKED]) {
      const page = await portal.get(`/curriculum/5/${unitId}`, cookies[who]);
      assert.doesNotMatch(
        page.text,
        /answerIndex|"answer\\?":/,
        `${who} ${unitId}`,
      );
      assert.doesNotMatch(
        page.text,
        /Teacher notes|misconceptions/i,
        `${who} ${unitId}`,
      );
    }
});

test("the class page shows which chapters are open, and why others are not", async () => {
  const count = async (address, who, words) =>
    visibleText((await portal.get(address, cookies[who])).text).split(words)
      .length - 1;
  assert.equal(await count("/curriculum/5", "aarav", "Open chapter"), 1);
  assert.equal(
    await count("/curriculum/5", "aarav", "Waiting for teacher"),
    14,
  );
  assert.equal(
    await count("/curriculum/5", "newchild", "Opens once you are placed"),
    15,
  );
  assert.equal(await count("/curriculum/6", "aarav", "Only for Class 6"), 14);
  assert.equal(await count("/curriculum/5", "visitor", "View outline"), 15);
  assert.equal(await count("/curriculum/5", "visitor", "Open chapter"), 0);
});

test("the student dashboard links the open chapter and locks the rest", async () => {
  const page = await portal.get("/dashboard/student", cookies.aarav);
  assert.ok(page.text.includes(`href="/curriculum/5/${OPEN}"`));
  assert.ok(!page.text.includes(`href="/curriculum/5/${LOCKED}"`));
  assert.equal(visibleText(page.text).split("🔒 Locked").length - 1, 14);
});

test("only staff can present a chapter", async () => {
  const address = `/curriculum/5/${OPEN}/present`;
  for (const who of ["roy", "admin", "superadmin"])
    assert.equal((await portal.get(address, cookies[who])).status, 200);
  assert.match((await portal.get(address)).location, /\/login$/);
  assert.match((await portal.get(address, cookies.aarav)).location, /c5-ct-1$/);
});

test("opening someone else's page leads to your own, and sends nothing first", async () => {
  for (const [address, who, home] of [
    ["/dashboard/student", "roy", "/dashboard/teacher"],
    ["/dashboard/teacher", "aarav", "/dashboard/student"],
    ["/admin", "roy", "/dashboard/teacher"],
    ["/admin/users", "aarav", "/dashboard/student"],
    ["/superadmin", "admin", "/admin"],
    ["/superadmin/admins", "aarav", "/dashboard/student"],
    ["/dashboard/teacher", "visitor", "/login"],
    ["/admin/users", "visitor", "/login"],
    ["/superadmin/schools", "visitor", "/login"],
    [`/dashboard/teacher/student/${users.aarav.id}`, "visitor", "/login"],
  ]) {
    const page = await portal.get(address, cookies[who]);
    assert.equal(page.status, 307, address);
    assert.ok(page.location.endsWith(home), `${address} → ${page.location}`);
    const others = ["diya", "kabir", "mehta", "principal"];
    for (const name of others)
      assert.ok(
        !page.text.includes(`${name}@sps.demo`),
        `${address} mentions ${name}`,
      );
  }
});

test("a teacher sees only their own students", async () => {
  const student = (key) => `/dashboard/teacher/student/${users[key].id}`;
  assert.equal((await portal.get(student("aarav"), cookies.roy)).status, 200);
  assert.equal((await portal.get(student("kabir"), cookies.roy)).status, 404);
  const dashboard = visibleText(
    (await portal.get("/dashboard/teacher", cookies.roy)).text,
  );
  assert.match(dashboard, /Aarav Sharma/);
  assert.doesNotMatch(dashboard, /Kabir Khan/);
});

test("management requests are refused for everyone else", async () => {
  const requests = [
    ["get", "/api/admin/users"],
    ["post", "/api/admin/users", { name: "x" }],
    ["post", "/api/admin/sections", { classLevel: 5, name: "Z" }],
    ["patch", `/api/admin/users/${users.aarav.id}`, { password: "hacked123" }],
    ["remove", `/api/admin/users/${users.aarav.id}`],
    ["post", "/api/admin/users/import", { rows: [{}] }],
    ["post", "/api/superadmin/schools", { name: "x", code: "XX" }],
    ["patch", `/api/superadmin/schools/${school.school.id}`, { name: "x" }],
    ["remove", `/api/superadmin/schools/${school.school.id}`],
    ["post", "/api/superadmin/admins", { name: "x" }],
  ];
  for (const [method, address, body] of requests)
    for (const who of [
      "visitor",
      "aarav",
      "roy",
      ...(address.includes("superadmin") ? ["admin"] : []),
    ]) {
      const res =
        method === "get" || method === "remove"
          ? await portal[method](address, cookies[who])
          : await portal[method](address, body, cookies[who]);
      assert.ok(
        [401, 403].includes(res.status),
        `${who} ${method} ${address}: ${res.status}`,
      );
    }
  assert.equal(
    (await portal.signIn("aarav@sps.demo", "Learn@123")).status,
    200,
  );
});

test("unknown addresses give a normal 'not found' page", async () => {
  for (const address of [
    "/curriculum/9",
    "/curriculum/abc",
    "/curriculum/5/nope",
    "/NOSUCH",
  ])
    assert.equal((await portal.get(address)).status, 404, address);
});

test("the server logged no errors", () => {
  assert.doesNotMatch(portal.log(), /error|unhandled/i);
});
