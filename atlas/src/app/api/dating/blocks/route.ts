import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { getUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { tryRecordAuthAttempt } from "@/server/services/auth-rate-limit.service";

export const runtime = "nodejs";
const inputSchema = z.object({ targetProfileId: z.string().trim().min(1).max(64) }).strict();
type IdRow = { id: string };

async function ownProfile(userId: string) {
  const rows = await prisma.$queryRaw<IdRow[]>(Prisma.sql`
    SELECT id FROM dating_profiles WHERE user_id = ${userId}::uuid AND status = 'ACTIVE' LIMIT 1
  `);
  return rows[0]?.id ?? null;
}

export async function POST(request: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400 });
  const allowed = await tryRecordAuthAttempt("dating_block_user", user.id);
  if (!allowed) return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  const profileId = await ownProfile(user.id);
  if (!profileId) return NextResponse.json({ error: "PROFILE_REQUIRED" }, { status: 403 });
  if (profileId === parsed.data.targetProfileId) return NextResponse.json({ error: "SELF_BLOCK" }, { status: 400 });

  const success = await prisma.$transaction(async (tx) => {
    const target = await tx.$queryRaw<IdRow[]>(Prisma.sql`
      SELECT id FROM dating_profiles WHERE id = ${parsed.data.targetProfileId} LIMIT 1
    `);
    if (!target.length) return false;
    // Share the match-row lock with message POST so block and send cannot race.
    await tx.$queryRaw<IdRow[]>(Prisma.sql`
      SELECT id FROM dating_matches
      WHERE status = 'ACTIVE'
        AND ((profile_a_id = ${profileId} AND profile_b_id = ${parsed.data.targetProfileId})
          OR (profile_a_id = ${parsed.data.targetProfileId} AND profile_b_id = ${profileId}))
      FOR UPDATE
    `);
    await tx.$executeRaw(Prisma.sql`
      INSERT INTO dating_blocks (blocker_profile_id, blocked_profile_id)
      VALUES (${profileId}, ${parsed.data.targetProfileId})
      ON CONFLICT (blocker_profile_id, blocked_profile_id) DO NOTHING
    `);
    await tx.$executeRaw(Prisma.sql`
      UPDATE dating_matches SET status = 'UNMATCHED', updated_at = CURRENT_TIMESTAMP
      WHERE status = 'ACTIVE'
        AND ((profile_a_id = ${profileId} AND profile_b_id = ${parsed.data.targetProfileId})
          OR (profile_a_id = ${parsed.data.targetProfileId} AND profile_b_id = ${profileId}))
    `);
    return true;
  });
  if (!success) return NextResponse.json({ error: "PROFILE_NOT_FOUND" }, { status: 404 });
  return NextResponse.json({ blocked: true });
}

export async function DELETE(request: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400 });
  const profileId = await ownProfile(user.id);
  if (!profileId) return NextResponse.json({ error: "PROFILE_REQUIRED" }, { status: 403 });
  await prisma.$executeRaw(Prisma.sql`
    DELETE FROM dating_blocks WHERE blocker_profile_id = ${profileId}
      AND blocked_profile_id = ${parsed.data.targetProfileId}
  `);
  return NextResponse.json({ blocked: false });
}
