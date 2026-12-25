// The Docker image as people run it on a NAS: does it start, keep the
// accounts, and run without administrator rights, whoever owns the folder?
//
//   docker build -t ctai-portal . && node --test tests/docker/image.test.mjs

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import { after, test } from "node:test";
import { tempFolder, waitUntil } from "../helpers.mjs";

const IMAGE = process.env.IMAGE || "ctai-portal";
const started = [];
const run = (command, ...args) =>
  execFileSync(command, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
const docker = (...args) => run("docker", ...args);
// Giving a folder to another user needs administrator rights.
const asAdmin = (...args) =>
  process.getuid() === 0 ? run(...args) : run("sudo", ...args);

after(() => {
  for (const name of started) docker("rm", "-f", name);
});

async function freePort() {
  const probe = net.createServer().listen(0);
  await new Promise((r) => probe.on("listening", r));
  const { port } = probe.address();
  await new Promise((r) => probe.close(r));
  return port;
}

test("nothing private and nothing needless is inside the image", () => {
  const inside = (script) =>
    docker("run", "--rm", "--network=none", IMAGE, "sh", "-c", script);
  const found = inside(
    'find / \\( -name "portal.db*" -o -name ".jwt-secret" -o -name "store.json*" -o -name ".env" -o -name "*.pdf" \\) -not -path "/proc/*" 2>/dev/null || true',
  );
  assert.equal(found, "");
  assert.equal(inside("ls /app/node_modules | grep -c ^eslint || true"), "0");
});

for (const [who, owner, runsAs] of [
  ["an ordinary user", "1000:1000", "1000"],
  ["a NAS user", "1026:100", "1026"],
  ["the system itself", "0:0", "1000"],
])
  test(`works when the data folder belongs to ${who}`, async () => {
    const folder = tempFolder();
    fs.writeFileSync(`${folder}/holiday.txt`, "something else in the folder");
    asAdmin("chown", owner, folder);
    asAdmin("chmod", "755", folder);
    const port = await freePort();
    const name = `ctai-check-${port}`;
    started.push(name);
    docker(
      "run",
      "-d",
      "--name",
      name,
      "--network=host",
      "-e",
      `PORT=${port}`,
      "-e",
      "CTAI_DATA_DIR=/data",
      // a sample value from an old guide must not be used as the real key
      "-e",
      "JWT_SECRET=change-me-please-use-a-long-random-string",
      "-v",
      `${folder}:/data`,
      IMAGE,
    );
    const url = `http://localhost:${port}`;
    const up = () =>
      waitUntil(async () => (await fetch(`${url}/login`)).ok, "the container");
    const send = (address, body) =>
      fetch(url + address, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    const owner1 = { email: "owner@portal.demo", password: "Demo@12345" };

    await up();
    assert.equal(
      (await send("/api/auth/register", { name: "Owner", ...owner1 })).status,
      200,
    );
    const user = docker(
      "exec",
      name,
      "sh",
      "-c",
      "grep ^Uid /proc/1/status",
    ).split(/\s+/)[1];
    assert.equal(user, runsAs, "must not run as the administrator");
    assert.match(docker("logs", name) + "", /ready/);

    docker("restart", name);
    await up();
    assert.equal(
      (await send("/api/auth/login", owner1)).status,
      200,
      "accounts survive a restart",
    );
    assert.match(
      docker("exec", name, "npm", "run", "-s", "db-status"),
      /users \(total\)\s*: 1/,
    );
    assert.match(
      asAdmin("ls", "-A", folder),
      /\.jwt-secret/,
      "made its own key",
    );
  });

test("docker-compose.yml is valid", () => {
  docker("compose", "config", "--quiet");
});
