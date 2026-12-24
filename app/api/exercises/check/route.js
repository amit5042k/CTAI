import { NextResponse } from "next/server";
import { checkAnswer, findUnit, chapterBlockReason } from "@/lib/curriculumServer";
import { getCurrentUser } from "@/lib/auth";
import {
  recordAttempt,
  getAttemptsForUnit,
  setProgress,
  isUnitUnlocked,
} from "@/lib/db";

export async function POST(req) {
  try {
    const { unitId, exerciseId, response } = await req.json();
    if (!unitId || !exerciseId) {
      return NextResponse.json(
        { error: "unitId and exerciseId are required" },
        { status: 400 },
      );
    }
    // Check access before marking, so the answer key is never revealed for
    // a chapter that is closed to this person.
    const user = await getCurrentUser();
    const found = findUnit(unitId);
    if (!found)
      return NextResponse.json({ error: "Unknown unit" }, { status: 400 });
    const blocked = chapterBlockReason(
      user,
      found.classLevel,
      unitId,
      isUnitUnlocked,
    );
    if (blocked) {
      const msg = {
        signed_out: "You are signed out. Please sign in again to continue.",
        other_class: "This chapter belongs to another class.",
        no_section: "You are not in a section yet. Ask your school admin.",
        locked: "This chapter is locked. Ask your teacher to unlock it.",
      }[blocked];
      return NextResponse.json(
        { error: msg },
        { status: blocked === "signed_out" ? 401 : 403 },
      );
    }

    const result = checkAnswer(unitId, exerciseId, response);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }

    // Auto progress for signed-in students.
    let progress = null;
    if (user.role === "student") {
      recordAttempt({
        userId: user.id,
        unitId,
        exerciseId,
        correct: result.correct,
      });
      const correctIds = new Set(
        getAttemptsForUnit(user.id, unitId)
          .filter((a) => a.correct)
          .map((a) => a.exerciseId),
      );
      const status = found.unit.exercises.every((e) => correctIds.has(e.id))
        ? "completed"
        : "in_progress";
      progress = setProgress({ userId: user.id, unitId, status });
    }
    return NextResponse.json({ ...result, progress });
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
}
