import Link from "next/link";
import StatusBadge from "@/components/StatusBadge";

const LOCK_TEXT = {
  other_class: (classLevel) => `Only for Class ${classLevel} students`,
  no_section: () => "Opens once you are placed in a section",
  locked: () => "Waiting for teacher to unlock",
};

// One chapter on the class page. `status` is shown only to students of the
// class. Visitors who are not signed in can still read the outline.
export default function UnitCard({ unit, classLevel, status }) {
  const { lockReason } = unit;
  const hasPractice = (unit.exerciseCount || 0) > 0;
  const visitor = lockReason === "signed_out";
  const locked = !!lockReason && !visitor;
  const href = `/curriculum/${classLevel}/${unit.id}`;

  return (
    <article className={`card flex flex-col ${locked ? "opacity-70" : ""}`}>
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-lg font-semibold text-slate-900">
          {unit.name}{" "}
          {locked && (
            <span className="ml-1 text-base" title="Locked">
              🔒
            </span>
          )}
        </h3>
        {status && <StatusBadge status={status} />}
      </div>

      <div className="mt-3">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Learning outcomes
        </h4>
        <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
          {unit.outcomes.map((o) => (
            <li key={o}>{o}</li>
          ))}
        </ul>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
        {locked ? (
          <span className="rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
            🔒 {LOCK_TEXT[lockReason](classLevel)}
          </span>
        ) : visitor ? (
          <Link href={href} prefetch={false} className="btn-outline">
            View outline
          </Link>
        ) : (
          <Link href={href} prefetch={false} className="btn-primary">
            {hasPractice ? "Open chapter & practice" : "Open chapter"}
          </Link>
        )}
        {hasPractice && !locked && (
          <span className="text-xs text-slate-500">
            {unit.exerciseCount} graded question
            {unit.exerciseCount === 1 ? "" : "s"}
            {visitor ? " after sign-in" : ""}
          </span>
        )}
      </div>
    </article>
  );
}
