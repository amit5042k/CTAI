# Deploying the CTAI Portal on Hostinger

## Why your accounts kept disappearing

Hostinger's **Git auto-deploy** does a clean checkout into your deploy
folder on every push. That deploy folder is the same folder where the
SQLite database (`data/portal.db`) was being written, so each deploy
**overwrote the database file**. The repo never deletes anything — the
host's deploy step does.

The fix is to put the database **outside the deploy folder**, in a
sibling folder under your home directory that Git deploys never touch.
The app reads its location from the `CTAI_DATA_DIR` environment
variable.

This guide assumes you're on a Hostinger plan that supports **Node.js
apps** (Premium / Business shared hosting, or Cloud / VPS). If you're
on a basic shared-hosting plan that only runs PHP, Node.js apps don't
run there at all — you'd need to upgrade or use a VPS.

---

## 1. Open SSH on the server

In hPanel: **Advanced → SSH Access** → make sure SSH is enabled and
note your SSH host, port, username (something like `u123456789`).

From your computer:

```bash
ssh -p <port> u123456789@<your-ssh-host>
```

You'll land in your home directory, e.g. `/home/u123456789`.

---

## 2. Create the persistent data folder

```bash
mkdir -p ~/ctai-data
chmod 700 ~/ctai-data
```

This is the folder that `portal.db` and uploaded school logos will
live in. Git deploys never write here. Your home directory is your
backup target.

Get the absolute path — copy this exact string, you'll paste it into
hPanel in step 4:

```bash
echo "$HOME/ctai-data"
# example output: /home/u123456789/ctai-data
```

---

## 3. Set up the Node.js application in hPanel

In hPanel: **Advanced → Node.js**.

If you haven't already:

1. **Create application**.
2. **Node.js version**: 20.x or newer. (If you change the version later,
   run step 7 again.)
3. **Application mode**: Production.
4. **Application root**: where Git deploys land — typically
   `domains/<your-domain>/public_html` or a subfolder like
   `domains/<your-domain>/ctai`.
5. **Application URL**: your domain.
6. **Application startup file**: `server.js` (it is already in the repo).

Click **Create**.

---

## 4. Set the environment variables

Still on the Node.js app page in hPanel, scroll to **Environment
variables** and add:

| Variable | Value |
|----------|-------|
| `CTAI_DATA_DIR` | **Required.** The absolute path you printed in step 2, e.g. `/home/u123456789/ctai-data` |
| `NODE_ENV` | `production` |
| `JWT_SECRET` | Optional. A long random hex string (`openssl rand -hex 32` on your laptop). Left out, the app makes its own key and keeps it in the data folder |

Click **Save**. Hostinger restarts the app for you.

---

## 5. Check the startup file

Hostinger's launcher needs a single startup file. In hPanel make sure
**Application startup file** = `server.js`. It is already in the repo: it
runs the site inside one process, so a restart from hPanel cleanly stops
the old one.

---

## 6. Wire up Git auto-deploy

In hPanel: **Advanced → Git**.

1. **Create a new repository** entry pointing at your GitHub repo on
   the branch `claude/cbse-ctai-curriculum-app-kyooB`.
2. **Repository path**: same as the Node.js app's "Application root"
   above.
3. Tick **Auto-deploy on push** if you want commits to deploy
   automatically. (Otherwise click **Deploy** manually.)

Hostinger pulls the repo and deploys.

**Keep the GitHub repository private.** It holds the answers to all practice
questions; in a public repository anyone can read them. On GitHub:
**Settings → General → Change visibility → Make private**. Afterwards open
hPanel → Git once. If it says that access to the repository is missing,
click **Manage access** and allow it (or use **Generate SSH Key** and add
that key on GitHub under **Settings → Deploy keys**). See
[Hostinger's Git page](https://docs.hostinger.com/websites/git).

---

## 7. Build and start

Back in **Advanced → Node.js**:

1. Click **Run NPM Install** — this installs everything including
   `better-sqlite3` (it has prebuilt binaries that work on Hostinger's
   Linux).
2. Click **Run NPM Script** and choose `build` — this produces the
   production `.next` folder.
3. Click **Restart**.

Open your domain. The first time, visit `/register` to create the
**superadmin** account.

---

## 8. Confirm the database is in the right place

SSH back into the server and run:

```bash
cd ~/domains/<your-domain>/public_html        # or wherever the app is
npm run db-status
```

The output should look like:

```
Data directory  : /home/u123456789/ctai-data
Database file   : /home/u123456789/ctai-data/portal.db
DB exists       : yes
DB size         : 32768 bytes
```

The path **must** be your home-directory `ctai-data` folder. If it
shows the relative `data/portal.db`, the env var didn't take —
double-check `CTAI_DATA_DIR` in hPanel and click **Restart**.

---

## 9. Test that a redeploy doesn't wipe accounts

After confirming step 8:

1. Push any commit to GitHub.
2. Wait for Hostinger to redeploy (usually a few seconds).
3. SSH in again and run `npm run db-status`. The path, size and
   "Last modified" should be identical to before — your deploy did
   nothing to the database file.
4. Sign back in with the same credentials you created earlier.

---

## Updating to a new version

A push to GitHub only copies the new code to the server. The site you see
is *built* from that code, so after every deploy:

1. On GitHub, look at the mark next to the latest commit: a green tick means
   all automatic checks passed (they take a few minutes). With a red cross,
   stop here and have it looked at.
2. hPanel → Node.js → **Run NPM Install**
3. **Run NPM Script** → `build`
4. **Restart**

(If your plan shows a **Deployments** page that installs and builds by
itself after each push, just wait for it to say it has finished.)

Until the build is done, visitors see "The portal is being updated"
instead of an error. Accounts and progress are not touched.

The checks warn; they do not stop Hostinger from copying the new code. If
you would rather decide yourself, switch **Auto-deploy** off in hPanel → Git
and click **Deploy** once the tick is green.

---

## Backups

Back up `~/ctai-data/`. That single folder contains:

- `portal.db` (and `portal.db-wal`, `portal.db-shm` while the site runs) —
  every account, school, section, progress, attempt. Copy them together.
- `logos/` — uploaded school logos.
- `.jwt-secret` — the sign-in key, if you did not set `JWT_SECRET`. Without
  it everyone simply has to sign in again.

Hostinger's **Backups** in hPanel can include your home directory; or
SSH in periodically and `tar -czf ctai-data-$(date +%F).tar.gz
~/ctai-data` to a safe place.

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| Accounts vanish after every git push | `CTAI_DATA_DIR` not set, so DB is being written into the deploy folder | Set the env var to `/home/<user>/ctai-data`, restart. Verify with `npm run db-status`. |
| `npm install` fails on `better-sqlite3` | Build tools missing on shared plan | Hostinger normally bundles prebuilt binaries; if it still fails, switch Node version to 20.x and retry. As a last resort: contact support to enable build tools, or move to their VPS plan. |
| "The portal is being updated" does not go away | The new code has not been built | hPanel → Node.js → **Run NPM Install**, then **Run NPM Script → build**. If the build fails, its message says why. |
| Plain 503 page from Hostinger | The app is not running | Check the startup file is `server.js`, click **Restart**, then read the app's log in hPanel. |
| Forgot the superadmin password, or lost the phone with the authenticator app | — | SSH in, go to the app folder and run `CTAI_DATA_DIR=~/ctai-data npm run create-admin -- --email <your email> --password <new password> --reset-2fa` |
| `EACCES` writing to `/home/<user>/ctai-data` | Folder owned by wrong user | `chown -R $USER:$USER ~/ctai-data`. |

---

## If Hostinger ever wipes the home directory itself

Some plans repackage the home directory on plan changes / migrations.
Two safety nets:

- Make a weekly backup as above.
- Keep `JWT_SECRET` and `CTAI_DATA_DIR` written down somewhere outside
  hPanel (a password manager) so you can rebuild quickly if needed.
