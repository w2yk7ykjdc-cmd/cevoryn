import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { getUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { tryRecordAuthAttempt } from "@/server/services/auth-rate-limit.service";

export const runtime = "nodejs";

const inputSchema = z.object({
  targetProfileId: z.string().trim().min(1).max(64),
}).strict();

type IdRow = { id: string };
type MatchRow = { id: string; created_at: Date };

export async function POST(request: Request) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400 });
  }

  const allowed = await tryRecordAuthAttempt("dating_like_user", user.id);
  if (!allowed) {
    return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  }

  const result = await prisma.$transaction(async (tx) => {
    const ownProfiles = await tx.$queryRaw<IdRow[]>(Prisma.sql`
      SELECT id FROM dating_profiles
      WHERE user_id = ${user.id}::uuid AND status = 'ACTIVE'
      LIMIT 1
    `);
    const targetProfiles = await tx.$queryRaw<IdRow[]>(Prisma.sql`
      SELECT id FROM dating_profiles
      WHERE id = ${parsed.data.targetProfileId}
        AND status = 'ACTIVE' AND visibility = 'VISIBLE'
      LIMIT 1
    `);

    const own = ownProfiles[0];
    const target = targetProfiles[0];
    if (!own || !target) return { error: "PROFILE_NOT_FOUND" as const };
    if (own.id === target.id) return { error: "SELF_LIKE" as const };

    const blocks = await tx.$queryRaw<IdRow[]>(Prisma.sql`
      SELECT id FROM dating_blocks
      WHERE (blocker_profile_id = ${own.id} AND blocked_profile_id = ${target.id})
         OR (blocker_profile_id = ${target.id} AND blocked_profile_id = ${own.id})
      LIMIT 1
    `);
    if (blocks.length) return { error: "INTERACTION_NOT_ALLOWED" as const };

    await tx.$executeRaw(Prisma.sql`
      INSERT INTO dating_likes (from_profile_id, to_profile_id)
      VALUES (${own.id}, ${target.id})
      ON CONFLICT (from_profile_id, to_profile_id) DO NOTHING
    `);

    const reciprocal = await tx.$queryRaw<IdRow[]>(Prisma.sql`
      SELECT id FROM dating_likes
      WHERE from_profile_id = ${target.id} AND to_profile_id = ${own.id}
      LIMIT 1
    `);

    if (!reciprocal.length) return { matched: false as const };

    const matches = await tx.$queryRaw<MatchRow[]>(Prisma.sql`
      INSERT INTO dating_matches (profile_a_id, profile_b_id)
      VALUES (LEAST(${own.id}, ${target.id}), GREATEST(${own.id}, ${target.id}))
      ON CONFLICT (profile_a_id, profile_b_id)
      DO UPDATE SET status = 'ACTIVE', updated_at = CURRENT_TIMESTAMP
      RETURNING id, created_at
    `);

    return { matched: true as const, match: matches[0] };
  });

  if ("error" in result) {
    const status = result.error === "PROFILE_NOT_FOUND" ? 404 : 400;
    return NextResponse.json({ error: result.error }, { status });
  }

  return NextResponse.json(result);
}
