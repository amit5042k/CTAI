const STATUS = {
  not_started: ["bg-slate-100 text-slate-700", "Not started"],
  in_progress: ["bg-amber-100 text-amber-800", "In progress"],
  completed: ["bg-emerald-100 text-emerald-800", "Completed"],
};

export default function StatusBadge({ status }) {
  const [cls, label] = STATUS[status] || STATUS.not_started;
  return (
    <span
      className={`inline-block shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${cls}`}
    >
      {label}
    </span>
  );
}
