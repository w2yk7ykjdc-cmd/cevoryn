-- Cevoryn Dating core. Additive only: legacy B2B and Romance tables remain untouched.
CREATE TYPE "DatingProfileStatus" AS ENUM ('ACTIVE', 'PAUSED', 'SUSPENDED');
CREATE TYPE "DatingProfileVisibility" AS ENUM ('VISIBLE', 'HIDDEN');
CREATE TYPE "DatingPhotoStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
CREATE TYPE "DatingMatchStatus" AS ENUM ('ACTIVE', 'UNMATCHED');
CREATE TYPE "DatingReportStatus" AS ENUM ('OPEN', 'UNDER_REVIEW', 'RESOLVED', 'DISMISSED');

CREATE TABLE "dating_profiles" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "user_id" UUID NOT NULL,
  "display_name" VARCHAR(40) NOT NULL,
  "birth_date" DATE NOT NULL,
  "bio" VARCHAR(500) NOT NULL DEFAULT '',
  "city" VARCHAR(100),
  "country_code" CHAR(2),
  "status" "DatingProfileStatus" NOT NULL DEFAULT 'ACTIVE',
  "visibility" "DatingProfileVisibility" NOT NULL DEFAULT 'VISIBLE',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "dating_profiles_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "dating_profiles_display_name_length" CHECK (char_length(trim("display_name")) BETWEEN 2 AND 40),
  CONSTRAINT "dating_profiles_bio_length" CHECK (char_length("bio") <= 500),
  CONSTRAINT "dating_profiles_country_code_format" CHECK ("country_code" IS NULL OR "country_code" ~ '^[A-Z]{2}$')
);
CREATE UNIQUE INDEX "dating_profiles_user_id_key" ON "dating_profiles"("user_id");
CREATE INDEX "dating_profiles_discovery_idx" ON "dating_profiles"("status", "visibility", "country_code", "city");

CREATE TABLE "dating_photos" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "profile_id" TEXT NOT NULL,
  "storage_key" TEXT NOT NULL,
  "sort_order" SMALLINT NOT NULL DEFAULT 0,
  "status" "DatingPhotoStatus" NOT NULL DEFAULT 'PENDING',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "dating_photos_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "dating_photos_sort_order" CHECK ("sort_order" BETWEEN 0 AND 5),
  CONSTRAINT "dating_photos_profile_storage_key_key" UNIQUE ("profile_id", "storage_key")
);
CREATE INDEX "dating_photos_profile_status_idx" ON "dating_photos"("profile_id", "status");
ALTER TABLE "dating_photos" ADD CONSTRAINT "dating_photos_profile_id_fkey"
  FOREIGN KEY ("profile_id") REFERENCES "dating_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "dating_preferences" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "profile_id" TEXT NOT NULL,
  "min_age" SMALLINT NOT NULL DEFAULT 30,
  "max_age" SMALLINT NOT NULL DEFAULT 99,
  "max_distance_km" INTEGER NOT NULL DEFAULT 100,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "dating_preferences_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "dating_preferences_profile_id_key" UNIQUE ("profile_id"),
  CONSTRAINT "dating_preferences_age_range" CHECK ("min_age" BETWEEN 18 AND 99 AND "max_age" BETWEEN "min_age" AND 99),
  CONSTRAINT "dating_preferences_distance" CHECK ("max_distance_km" BETWEEN 1 AND 1000)
);
ALTER TABLE "dating_preferences" ADD CONSTRAINT "dating_preferences_profile_id_fkey"
  FOREIGN KEY ("profile_id") REFERENCES "dating_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "dating_likes" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "from_profile_id" TEXT NOT NULL,
  "to_profile_id" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "dating_likes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "dating_likes_distinct_profiles" CHECK ("from_profile_id" <> "to_profile_id"),
  CONSTRAINT "dating_likes_pair_key" UNIQUE ("from_profile_id", "to_profile_id")
);
CREATE INDEX "dating_likes_to_profile_created_idx" ON "dating_likes"("to_profile_id", "created_at");
ALTER TABLE "dating_likes" ADD CONSTRAINT "dating_likes_from_profile_id_fkey"
  FOREIGN KEY ("from_profile_id") REFERENCES "dating_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "dating_likes" ADD CONSTRAINT "dating_likes_to_profile_id_fkey"
  FOREIGN KEY ("to_profile_id") REFERENCES "dating_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "dating_matches" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "profile_a_id" TEXT NOT NULL,
  "profile_b_id" TEXT NOT NULL,
  "status" "DatingMatchStatus" NOT NULL DEFAULT 'ACTIVE',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "dating_matches_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "dating_matches_ordered_pair" CHECK ("profile_a_id" < "profile_b_id"),
  CONSTRAINT "dating_matches_pair_key" UNIQUE ("profile_a_id", "profile_b_id")
);
CREATE INDEX "dating_matches_profile_a_status_idx" ON "dating_matches"("profile_a_id", "status");
CREATE INDEX "dating_matches_profile_b_status_idx" ON "dating_matches"("profile_b_id", "status");
ALTER TABLE "dating_matches" ADD CONSTRAINT "dating_matches_profile_a_id_fkey"
  FOREIGN KEY ("profile_a_id") REFERENCES "dating_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "dating_matches" ADD CONSTRAINT "dating_matches_profile_b_id_fkey"
  FOREIGN KEY ("profile_b_id") REFERENCES "dating_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "dating_messages" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "match_id" TEXT NOT NULL,
  "sender_profile_id" TEXT NOT NULL,
  "body" VARCHAR(2000) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "dating_messages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "dating_messages_body_length" CHECK (char_length(trim("body")) BETWEEN 1 AND 2000)
);
CREATE INDEX "dating_messages_match_created_idx" ON "dating_messages"("match_id", "created_at");
ALTER TABLE "dating_messages" ADD CONSTRAINT "dating_messages_match_id_fkey"
  FOREIGN KEY ("match_id") REFERENCES "dating_matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "dating_messages" ADD CONSTRAINT "dating_messages_sender_profile_id_fkey"
  FOREIGN KEY ("sender_profile_id") REFERENCES "dating_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "dating_blocks" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "blocker_profile_id" TEXT NOT NULL,
  "blocked_profile_id" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "dating_blocks_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "dating_blocks_distinct_profiles" CHECK ("blocker_profile_id" <> "blocked_profile_id"),
  CONSTRAINT "dating_blocks_pair_key" UNIQUE ("blocker_profile_id", "blocked_profile_id")
);
CREATE INDEX "dating_blocks_blocked_profile_idx" ON "dating_blocks"("blocked_profile_id");
ALTER TABLE "dating_blocks" ADD CONSTRAINT "dating_blocks_blocker_profile_id_fkey"
  FOREIGN KEY ("blocker_profile_id") REFERENCES "dating_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "dating_blocks" ADD CONSTRAINT "dating_blocks_blocked_profile_id_fkey"
  FOREIGN KEY ("blocked_profile_id") REFERENCES "dating_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "dating_reports" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "reporter_profile_id" TEXT NOT NULL,
  "reported_profile_id" TEXT NOT NULL,
  "reason" VARCHAR(80) NOT NULL,
  "details" VARCHAR(2000) NOT NULL DEFAULT '',
  "status" "DatingReportStatus" NOT NULL DEFAULT 'OPEN',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "dating_reports_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "dating_reports_distinct_profiles" CHECK ("reporter_profile_id" <> "reported_profile_id")
);
CREATE INDEX "dating_reports_status_created_idx" ON "dating_reports"("status", "created_at");
ALTER TABLE "dating_reports" ADD CONSTRAINT "dating_reports_reporter_profile_id_fkey"
  FOREIGN KEY ("reporter_profile_id") REFERENCES "dating_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "dating_reports" ADD CONSTRAINT "dating_reports_reported_profile_id_fkey"
  FOREIGN KEY ("reported_profile_id") REFERENCES "dating_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
