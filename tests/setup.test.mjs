// Starting up, moving old data over, and the command-line tools.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import {
  ROOT,
  cleanEnv,
  startPortal,
  tempFolder,
  visibleText,
  waitUntil,
} from "./helpers.mjs";

const require = createRequire(import.meta.url);
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");

describe("before the site has been built", () => {
  // A copy of the project as it is right after a push: no build yet.
  const root = tempFolder();
  let portal;
  before(async () => {
    for (const file of ["server.js", "package.json", "next.config.js"])
      fs.copyFileSync(path.join(ROOT, file), path.join(root, file));
    fs.symlinkSync(
      path.join(ROOT, "node_modules"),
      path.join(root, "node_modules"),
    );
    portal = await startPortal({ root, waitForSite: false });
  });
  after(() => portal.stop());

  test("visitors see a friendly page", async () => {
    const page = await portal.get("/SPS-DEL");
    assert.equal(page.status, 503);
    assert.match(page.text, /The portal is being updated/);
  });

  test("the site starts by itself when the build is ready", async () => {
    fs.symlinkSync(path.join(ROOT, ".next"), path.join(root, ".next"));
    await waitUntil(
      async () => (await portal.get("/login")).status === 200,
      "the site",
    );
  });
});

describe("data from the first version of the portal (store.json)", () => {
  // With everything that used to stop the move: co-teachers, and links to
  // people, sections and schools that no longer exist.
  const passwordHash = bcrypt.hashSync("Old@12345", 4);
  const at = new Date().toISOString();
  const person = (id, role, more) => ({
    id,
    role,
    name: `Name ${id}`,
    email: `${id}@old.demo`,
    passwordHash,
    ...more,
  });
  const store = {
    schools: [{ id: "s1", name: "Old School", code: "OLD" }],
    sections: [
      {
        id: "c1",
        classLevel: 5,
        name: "A",
        classTeacherId: "t1",
        teacherIds: ["t1", "t2", "gone"],
        schoolId: "s1",
      },
      { id: "c2", classLevel: 6, name: "B", teacherIds: [], schoolId: "gone" },
    ],
    users: [
      person("owner", "superadmin"),
      person("admin", "admin", { schoolId: "s1" }),
      person("t1", "teacher", { schoolId: "s1" }),
      person("t2", "teacher", { schoolId: "s1" }),
      person("p1", "student", {
        schoolId: "s1",
        classLevel: 5,
        sectionId: "c1",
      }),
      person("p2", "student", {
        schoolId: "s1",
        classLevel: 6,
        sectionId: "gone",
      }),
    ],
    progress: [
      { userId: "p1", unitId: "c5-ct-1", status: "completed", updatedAt: at },
      { userId: "gone", unitId: "c5-ct-1", status: "completed", updatedAt: at },
    ],
    unlocks: [
      { sectionId: "c1", unitId: "c5-ct-1" },
      { sectionId: "gone", unitId: "c5-ct-1" },
    ],
    attempts: [
      { userId: "p1", unitId: "c5-ct-1", exerciseId: "q1", correct: true, at },
      {
        userId: "gone",
        unitId: "c5-ct-1",
        exerciseId: "q1",
        correct: true,
        at,
      },
    ],
  };
  const folder = tempFolder();
  let portal;
  const signIn = (id, password = "Old@12345") =>
    portal.signIn(`${id}@old.demo`, password);

  before(async () => {
    fs.writeFileSync(path.join(folder, "store.json"), JSON.stringify(store));
    portal = await startPortal({ folder });
  });
  after(() => portal.stop());

  test("every old account still works", async () => {
    for (const { id } of store.users)
      assert.equal((await signIn(id)).status, 200, id);
  });

  test("co-teachers keep their section, with its progress and unlocks", async () => {
    const dashboard = await portal.get(
      "/dashboard/teacher",
      (await signIn("t2")).cookie,
    );
    assert.match(visibleText(dashboard.text), /Name p1 .{0,60}1 \/ 15/);
    const student = (await signIn("p1")).cookie;
    const answer = { unitId: "c5-ct-1", exerciseId: "q1", response: "1" };
    assert.equal(
      (await portal.post("/api/exercises/check", answer, student)).status,
      200,
    );
  });

  // ---------- command-line tools, used while the site is running ----------

  const run = (script, ...args) => {
    try {
      const options = {
        env: cleanEnv({ CTAI_DATA_DIR: folder }),
        encoding: "utf8",
        stdio: "pipe",
      };
      return {
        ok: true,
        output: execFileSync(
          process.execPath,
          [path.join(ROOT, "scripts", script), ...args],
          options,
        ),
      };
    } catch (e) {
      return { ok: false, output: e.stdout + e.stderr };
    }
  };
  const inDatabase = (id) => {
    const db = new Database(path.join(folder, "portal.db"), { readonly: true });
    const row = db
      .prepare("SELECT * FROM users WHERE email = ?")
      .get(`${id}@old.demo`);
    db.close();
    return row;
  };

  test("create-admin resets a password and changes nothing else", async () => {
    assert.ok(
      run(
        "create-admin.js",
        "--email",
        " Owner@old.demo ",
        "--password",
        "Fresh@123",
      ).ok,
    );
    assert.equal((await signIn("owner", "Fresh@123")).status, 200);
    assert.equal(inDatabase("owner").name, "Name owner");
    assert.ok(
      run(
        "create-admin.js",
        "--email",
        "admin@old.demo",
        "--password",
        "Fresh@123",
      ).ok,
    );
    assert.equal(inDatabase("admin").role, "admin");
    assert.equal(inDatabase("admin").schoolId, "s1");
  });

  test("create-admin never turns a teacher into a superadmin by accident", () => {
    assert.equal(
      run(
        "create-admin.js",
        "--email",
        "t1@old.demo",
        "--password",
        "Fresh@123",
      ).ok,
      false,
    );
    assert.equal(inDatabase("t1").role, "teacher");
  });

  test("create-admin --reset-2fa lets an owner without the phone back in", async () => {
    const db = new Database(path.join(folder, "portal.db"));
    db.prepare(
      "UPDATE users SET twoFactorEnabled = 1, twoFactorSecret = 'JBSWY3DPEHPK3PXP' WHERE role = 'superadmin'",
    ).run();
    db.close();
    const withoutFlag = run(
      "create-admin.js",
      "--email",
      "owner@old.demo",
      "--password",
      "Again@123",
    );
    assert.match(withoutFlag.output, /--reset-2fa/);
    assert.equal((await signIn("owner", "Again@123")).json.needs2FA, true);
    assert.ok(
      run(
        "create-admin.js",
        "--email",
        "owner@old.demo",
        "--password",
        "Again@123",
        "--reset-2fa",
      ).ok,
    );
    assert.ok((await signIn("owner", "Again@123")).cookie);
  });

  test("create-admin makes a school admin only for a school that exists", () => {
    const create = (...more) =>
      run(
        "create-admin.js",
        "--email",
        "n1@old.demo",
        "--password",
        "Fresh@123",
        "--role",
        "admin",
        ...more,
      );
    assert.equal(create().ok, false);
    assert.equal(create("--school", "NOPE").ok, false);
    assert.ok(create("--school", "old").ok);
    assert.equal(inDatabase("n1").schoolId, "s1");
  });

  test("db-status reports the right database, without passwords", () => {
    const { output } = run("db-status.js");
    assert.ok(output.includes(path.join(folder, "portal.db")));
    assert.match(output, /users \(total\)\s*: 7/);
    assert.doesNotMatch(output, /\$2[aby]\$/);
  });
});
