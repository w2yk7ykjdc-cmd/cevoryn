import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { getUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { tryRecordAuthAttempt } from "@/server/services/auth-rate-limit.service";

export const runtime = "nodejs";

const inputSchema = z.object({
  matchId: z.string().trim().min(1).max(64),
  body: z.string().trim().min(1).max(2000),
}).strict();

type ProfileRow = { id: string };
type MessageRow = {
  id: string;
  match_id: string;
  sender_profile_id: string;
  body: string;
  created_at: Date;
};

async function getActiveProfileId(userId: string) {
  const rows = await prisma.$queryRaw<ProfileRow[]>(Prisma.sql`
    SELECT id FROM dating_profiles
    WHERE user_id = ${userId}::uuid AND status = 'ACTIVE'
    LIMIT 1
  `);
  return rows[0]?.id ?? null;
}

export async function GET(request: Request) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const matchId = new URL(request.url).searchParams.get("matchId");
  if (!matchId || matchId.length > 64) {
    return NextResponse.json({ error: "INVALID_MATCH_ID" }, { status: 400 });
  }

  const profileId = await getActiveProfileId(user.id);
  if (!profileId) {
    return NextResponse.json({ error: "PROFILE_REQUIRED" }, { status: 403 });
  }

  const rows = await prisma.$queryRaw<MessageRow[]>(Prisma.sql`
    SELECT m.id, m.match_id, m.sender_profile_id, m.body, m.created_at
    FROM dating_messages m
    INNER JOIN dating_matches mt ON mt.id = m.match_id
    WHERE mt.id = ${matchId}
      AND mt.status = 'ACTIVE'
      AND (${profileId} = mt.profile_a_id OR ${profileId} = mt.profile_b_id)
      AND NOT EXISTS (
        SELECT 1 FROM dating_blocks b
        WHERE (b.blocker_profile_id = mt.profile_a_id AND b.blocked_profile_id = mt.profile_b_id)
           OR (b.blocker_profile_id = mt.profile_b_id AND b.blocked_profile_id = mt.profile_a_id)
      )
    ORDER BY m.created_at DESC
    LIMIT 50
  `);

  return NextResponse.json({ messages: rows.reverse() });
}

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
    return NextResponse.json({ error: "INVALID_MESSAGE" }, { status: 400 });
  }

  const profileId = await getActiveProfileId(user.id);
  if (!profileId) {
    return NextResponse.json({ error: "PROFILE_REQUIRED" }, { status: 403 });
  }

  const allowed = await tryRecordAuthAttempt("dating_message_user", user.id);
  if (!allowed) {
    return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  }

  const rows = await prisma.$transaction(async (tx) => {
    // Lock the match row so a concurrent block/unmatch cannot race a message insert.
    const matches = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT mt.id
      FROM dating_matches mt
      WHERE mt.id = ${parsed.data.matchId}
        AND mt.status = 'ACTIVE'
        AND (${profileId} = mt.profile_a_id OR ${profileId} = mt.profile_b_id)
      FOR UPDATE
    `);
    if (!matches.length) return [];

    const blocks = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT id FROM dating_blocks b
      WHERE (b.blocker_profile_id = (SELECT profile_a_id FROM dating_matches WHERE id = ${parsed.data.matchId})
             AND b.blocked_profile_id = (SELECT profile_b_id FROM dating_matches WHERE id = ${parsed.data.matchId}))
         OR (b.blocker_profile_id = (SELECT profile_b_id FROM dating_matches WHERE id = ${parsed.data.matchId})
             AND b.blocked_profile_id = (SELECT profile_a_id FROM dating_matches WHERE id = ${parsed.data.matchId}))
      LIMIT 1
    `);
    if (blocks.length) return [];

    return tx.$queryRaw<MessageRow[]>(Prisma.sql`
      INSERT INTO dating_messages (match_id, sender_profile_id, body)
      VALUES (${parsed.data.matchId}, ${profileId}, ${parsed.data.body})
      RETURNING id, match_id, sender_profile_id, body, created_at
    `);
  });

  if (!rows.length) {
    return NextResponse.json(
      { error: "ACTIVE_MATCH_REQUIRED" },
      { status: 403 }
    );
  }

  return NextResponse.json({ message: rows[0] }, { status: 201 });
}
