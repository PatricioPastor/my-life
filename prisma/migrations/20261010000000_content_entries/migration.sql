-- The content the owner writes from the site: stories, writings, projects and what he is on now, and their media.
-- Expand-only: three new tables and four enums. No existing table, grant or policy is touched.
--
-- Drafts live in their own table (content_drafts) instead of in columns next to the published version. Row-level
-- security decides per row, not per column: a reader who may see a published row may read every column granted on it,
-- so a draft kept in that row would be one careless SELECT away. In its own table, whose only policies require the
-- owner setting, a draft is unreachable for anyone else whatever the code selects, joins or counts. For the same reason
-- the revision (it moves with every autosave) and the time of the last edit are on the draft and not on the entry.

-- CreateEnum
CREATE TYPE "content_facet" AS ENUM ('stories', 'writings', 'projects', 'now');

-- CreateEnum
CREATE TYPE "content_status" AS ENUM ('draft', 'published', 'archived');

-- CreateEnum
CREATE TYPE "content_visibility" AS ENUM ('public', 'approved');

-- CreateEnum
CREATE TYPE "content_asset_kind" AS ENUM ('image', 'video', 'audio');

-- CreateTable: an entry and its published version. The published columns are null until the first publish.
CREATE TABLE "content_entries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "facet" "content_facet" NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "status" "content_status" NOT NULL DEFAULT 'draft'::content_status,
    "visibility" "content_visibility" NOT NULL DEFAULT 'approved'::content_visibility,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "title" VARCHAR(160),
    "date_label" VARCHAR(60),
    "summary" VARCHAR(400),
    "project" JSONB,
    "body" JSONB,
    "asset_ids" UUID[] NOT NULL DEFAULT '{}'::uuid[],
    "published_revision" INTEGER,
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),

    CONSTRAINT "content_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "content_entries_slug_format" CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    CONSTRAINT "content_entries_project_only" CHECK ("project" IS NULL OR "facet" = 'projects'),
    CONSTRAINT "content_entries_body_object" CHECK ("body" IS NULL OR jsonb_typeof("body") = 'object'),
    -- A backstop: the application caps the document at 512 KiB of JSON, and jsonb prints it with more spaces.
    CONSTRAINT "content_entries_body_size" CHECK ("body" IS NULL OR octet_length("body"::text) <= 1048576),
    CONSTRAINT "content_entries_published_complete" CHECK (
        "status" <> 'published'
        OR (
            "title" IS NOT NULL AND "body" IS NOT NULL AND "published_at" IS NOT NULL
            AND ("facet" <> 'projects' OR "project" IS NOT NULL)
        )
    )
);

-- CreateTable: the working copy of an entry, one per entry. Lengths only: a draft may be half written.
CREATE TABLE "content_drafts" (
    "entry_id" UUID NOT NULL,
    "slug" VARCHAR(80),
    "title" VARCHAR(160) NOT NULL DEFAULT '',
    "date_label" VARCHAR(60) NOT NULL DEFAULT '',
    "summary" VARCHAR(400) NOT NULL DEFAULT '',
    "project" JSONB,
    "body" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),

    CONSTRAINT "content_drafts_pkey" PRIMARY KEY ("entry_id"),
    CONSTRAINT "content_drafts_body_object" CHECK (jsonb_typeof("body") = 'object'),
    CONSTRAINT "content_drafts_body_size" CHECK (octet_length("body"::text) <= 1048576),
    CONSTRAINT "content_drafts_revision_positive" CHECK ("revision" > 0)
);

-- CreateTable: a file on Cloudinary. Always `authenticated` (it needs a signed URL): an entry can turn restricted at
-- any time, and a file anyone can fetch by its public id could not follow it.
CREATE TABLE "content_assets" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "kind" "content_asset_kind" NOT NULL,
    "public_id" VARCHAR(255) NOT NULL,
    "delivery_type" VARCHAR(20) NOT NULL DEFAULT 'authenticated',
    "format" VARCHAR(10) NOT NULL,
    "bytes" INTEGER NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "duration_ms" INTEGER,
    "alt" VARCHAR(300) NOT NULL DEFAULT '',
    "caption" VARCHAR(300) NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),

    CONSTRAINT "content_assets_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "content_assets_delivery_type" CHECK ("delivery_type" = 'authenticated'),
    CONSTRAINT "content_assets_bytes_positive" CHECK ("bytes" > 0),
    CONSTRAINT "content_assets_size_positive" CHECK ("width" > 0 AND "height" > 0),
    CONSTRAINT "content_assets_duration_positive" CHECK ("duration_ms" > 0),
    -- A picture has a size, an audio has a duration, a video has both.
    CONSTRAINT "content_assets_kind_measures" CHECK (
        ("width" IS NOT NULL) = ("kind" IN ('image', 'video'))
        AND ("height" IS NOT NULL) = ("kind" IN ('image', 'video'))
        AND ("duration_ms" IS NOT NULL) = ("kind" IN ('video', 'audio'))
    )
);

-- CreateIndex
CREATE UNIQUE INDEX "content_entries_facet_slug_key" ON "content_entries"("facet", "slug");

-- CreateIndex
CREATE INDEX "content_entries_facet_sort_order_idx" ON "content_entries"("facet", "sort_order");

-- CreateIndex: the asset policy asks which entries carry an asset.
CREATE INDEX "content_entries_asset_ids_idx" ON "content_entries" USING GIN ("asset_ids");

-- CreateIndex
CREATE UNIQUE INDEX "content_assets_public_id_key" ON "content_assets"("public_id");

-- AddForeignKey
ALTER TABLE "content_drafts" ADD CONSTRAINT "content_drafts_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "content_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ----------------------------------------------------------------------------
-- Grants (app_user only)
--
-- Writes are per column, and there is no DELETE: archiving hides an entry. An entry always starts as a restricted
-- draft, because status and visibility are not in the INSERT list and come from their defaults. The id, the facet and
-- the creation date never change; neither does which entry a draft belongs to, nor which file an asset is.
-- ----------------------------------------------------------------------------
GRANT SELECT ON "content_entries" TO app_user;
GRANT INSERT ("facet", "slug", "sort_order") ON "content_entries" TO app_user;
GRANT UPDATE (
  "slug", "status", "visibility", "sort_order", "title", "date_label", "summary", "project", "body", "asset_ids",
  "published_revision", "published_at", "updated_at"
) ON "content_entries" TO app_user;

GRANT SELECT ON "content_drafts" TO app_user;
GRANT INSERT ("entry_id", "slug", "title", "date_label", "summary", "project", "body") ON "content_drafts" TO app_user;
GRANT UPDATE ("slug", "title", "date_label", "summary", "project", "body", "revision", "updated_at")
  ON "content_drafts" TO app_user;

GRANT SELECT ON "content_assets" TO app_user;
GRANT INSERT ("kind", "public_id", "format", "bytes", "width", "height", "duration_ms", "alt", "caption")
  ON "content_assets" TO app_user;
GRANT UPDATE ("alt", "caption") ON "content_assets" TO app_user;

-- ----------------------------------------------------------------------------
-- Row-level security
--
-- Two transaction-local settings, both made by src/shared/db/with-visitor.ts:
--   app.handle  the approved visitor (withVisitor), as in the memory tables. Unset or '' is a guest.
--   app.owner   'on' only in withOwner, which needs the result of currentOwner(): an approved account whose is_owner
--               flag was just read from the database.
-- Unset, app.owner is NULL (or '' after a transaction on a pooled connection), and neither equals 'on'.
-- ----------------------------------------------------------------------------
ALTER TABLE "content_entries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "content_entries" FORCE ROW LEVEL SECURITY;
ALTER TABLE "content_drafts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "content_drafts" FORCE ROW LEVEL SECURITY;
ALTER TABLE "content_assets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "content_assets" FORCE ROW LEVEL SECURITY;

-- Published entries: public ones for anyone, the rest for an approved visitor. Everything for the owner.
CREATE POLICY content_entries_select ON "content_entries"
  FOR SELECT TO app_user
  USING (
    current_setting('app.owner', true) = 'on'
    OR (
      status = 'published'
      AND (visibility = 'public' OR NULLIF(current_setting('app.handle', true), '') IS NOT NULL)
    )
  );
CREATE POLICY content_entries_insert ON "content_entries"
  FOR INSERT TO app_user WITH CHECK (current_setting('app.owner', true) = 'on');
CREATE POLICY content_entries_update ON "content_entries"
  FOR UPDATE TO app_user
  USING (current_setting('app.owner', true) = 'on') WITH CHECK (current_setting('app.owner', true) = 'on');

-- Drafts: the owner's alone.
CREATE POLICY content_drafts_select ON "content_drafts"
  FOR SELECT TO app_user USING (current_setting('app.owner', true) = 'on');
CREATE POLICY content_drafts_insert ON "content_drafts"
  FOR INSERT TO app_user WITH CHECK (current_setting('app.owner', true) = 'on');
CREATE POLICY content_drafts_update ON "content_drafts"
  FOR UPDATE TO app_user
  USING (current_setting('app.owner', true) = 'on') WITH CHECK (current_setting('app.owner', true) = 'on');

-- Assets: readable through an entry the reader can read. asset_ids is what the PUBLISHED version of an entry uses,
-- replaced whole in the same UPDATE that publishes it, so an asset taken out of an entry stops being readable at once
-- (a join table would need rows removed, and nobody has DELETE here). The subquery runs as app_user, so
-- content_entries_select already limits it; the status is restated so the owner setting is not the only reason.
CREATE POLICY content_assets_select ON "content_assets"
  FOR SELECT TO app_user
  USING (
    current_setting('app.owner', true) = 'on'
    OR EXISTS (
      SELECT 1 FROM "content_entries" AS entry
      WHERE entry.asset_ids @> ARRAY["content_assets"."id"] AND entry.status = 'published'
    )
  );
CREATE POLICY content_assets_insert ON "content_assets"
  FOR INSERT TO app_user WITH CHECK (current_setting('app.owner', true) = 'on');
CREATE POLICY content_assets_update ON "content_assets"
  FOR UPDATE TO app_user
  USING (current_setting('app.owner', true) = 'on') WITH CHECK (current_setting('app.owner', true) = 'on');
