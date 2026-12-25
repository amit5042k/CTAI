# CTAI Portal — Class 3 to 8

A Next.js + Node.js web application for **CTAI** (Computational Thinking &
Artificial Intelligence), Classes 3 to 8, for one school or many.

New to the portal? Read the illustrated guide first:
[docs/CTAI-Portal-Guide.pdf](docs/CTAI-Portal-Guide.pdf).

## What it does

| Who | Can |
|-----|-----|
| **Superadmin** | Add schools (name, logo, own login page at `/<code>`) and school admins; use 2-step sign-in with an authenticator app |
| **School admin** | Create sections, enrol teachers and students one by one or from a CSV file, reset passwords |
| **Teacher** | See only their own sections, unlock chapters, present chapters on the classroom screen, follow each student's progress |
| **Student** | Open the unlocked chapters of their own class, study worked examples and practise with instant right/wrong marking |

- 80 chapters, each with learning outcomes, two worked examples, at least ten
  graded questions, teacher notes and a ready-made slide deck.
- Progress is saved and marked automatically: *In progress* from the first
  answer, *Completed* when every question has been answered correctly.
- Visitors who are not signed in see chapter outlines only.

## Tech stack

- Next.js 15 (App Router) and React 19, plain JavaScript, Tailwind CSS
- SQLite through `better-sqlite3`: one file, no database server
- Sessions: signed JWT in an `httpOnly` cookie (`jose`); passwords hashed
  with `bcryptjs`

## Run it on your computer

Needs Node.js 20 or newer.

```bash
npm install
npm run dev
```

Open <http://localhost:3000/register> once to create the superadmin account.
The page closes itself as soon as one exists.

## Settings

Both are optional; copy `.env.example` to `.env.local` to set them.

| Variable | Meaning |
|----------|---------|
| `CTAI_DATA_DIR` | Folder for the database and logos. **Set this on a server**, to a folder outside the app, so a new deploy can never wipe the accounts. Default: `./data` |
| `JWT_SECRET` | Key that signs sign-in cookies. Left empty, the app makes one and keeps it in the data folder |

## Commands

| Command | Does |
|---------|------|
| `npm run dev` | Development server |
| `npm run build`, then `node server.js` | Production |
| `npm run lint` | Looks for mistakes in the code |
| `npm test` | Runs all checks (see below). Needs a finished `npm run build` |
| `npm run db-status` | Shows which database is in use and what is in it |
| `npm run create-admin -- --email you@school.in --password newSecret123` | Resets a forgotten superadmin or admin password (or creates an account). Add `--reset-2fa` if the phone with the authenticator app is lost |

## Automatic checks

GitHub runs all checks on every push. Next to the commit, a green tick means
everything passed and a red cross means something is broken; click it to see
which check failed, in plain words.

| File in `tests/` | Checks |
|------------------|--------|
| `content` | Every chapter is complete; no repeats, no hints that give the answer away; every sum written out is right |
| `marking` | All 802 questions are marked correctly, and fair spellings such as `30 cm²` or `six` count |
| `access` | Locks, answer keys, other people's pages |
| `signin` | Passwords, pauses after wrong ones, two-step sign-in, cookies |
| `data` | Progress, enrolment, CSV import, separate schools, restarts |
| `setup` | The "being updated" page, moving old data, `create-admin`, `db-status` |
| `screens` | The main job of every role with real clicks; every page on a phone |
| `slides` | All 800 slides fit, also after pressing every button many times |
| `docker/image` | The Docker image (runs only when something it needs has changed) |

They cannot judge whether a question is a good one, or whether its answer is
true: that still needs a teacher.

To run them on your own computer, install the browser they use once:

```bash
npm install --no-save playwright && npx playwright install chromium
npm run build && npm test
```

## Where things are

```
app/                 Pages and API routes
components/          Screens' interactive parts; present/ holds the slide deck
data/
  curriculum.js        Chapters: outcomes, examples, questions 1-3, teacher notes
  extra-exercises.js   Questions 4 onwards
  answer-alternates.js Other accepted answers for typed questions
  present/             Slide pictures, prompts and class checks
lib/                 Database, sign-in, marking, access rules
scripts/             create-admin, db-status
tests/               The automatic checks; .github/workflows/ runs them on GitHub
docs/                The PDF guide; its source is docs/guide/guide.html
server.js            Starts the app in production
```

## Put it online

- **Hostinger:** [HOSTINGER.md](HOSTINGER.md)
- **Synology NAS (Docker):** [SYNOLOGY.md](SYNOLOGY.md)
- **Any server with Docker:** `docker compose up -d --build`
- **Any other server:** set `CTAI_DATA_DIR` to a folder outside the app, then
  `npm install && npm run build && node server.js`
