import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { getUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

const querySchema = z.object({
  city: z.string().trim().min(1).max(100).optional(),
  limit: z.coerce.number().int().min(1).max(30).default(20),
  offset: z.coerce.number().int().min(0).max(10000).default(0),
});

type DiscoveryRow = {
  id: string;
  display_name: string;
  birth_date: Date;
  bio: string;
  city: string | null;
  country_code: string | null;
};

export async function GET(request: Request) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const url = new URL(request.url);
  const parsed = querySchema.safeParse({
    city: url.searchParams.get("city") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined,
    offset: url.searchParams.get("offset") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_QUERY" }, { status: 400 });
  }

  const own = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT id
    FROM dating_profiles
    WHERE user_id = ${user.id}::uuid AND status = 'ACTIVE'
    LIMIT 1
  `);
  if (!own[0]) {
    return NextResponse.json({ error: "PROFILE_REQUIRED" }, { status: 403 });
  }

  const cityFilter = parsed.data.city
    ? Prisma.sql`AND LOWER(candidate.city) = LOWER(${parsed.data.city})`
    : Prisma.empty;

  const rows = await prisma.$queryRaw<DiscoveryRow[]>(Prisma.sql`
    SELECT
      candidate.id,
      candidate.display_name,
      candidate.birth_date,
      candidate.bio,
      candidate.city,
      candidate.country_code
    FROM dating_profiles candidate
    LEFT JOIN dating_preferences preference
      ON preference.profile_id = ${own[0].id}
    WHERE candidate.id <> ${own[0].id}
      AND candidate.status = 'ACTIVE'
      AND candidate.visibility = 'VISIBLE'
      AND EXTRACT(YEAR FROM age(CURRENT_DATE, candidate.birth_date))
        BETWEEN COALESCE(preference.min_age, 18) AND COALESCE(preference.max_age, 99)
      ${cityFilter}
      AND NOT EXISTS (
        SELECT 1 FROM dating_blocks block
        WHERE (block.blocker_profile_id = ${own[0].id} AND block.blocked_profile_id = candidate.id)
           OR (block.blocker_profile_id = candidate.id AND block.blocked_profile_id = ${own[0].id})
      )
      AND NOT EXISTS (
        SELECT 1 FROM dating_likes like_record
        WHERE like_record.from_profile_id = ${own[0].id}
          AND like_record.to_profile_id = candidate.id
      )
      AND NOT EXISTS (
        SELECT 1 FROM dating_matches match_record
        WHERE match_record.status = 'ACTIVE'
          AND ((match_record.profile_a_id = ${own[0].id} AND match_record.profile_b_id = candidate.id)
            OR (match_record.profile_a_id = candidate.id AND match_record.profile_b_id = ${own[0].id}))
      )
    ORDER BY candidate.created_at DESC, candidate.id
    LIMIT ${parsed.data.limit}
    OFFSET ${parsed.data.offset}
  `);

  const today = new Date();
  const profiles = rows.map((row) => {
    const birthDate = new Date(row.birth_date);
    let age = today.getFullYear() - birthDate.getFullYear();
    const beforeBirthday =
      today.getMonth() < birthDate.getMonth() ||
      (today.getMonth() === birthDate.getMonth() && today.getDate() < birthDate.getDate());
    if (beforeBirthday) age -= 1;

    return {
      id: row.id,
      displayName: row.display_name,
      age,
      bio: row.bio,
      city: row.city,
      countryCode: row.country_code,
    };
  });

  return NextResponse.json({
    profiles,
    pagination: {
      limit: parsed.data.limit,
      offset: parsed.data.offset,
      hasMore: rows.length === parsed.data.limit,
    },
  });
}
