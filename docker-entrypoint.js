// First thing that runs in the Docker container. It starts as root only to
// find out who should own the data, then gives root up for good and starts
// the app.
//
// The data folder is mounted from the host, so its owner is whoever created
// it there (on a NAS, usually a DSM user). The app runs as that owner: it can
// then always write its database, and the files keep their owner on the
// host. A folder owned by root, which is how Docker creates a missing one, is
// handed to the image's unprivileged "node" user.

const fs = require("node:fs");
const path = require("node:path");

const NODE_USER = { uid: 1000, gid: 1000 }; // from the official Node image

function ownFiles(dir, { uid, gid }) {
  // Only the app's own files: the folder may hold other things.
  const mine = /^(portal\.db.*|store\.json.*|\.jwt-secret|logos)$/;
  for (const name of fs.readdirSync(dir)) {
    if (!mine.test(name)) continue;
    const file = path.join(dir, name);
    fs.lchownSync(file, uid, gid);
    if (name === "logos" && fs.lstatSync(file).isDirectory())
      for (const logo of fs.readdirSync(file))
        fs.lchownSync(path.join(file, logo), uid, gid);
  }
}

// Not root: the container was started with a user of its own ("user:" in
// docker-compose.yml), which then has to be able to write the folder.
if (process.getuid() === 0) {
  const dir = process.env.CTAI_DATA_DIR || path.join(__dirname, "data");
  fs.mkdirSync(dir, { recursive: true });
  let owner = fs.statSync(dir);
  if (owner.uid === 0) {
    owner = NODE_USER;
    fs.chownSync(dir, owner.uid, owner.gid);
  }
  ownFiles(dir, owner);
  process.setgroups([]);
  process.setgid(owner.gid);
  process.setuid(owner.uid);
}

require("./server.js");
