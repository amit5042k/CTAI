import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { requireSuperadmin } from "@/lib/adminGuard";
import { accountKey, clearFailures } from "@/lib/rateLimit";
import { isBlank } from "@/lib/validate";
import {
  findUserById,
  updateUser,
  deleteUser,
  findSchoolById,
  publicUser,
} from "@/lib/db";

export async function PATCH(req, props) {
  const params = await props.params;
  const { response } = await requireSuperadmin();
  if (response) return response;
  const target = findUserById(params.id);
  if (!target || target.role !== "admin")
    return NextResponse.json({ error: "Admin not found" }, { status: 404 });

  const body = await req.json();
  const patch = {};
  if (body.name !== undefined) {
    if (isBlank(body.name))
      return NextResponse.json({ error: "Name is required" }, { status: 400 });
    patch.name = String(body.name).trim();
  }
  if (body.schoolId !== undefined) {
    if (body.schoolId === null) patch.schoolId = null;
    else if (!findSchoolById(body.schoolId))
      return NextResponse.json({ error: "Unknown school" }, { status: 400 });
    else patch.schoolId = body.schoolId;
  }
  if (body.password) {
    if (String(body.password).length < 8)
      return NextResponse.json(
        { error: "Admin password must be at least 8 characters" },
        { status: 400 },
      );
    patch.passwordHash = await bcrypt.hash(body.password, 10);
  }
  const updated = updateUser(params.id, patch);
  // Someone locked out by wrong passwords can use the new one right away.
  if (patch.passwordHash) clearFailures(accountKey(target.email));
  return NextResponse.json({ user: publicUser(updated) });
}

export async function DELETE(_req, props) {
  const params = await props.params;
  const { user: actor, response } = await requireSuperadmin();
  if (response) return response;
  if (actor.id === params.id)
    return NextResponse.json(
      { error: "You cannot delete yourself" },
      { status: 400 },
    );
  const target = findUserById(params.id);
  if (!target || target.role !== "admin")
    return NextResponse.json({ error: "Admin not found" }, { status: 404 });
  deleteUser(params.id);
  return NextResponse.json({ ok: true });
}
