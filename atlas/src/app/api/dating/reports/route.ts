import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { getUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { tryRecordAuthAttempt } from "@/server/services/auth-rate-limit.service";

export const runtime = "nodejs";
const inputSchema = z.object({
  targetProfileId: z.string().trim().min(1).max(64),
  reason: z.enum(["HARASSMENT", "FAKE_PROFILE", "SCAM", "INAPPROPRIATE_CONTENT", "OTHER"]),
  details: z.string().max(2000).optional().default(""),
}).strict();
type IdRow = { id: string };

export async function POST(request: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "INVALID_REPORT" }, { status: 400 });

  const allowed = await tryRecordAuthAttempt("dating_report_user", user.id);
  if (!allowed) return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });

  const own = await prisma.$queryRaw<IdRow[]>(Prisma.sql`
    SELECT id FROM dating_profiles WHERE user_id = ${user.id}::uuid AND status = 'ACTIVE' LIMIT 1
  `);
  if (!own[0]) return NextResponse.json({ error: "PROFILE_REQUIRED" }, { status: 403 });
  if (own[0].id === parsed.data.targetProfileId) return NextResponse.json({ error: "SELF_REPORT" }, { status: 400 });

  const target = await prisma.$queryRaw<IdRow[]>(Prisma.sql`
    SELECT id FROM dating_profiles WHERE id = ${parsed.data.targetProfileId} LIMIT 1
  `);
  if (!target.length) return NextResponse.json({ error: "PROFILE_NOT_FOUND" }, { status: 404 });

  const rows = await prisma.$queryRaw<IdRow[]>(Prisma.sql`
    INSERT INTO dating_reports (reporter_profile_id, reported_profile_id, reason, details)
    VALUES (${own[0].id}, ${parsed.data.targetProfileId}, ${parsed.data.reason}, ${parsed.data.details})
    RETURNING id
  `);
  const report = rows[0];
  if (!report) return NextResponse.json({ error: "REPORT_NOT_CREATED" }, { status: 500 });
  return NextResponse.json({ reportId: report.id, status: "OPEN" }, { status: 201 });
}
