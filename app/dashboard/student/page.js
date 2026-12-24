import Link from "next/link";
import { requirePageRole } from "@/lib/pageGuard";
import {
  getProgressForUser,
  findSectionById,
  findSchoolById,
  listUnlocks,
} from "@/lib/db";
import { getClass } from "@/data/curriculum";
import StatusBadge from "@/components/StatusBadge";

export default async function StudentDashboard() {
  const user = await requirePageRole("student");

  const cls = getClass(user.classLevel);
  const section = user.sectionId ? findSectionById(user.sectionId) : null;
  const school = user.schoolId ? findSchoolById(user.schoolId) : null;
  const progress = getProgressForUser(user.id);
  const progressMap = Object.fromEntries(
    progress.map((p) => [p.unitId, p.status]),
  );
  const unlocked = new Set(
    section ? listUnlocks({ sectionId: section.id }).map((u) => u.unitId) : [],
  );
  const totalUnits = cls?.units.length ?? 0;
  const completed = cls
    ? cls.units.filter((u) => progressMap[u.id] === "completed").length
    : 0;
  const inProgress = cls
    ? cls.units.filter((u) => progressMap[u.id] === "in_progress").length
    : 0;
  const pct = totalUnits ? Math.round((completed / totalUnits) * 100) : 0;

  return (
    <div className="space-y-8">
      <header className="card">
        <h1 className="text-2xl font-bold text-slate-900">
          Welcome, {user.name} 👋
        </h1>
        <p className="mt-1 text-slate-600">
          Class {user.classLevel}
          {section ? ` - ${section.name}` : ""} · {cls?.title}
        </p>
        {school && (
          <p className="mt-1 text-xs text-slate-500">{school.name}</p>
        )}
      </header>

      {!section && (
        <div className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          You have not been placed in a section yet, so chapters are still
          locked. Ask your school admin.
        </div>
      )}

      <section className="grid gap-4 sm:grid-cols-3">
        <Stat label="Chapters in this class" value={totalUnits} />
        <Stat label="In progress" value={inProgress} />
        <Stat label="Completed" value={completed} suffix={` / ${totalUnits}`} />
      </section>

      <section className="card">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Your progress</h2>
          <span className="text-sm text-slate-600">{pct}%</span>
        </div>
        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full bg-brand-600 transition-all"
            style={{ width: `${pct}%` }}
          />
        </div>
        <Link
          href={`/curriculum/${user.classLevel}`}
          className="btn-primary mt-4 inline-flex"
        >
          Continue learning
        </Link>
      </section>

      <section>
        <h2 className="text-lg font-semibold">Chapters</h2>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {cls?.units.map((u) => {
            const open = unlocked.has(u.id);
            const card = (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-brand-700">
                    {u.stream === "AI"
                      ? "Artificial Intelligence"
                      : "Computational Thinking"}
                  </span>
                  {open ? (
                    <StatusBadge status={progressMap[u.id]} />
                  ) : (
                    <span className="text-xs text-amber-800">🔒 Locked</span>
                  )}
                </div>
                <h3 className="mt-1 font-semibold">{u.name}</h3>
              </>
            );
            return open ? (
              <Link
                key={u.id}
                href={`/curriculum/${user.classLevel}/${u.id}`}
                prefetch={false}
                className="card hover:shadow-md"
              >
                {card}
              </Link>
            ) : (
              <div key={u.id} className="card opacity-70">
                {card}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value, suffix = "" }) {
  return (
    <div className="card">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-bold text-slate-900">
        {value}
        <span className="text-base font-medium text-slate-500">{suffix}</span>
      </p>
    </div>
  );
}
