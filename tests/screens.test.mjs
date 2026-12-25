// The main job of every role, done with real clicks, and the layout of every
// page on a phone.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { openBrowser, visit } from "./browser.mjs";
import { chapters } from "./curriculum.mjs";
import { createSchool, startPortal, tempFolder } from "./helpers.mjs";

const portal = await startPortal();
const browser = await openBrowser(portal);
after(async () => {
  await browser.close();
  await portal.stop();
});
const school = await createSchool(portal);
const { cookies, users } = school;
await school.unlock("c5-ct-1");
await school.unlock("c5-ct-2");

test("home page and sign-in: a teacher signs in at the school's own page", async () => {
  const page = await browser.pageFor(null);
  await visit(page, "/");
  await page.getByText("80 chapters").waitFor();
  await visit(page, "/SPS-DEL");
  await page.getByText("Sunrise Public School").first().waitFor();
  await page.getByLabel("Email").fill("roy@sps.demo");
  await page.getByLabel("Password").fill("wrong password");
  await page.locator('button[type="submit"]').click();
  await page.getByText("Invalid email or password").waitFor();
  await page.getByLabel("Password").fill("Teach@123");
  await page.locator('button[type="submit"]').click();
  await page.waitForURL("**/dashboard/teacher");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/dashboard"));
  browser.assertNoErrors();
});

test("student on a phone: opens a chapter, is marked at once, sees progress", async () => {
  const chapter = chapters.find((c) => c.id === "c5-ct-1");
  const typed = chapter.questions[0];
  const choice = chapter.questions[1];
  assert.equal(typed.type, "short");
  assert.equal(choice.type, "mcq");
  const page = await browser.pageFor(cookies.aarav, {
    width: 360,
    height: 740,
    phone: true,
  });
  await visit(page, "/dashboard/student");
  await page.locator('a[href="/curriculum/5/c5-ct-1"]').first().click();
  await page.waitForURL("**/c5-ct-1");
  await page.getByText(typed.prompt).waitFor();
  await page.getByPlaceholder("Type your answer").fill(`${typed.answer} km`);
  await page.getByRole("button", { name: "Check" }).click();
  await page.getByText("✓ Correct!").waitFor();
  await page.getByRole("button", { name: /Next/ }).click();
  const wrong = choice.options[(choice.answerIndex + 1) % 4];
  await page.getByRole("button", { name: wrong }).click();
  await page.getByText("✗ Not quite.").waitFor();
  await visit(page, "/dashboard/student");
  await page.getByText("In progress").first().waitFor();
  browser.assertNoErrors();
});

test("student: a lost connection is not shown as a wrong answer", async () => {
  const page = await browser.pageFor(cookies.diya);
  await visit(page, "/curriculum/5/c5-ct-1");
  await page.route("**/api/exercises/check", (route) => route.abort());
  await page.getByPlaceholder("Type your answer").fill("83");
  await page.getByRole("button", { name: "Check" }).click();
  await page.getByText("Could not reach the server").waitFor();
  assert.equal(await page.getByText("Not quite").count(), 0);
});

test("teacher: unlocks a chapter, presents it, and is told when something fails", async () => {
  const messages = [];
  const page = await browser.pageFor(cookies.roy, {
    onMessage: (m) => messages.push(m),
  });
  const row = (name) => page.locator("li", { hasText: name }).first();
  await visit(page, "/dashboard/teacher");
  await row("Chapter 3:").getByRole("checkbox").click();
  await row("Chapter 3:").getByText("Unlocked").waitFor();
  await page.reload();
  assert.ok(
    await row("Chapter 3:").getByRole("checkbox").isChecked(),
    "still unlocked",
  );

  await row("Chapter 3:").getByText("Present").click();
  await page.getByRole("button", { name: "Next slide" }).click();
  await page.getByText("Learning goals").waitFor();
  await page.getByText("Exit").click();
  await page.waitForURL("**/c5-ct-3");
  await page.getByText("Teacher notes").first().waitFor();

  await visit(page, "/dashboard/teacher");
  await page.route("**/api/teacher/unlocks", (route) => route.abort());
  await row("Chapter 4:").getByRole("checkbox").click();
  await page.waitForTimeout(300);
  assert.match(messages.join(), /Could not reach the server/);
});

test("school admin: enrols a child, then a class from a CSV file", async () => {
  const page = await browser.pageFor(cookies.admin, { acceptDownloads: true });
  await visit(page, "/admin/users");
  const form = page.locator("form", {
    has: page.getByRole("button", { name: "Enrol user" }),
  });
  await form.getByLabel("Role").selectOption("student");
  await form.getByLabel("Full name").fill("Sam Thomas");
  await form.getByLabel("Email").fill("sam@sps.demo");
  await form.getByLabel("Temporary password").fill("Learn@123");
  await form.getByLabel("Class").selectOption("5");
  await form.getByLabel("Section").selectOption({ label: "Class 5 - A" });
  await form.getByRole("button", { name: "Enrol user" }).click();
  await page.getByText("Sam Thomas has been enrolled.").waitFor();
  assert.equal(
    await form.getByLabel("Class").inputValue(),
    "5",
    "keeps the class for the next child",
  );
  await page.locator("table", { hasText: "Sam Thomas" }).waitFor();

  const file = path.join(tempFolder(), "class.csv");
  fs.writeFileSync(
    file,
    "\ufeffName,Class,Section\nAnita Rao,5-A,\n=HYPERLINK(1),5,A\nBad Row,Nursery,A\n",
  );
  await page.getByRole("button", { name: "Import CSV" }).click();
  await page.locator('input[type="file"]').setInputFiles(file);
  await page.getByRole("button", { name: "Import 2 students" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /Download sign-in details/ }).click();
  const list = fs.readFileSync(await (await download).path(), "utf8");
  assert.match(list, /Anita Rao.*anita\.rao@sps-del\.ctai/);
  assert.match(
    list,
    /'=HYPERLINK/,
    "a formula in a name must not run in Excel",
  );
  await page.locator("table", { hasText: "Anita Rao" }).waitFor();
  browser.assertNoErrors();
});

test("superadmin: adds and removes a school logo", async () => {
  const page = await browser.pageFor(cookies.superadmin);
  const file = path.join(tempFolder(), "logo.svg");
  fs.writeFileSync(
    file,
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><circle cx="4" cy="4" r="4"/></svg>',
  );
  await visit(page, "/superadmin/schools");
  const remove = page.getByRole("button", { name: "Remove", exact: true });
  assert.equal(await remove.count(), 0, "nothing to remove yet");
  for (let round = 0; round < 2; round++) {
    // the same file twice in a row must work too
    await page.locator('input[type="file"]').first().setInputFiles(file);
    await remove.waitFor();
    await remove.click();
    await remove.waitFor({ state: "detached" });
  }
  browser.assertNoErrors();
});

// ---------- phone layout ----------

const pages = {
  visitor: [
    "/",
    "/login",
    "/register",
    "/SPS-DEL",
    "/curriculum",
    "/curriculum/5",
    "/curriculum/5/c5-ct-1",
  ],
  aarav: [
    "/dashboard/student",
    "/curriculum/5",
    "/curriculum/6",
    "/curriculum/5/c5-ct-1",
    "/curriculum/5/c5-ct-9",
  ],
  roy: [
    "/dashboard/teacher",
    `/dashboard/teacher/student/${users.aarav.id}`,
    "/curriculum/5/c5-ct-1",
  ],
  admin: ["/admin", "/admin/sections", "/admin/users", "/admin/security"],
  superadmin: [
    "/superadmin",
    "/superadmin/schools",
    "/superadmin/admins",
    "/superadmin/security",
  ],
};

for (const width of [320, 390])
  test(`every page fits a phone screen ${width} pixels wide`, async () => {
    const tooWide = [];
    for (const [who, addresses] of Object.entries(pages)) {
      const page = await browser.pageFor(cookies[who], {
        width,
        height: 740,
        phone: true,
      });
      for (const address of addresses) {
        await visit(page, address);
        const needed = await page.evaluate(
          () => document.documentElement.scrollWidth,
        );
        if (needed > width) tooWide.push(`${address} (${who}) needs ${needed}`);
      }
      await page.context().close();
    }
    assert.deepEqual(tooWide, []);
    browser.assertNoErrors();
  });
