import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { getUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

const profileInput = z.object({
  displayName: z.string().trim().min(2).max(40),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  bio: z.string().max(500).optional().default(""),
  city: z.string().trim().max(100).optional().nullable(),
  countryCode: z.string().regex(/^[A-Za-z]{2}$/).optional().nullable(),
}).strict();

function isAdult(birthDate: string) {
  const date = new Date(`${birthDate}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== birthDate) {
    return false;
  }

  const today = new Date();
  let age = today.getUTCFullYear() - date.getUTCFullYear();
  const monthDifference = today.getUTCMonth() - date.getUTCMonth();
  if (
    monthDifference < 0 ||
    (monthDifference === 0 && today.getUTCDate() < date.getUTCDate())
  ) {
    age -= 1;
  }
  return age >= 18 && date <= today;
}

type DatingProfileRow = {
  id: string;
  display_name: string;
  birth_date: string;
  bio: string;
  city: string | null;
  country_code: string | null;
  status: string;
  visibility: string;
  created_at: Date;
  updated_at: Date;
};

export async function GET() {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const rows = await prisma.$queryRaw<DatingProfileRow[]>(Prisma.sql`
    SELECT id, display_name, to_char(birth_date, 'YYYY-MM-DD') AS birth_date,
           bio, city, country_code, status, visibility, created_at, updated_at
    FROM dating_profiles
    WHERE user_id = ${user.id}::uuid
    LIMIT 1
  `);

  return NextResponse.json({ profile: rows[0] ?? null });
}

export async function PUT(request: Request) {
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

  const parsed = profileInput.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "INVALID_PROFILE", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  if (!isAdult(parsed.data.birthDate)) {
    return NextResponse.json(
      { error: "AGE_REQUIREMENT", message: "Cevoryn Dating is for adults aged 18 and over." },
      { status: 400 }
    );
  }

  const { displayName, birthDate, bio, city, countryCode } = parsed.data;
  const rows = await prisma.$queryRaw<DatingProfileRow[]>(Prisma.sql`
    INSERT INTO dating_profiles
      (user_id, display_name, birth_date, bio, city, country_code)
    VALUES
      (${user.id}::uuid, ${displayName}, ${birthDate}::date, ${bio},
       ${city ?? null}, ${countryCode?.toUpperCase() ?? null})
    ON CONFLICT (user_id) DO UPDATE SET
      display_name = EXCLUDED.display_name,
      birth_date = EXCLUDED.birth_date,
      bio = EXCLUDED.bio,
      city = EXCLUDED.city,
      country_code = EXCLUDED.country_code,
      updated_at = CURRENT_TIMESTAMP
    RETURNING id, display_name, to_char(birth_date, 'YYYY-MM-DD') AS birth_date,
              bio, city, country_code, status, visibility, created_at, updated_at
  `);

  return NextResponse.json({ profile: rows[0] }, { status: 200 });
}
