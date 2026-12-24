// Startup file for hosts that launch a Node.js app from a single entry
// point (Hostinger's Node.js Apps, cPanel's Setup Node.js App, Phusion
// Passenger, etc.). Docker and local use `npm run start` instead.
//
// Runs Next.js inside this process rather than spawning `npx next start`:
// a spawned child was not stopped when the host restarted the app, so the
// old server kept the port and the new one failed (503 errors).
//
// A Git deploy replaces the app folder, which removes the built site until
// "Run NPM Install" and "build" have been run again. Until then visitors get
// a clear "being updated" page instead of the host's bare 503, and the site
// comes up by itself when the build finishes.

const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

// Same defaults as `next start`: production mode, run from the app folder
// (the host may start us from somewhere else).
process.env.NODE_ENV = process.env.NODE_ENV || "production";
process.chdir(__dirname);

const port = process.env.PORT || 3000; // may be a socket path under Passenger
const CHECK_EVERY_MS = 3000;

// `next build` writes export-marker.json last, after everything the server
// needs.
function isBuilt() {
  return ["BUILD_ID", "export-marker.json"].every((f) =>
    fs.existsSync(path.join(__dirname, ".next", f)),
  );
}

const WAITING_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="20">
<title>Portal is being updated</title>
<style>
  body { font-family: system-ui, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 12vh 16px; }
  main { max-width: 34rem; margin: auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px; }
  p, li { color: #475569; line-height: 1.6; } summary { cursor: pointer; color: #1f47e0; }
</style>
</head>
<body>
<main>
  <h1>The portal is being updated</h1>
  <p>Please come back in a few minutes. This page refreshes by itself. Accounts and progress are not affected.</p>
  <details>
    <summary>I run this website</summary>
    <ol>
      <li>hPanel → Node.js → <b>Run NPM Install</b></li>
      <li><b>Run NPM Script</b> → <b>build</b></li>
    </ol>
    <p>The portal opens on its own when the build has finished. If it does not, click <b>Restart</b> and look at the app's log.</p>
  </details>
</main>
</body>
</html>`;

function sendWaitingPage(res) {
  res.writeHead(503, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Retry-After": "60",
  });
  res.end(WAITING_PAGE);
}

let site = null; // promise for the Next.js request handler, once built

function startSite() {
  const next = require("next");
  const app = next({ dev: false, dir: __dirname });
  site = app.prepare().then(() => app.getRequestHandler());
  return site;
}

const server = http.createServer(async (req, res) => {
  if (!site) return sendWaitingPage(res);
  let handle;
  try {
    handle = await site;
  } catch {
    return sendWaitingPage(res); // the reason is in the log
  }
  return handle(req, res);
});

server.on("error", (err) => {
  console.error(`Cannot listen on ${port}:`, err.message);
  process.exit(1);
});

server.listen(port, () => console.log(`CTAI Portal listening on ${port}`));

function boot() {
  startSite().then(
    () => console.log("CTAI Portal ready"),
    (err) => console.error("Failed to start CTAI Portal:", err),
  );
}

if (isBuilt()) {
  boot();
} else {
  console.error(
    "The site has not been built yet. Run 'npm install' and 'npm run build' " +
      "(hPanel → Node.js → Run NPM Install, then Run NPM Script → build). Waiting…",
  );
  const timer = setInterval(() => {
    if (!isBuilt()) return;
    clearInterval(timer);
    boot();
  }, CHECK_EVERY_MS);
}

function stop() {
  server.close(() => process.exit(0));
  // Browsers keep connections open; do not let them hold up a restart.
  server.closeIdleConnections();
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
