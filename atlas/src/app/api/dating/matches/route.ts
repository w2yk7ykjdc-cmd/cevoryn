import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";

import { getUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

type MatchRow = {
  id: string;
  peer_profile_id: string;
  peer_display_name: string;
  peer_city: string | null;
  matched_at: Date;
  last_message: string | null;
  last_message_at: Date | null;
};

export async function GET() {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const own = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT id FROM dating_profiles
    WHERE user_id = ${user.id}::uuid AND status = 'ACTIVE'
    LIMIT 1
  `);
  if (!own[0]) return NextResponse.json({ error: "PROFILE_REQUIRED" }, { status: 403 });

  const rows = await prisma.$queryRaw<MatchRow[]>(Prisma.sql`
    SELECT
      mt.id,
      CASE WHEN mt.profile_a_id = ${own[0].id} THEN peer_b.id ELSE peer_a.id END AS peer_profile_id,
      CASE WHEN mt.profile_a_id = ${own[0].id} THEN peer_b.display_name ELSE peer_a.display_name END AS peer_display_name,
      CASE WHEN mt.profile_a_id = ${own[0].id} THEN peer_b.city ELSE peer_a.city END AS peer_city,
      mt.created_at AS matched_at,
      latest.body AS last_message,
      latest.created_at AS last_message_at
    FROM dating_matches mt
    JOIN dating_profiles peer_a ON peer_a.id = mt.profile_a_id
    JOIN dating_profiles peer_b ON peer_b.id = mt.profile_b_id
    LEFT JOIN LATERAL (
      SELECT body, created_at FROM dating_messages
      WHERE match_id = mt.id ORDER BY created_at DESC LIMIT 1
    ) latest ON true
    WHERE mt.status = 'ACTIVE'
      AND (${own[0].id} = mt.profile_a_id OR ${own[0].id} = mt.profile_b_id)
      AND peer_a.status = 'ACTIVE' AND peer_b.status = 'ACTIVE'
      AND NOT EXISTS (
        SELECT 1 FROM dating_blocks b
        WHERE (b.blocker_profile_id = mt.profile_a_id AND b.blocked_profile_id = mt.profile_b_id)
           OR (b.blocker_profile_id = mt.profile_b_id AND b.blocked_profile_id = mt.profile_a_id)
      )
    ORDER BY COALESCE(latest.created_at, mt.created_at) DESC
    LIMIT 100
  `);

  return NextResponse.json({ matches: rows });
}
