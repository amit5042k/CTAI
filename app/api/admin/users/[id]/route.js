import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { requireAdmin } from "@/lib/adminGuard";
import { accountKey, clearFailures } from "@/lib/rateLimit";
import { isBlank } from "@/lib/validate";
import {
  findUserById,
  updateUser,
  deleteUser,
  findSectionById,
  publicUser,
} from "@/lib/db";

function canTouchUser(actor, target) {
  if (!target) return false;
  if (actor.role === "superadmin") return true;
  // Admin can only manage teachers/students of their own school.
  if (target.role === "admin" || target.role === "superadmin") return false;
  return actor.schoolId && actor.schoolId === target.schoolId;
}

export async function PATCH(req, props) {
  const params = await props.params;
  const { user: admin, response } = await requireAdmin();
  if (response) return response;
  const target = findUserById(params.id);
  if (!target)
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  if (!canTouchUser(admin, target))
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await req.json();
  const patch = {};
  if (body.name !== undefined) {
    if (isBlank(body.name))
      return NextResponse.json({ error: "Name is required" }, { status: 400 });
    patch.name = String(body.name).trim();
  }
  if (body.classLevel !== undefined) {
    const cl = body.classLevel === null ? null : Number(body.classLevel);
    if (cl !== null && (!Number.isInteger(cl) || cl < 3 || cl > 8)) {
      return NextResponse.json(
        { error: "classLevel must be 3..8 or null" },
        { status: 400 },
      );
    }
    if (target.role === "student" && cl === null)
      return NextResponse.json(
        { error: "A student must belong to a class (3..8)" },
        { status: 400 },
      );
    patch.classLevel = cl;
  }
  if (body.sectionId !== undefined) {
    if (body.sectionId === null) patch.sectionId = null;
    else {
      const section = findSectionById(body.sectionId);
      if (!section)
        return NextResponse.json({ error: "Unknown section" }, { status: 400 });
      const cl = patch.classLevel ?? target.classLevel;
      if (target.role === "student" && section.classLevel !== cl) {
        return NextResponse.json(
          { error: "Section is for a different class" },
          { status: 400 },
        );
      }
      if (section.schoolId !== target.schoolId) {
        return NextResponse.json(
          { error: "Section is in a different school" },
          { status: 400 },
        );
      }
      patch.sectionId = section.id;
    }
  }
  // Moving a student to another class without choosing a new section:
  // drop the old section, which belongs to the previous class.
  if (
    target.role === "student" &&
    patch.classLevel !== undefined &&
    patch.classLevel !== target.classLevel &&
    patch.sectionId === undefined
  ) {
    patch.sectionId = null;
  }
  if (body.password) {
    if (String(body.password).length < 6) {
      return NextResponse.json(
        { error: "Password must be at least 6 characters" },
        { status: 400 },
      );
    }
    patch.passwordHash = await bcrypt.hash(body.password, 10);
  }

  const updated = updateUser(params.id, patch);
  // Someone locked out by wrong passwords can use the new one right away.
  if (patch.passwordHash) clearFailures(accountKey(target.email));
  return NextResponse.json({ user: publicUser(updated) });
}

export async function DELETE(_req, props) {
  const params = await props.params;
  const { user: admin, response } = await requireAdmin();
  if (response) return response;
  const target = findUserById(params.id);
  if (!target)
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (admin.id === params.id) {
    return NextResponse.json(
      { error: "You cannot delete yourself" },
      { status: 400 },
    );
  }
  if (!canTouchUser(admin, target))
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  deleteUser(params.id);
  return NextResponse.json({ ok: true });
}
