"use client";

import { useState } from "react";
import Link from "next/link";

export default function UnlockRow({
  sectionId,
  classLevel,
  unitId,
  unitName,
  initiallyUnlocked,
}) {
  const [unlocked, setUnlocked] = useState(!!initiallyUnlocked);
  const [busy, setBusy] = useState(false);

  async function toggle(next) {
    setBusy(true);
    try {
      const res = await fetch("/api/teacher/unlocks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sectionId, unitId, unlocked: next }),
      });
      if (res.ok) setUnlocked(next);
      else {
        const data = await res.json().catch(() => ({}));
        alert(data.error || "Could not change this chapter. Please try again.");
      }
    } catch {
      alert("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex items-center justify-between gap-2 rounded-md bg-white px-2 py-1">
      <span className="min-w-0 flex-1 text-slate-700 sm:truncate" title={unitName}>{unitName}</span>
      <Link
        href={`/curriculum/${classLevel}/${unitId}/present`}
        prefetch={false}
        className="shrink-0 rounded px-1.5 text-xs font-medium text-brand-700 hover:bg-brand-50"
        title="Present this chapter to the class"
      >
        ▶ Present
      </Link>
      <label className="flex shrink-0 items-center gap-1 text-xs text-slate-500">
        <input
          type="checkbox"
          checked={unlocked}
          disabled={busy}
          onChange={(e) => toggle(e.target.checked)}
        />
        {unlocked ? "Unlocked" : "Locked"}
      </label>
    </li>
  );
}
