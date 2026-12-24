import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageRole } from "@/lib/pageGuard";
import { findUserById, getProgressForUser, findSectionById } from "@/lib/db";
import { formatDateTime } from "@/lib/format";
import { getClass } from "@/data/curriculum";
import StatusBadge from "@/components/StatusBadge";

export default async function TeacherStudentDetail(props) {
  const params = await props.params;
  const user = await requirePageRole("teacher");

  const student = findUserById(params.id);
  if (!student || student.role !== "student") return notFound();

  // A teacher can only view a student in one of their assigned sections.
  const section = findSectionById(student.sectionId);
  const teaches =
    section &&
    (section.classTeacherId === user.id ||
      section.teacherIds.includes(user.id));
  if (!teaches) return notFound();

  const cls = getClass(student.classLevel);
  const map = Object.fromEntries(
    getProgressForUser(student.id).map((p) => [p.unitId, p]),
  );
  // Count this class's chapters only: a student who moved up still has
  // last year's progress on record.
  const count = (status) =>
    (cls?.units || []).filter((u) => map[u.id]?.status === status).length;
  const completed = count("completed");
  const inProgress = count("in_progress");
  const totalUnits = cls?.units.length ?? 0;
  const pct = totalUnits ? Math.round((completed / totalUnits) * 100) : 0;

  return (
    <div className="space-y-6">
      <Link
        href="/dashboard/teacher"
        className="text-sm text-brand-700 hover:underline"
      >
        ← All students
      </Link>

      <header className="card">
        <h1 className="text-2xl font-bold text-slate-900">{student.name}</h1>
        <p className="mt-1 text-sm text-slate-600">
          {student.email} · Class {student.classLevel} - {section.name}
        </p>
        <div className="mt-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">Overall progress</span>
            <span className="text-sm text-slate-600">
              {completed} / {totalUnits} ({pct}%)
            </span>
          </div>
          <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full bg-brand-600"
              style={{ width: `${pct}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-slate-500">
            {inProgress === 1
              ? "1 chapter in progress."
              : `${inProgress} chapters in progress.`}
          </p>
        </div>
      </header>

      <section className="card">
        <h2 className="font-semibold">Chapter-by-chapter status</h2>
        {!cls ? (
          <p className="mt-2 text-sm text-slate-500">
            This student has no class assigned.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-slate-500">
                  <th className="py-2 pr-4">#</th>
                  <th className="py-2 pr-4">Chapter</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2">Updated</th>
                </tr>
              </thead>
              <tbody>
                {cls.units.map((u, i) => {
                  const p = map[u.id];
                  const status = p?.status || "not_started";
                  return (
                    <tr key={u.id} className="border-b border-slate-100">
                      <td className="py-2 pr-4 text-slate-500">{i + 1}</td>
                      <td className="py-2 pr-4 font-medium">{u.name}</td>
                      <td className="py-2 pr-4">
                        <StatusBadge status={status} />
                      </td>
                      <td className="py-2 text-slate-500">
                        {p ? formatDateTime(p.updatedAt) : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
