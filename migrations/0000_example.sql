CREATE TABLE "example_holds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"collection" text NOT NULL,
	"entry_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "example_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"contact_id" uuid,
	"account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "example_profiles" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"nickname" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "example_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text,
	"slug" text,
	"card" jsonb,
	"status" "entry_status" DEFAULT 'draft' NOT NULL,
	"latest_version_id" uuid,
	"published_version_id" uuid,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	CONSTRAINT "example_notes_slug_unique" UNIQUE("slug"),
	CONSTRAINT "example_notes_published_version" CHECK ("example_notes"."status" <> 'published' or "example_notes"."published_version_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "example_notes_locales" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"locale" text NOT NULL,
	"parent_id" uuid NOT NULL,
	"title" text,
	"slug" text
);
--> statement-breakpoint
CREATE TABLE "example_notes_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_note" text,
	"version_author_id" uuid,
	"version_created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"parent_id" uuid NOT NULL,
	"title" text,
	"slug" text,
	"card" jsonb
);
--> statement-breakpoint
CREATE TABLE "example_notes_versions_locales" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"locale" text NOT NULL,
	"parent_id" uuid NOT NULL,
	"title" text,
	"slug" text
);
--> statement-breakpoint
ALTER TABLE "example_items" ADD CONSTRAINT "example_items_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "example_items" ADD CONSTRAINT "example_items_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "example_profiles" ADD CONSTRAINT "example_profiles_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "example_notes" ADD CONSTRAINT "example_notes_latest_version_id_example_notes_versions_id_fk" FOREIGN KEY ("latest_version_id") REFERENCES "public"."example_notes_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "example_notes" ADD CONSTRAINT "example_notes_published_version_id_example_notes_versions_id_fk" FOREIGN KEY ("published_version_id") REFERENCES "public"."example_notes_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "example_notes" ADD CONSTRAINT "example_notes_created_by_team_members_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."team_members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "example_notes" ADD CONSTRAINT "example_notes_updated_by_team_members_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."team_members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "example_notes_locales" ADD CONSTRAINT "example_notes_locales_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."example_notes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "example_notes_versions" ADD CONSTRAINT "example_notes_versions_version_author_id_team_members_id_fk" FOREIGN KEY ("version_author_id") REFERENCES "public"."team_members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "example_notes_versions" ADD CONSTRAINT "example_notes_versions_parent_id_example_notes_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."example_notes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "example_notes_versions_locales" ADD CONSTRAINT "example_notes_versions_locales_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."example_notes_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "example_items_contact_id_idx" ON "example_items" USING btree ("contact_id");--> statement-breakpoint
CREATE INDEX "example_items_account_id_idx" ON "example_items" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "example_notes_title_idx" ON "example_notes" USING btree ("title");--> statement-breakpoint
CREATE INDEX "example_notes_status_idx" ON "example_notes" USING btree ("status");--> statement-breakpoint
CREATE INDEX "example_notes_updated_at_idx" ON "example_notes" USING btree ("updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "example_notes_published_version_unique" ON "example_notes" USING btree ("published_version_id") WHERE "example_notes"."published_version_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "example_notes_locales_parent_locale_unique" ON "example_notes_locales" USING btree ("parent_id","locale");--> statement-breakpoint
CREATE UNIQUE INDEX "example_notes_locales_locale_slug_unique" ON "example_notes_locales" USING btree ("locale","slug");--> statement-breakpoint
CREATE INDEX "example_notes_versions_title_idx" ON "example_notes_versions" USING btree ("title");--> statement-breakpoint
CREATE INDEX "example_notes_versions_slug_idx" ON "example_notes_versions" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "example_notes_versions_parent_idx" ON "example_notes_versions" USING btree ("parent_id","version_created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "example_notes_versions_locales_parent_locale_unique" ON "example_notes_versions_locales" USING btree ("parent_id","locale");--> statement-breakpoint
CREATE INDEX "example_notes_versions_locales_locale_title_idx" ON "example_notes_versions_locales" USING btree ("locale","title");--> statement-breakpoint
CREATE INDEX "example_notes_versions_locales_locale_slug_idx" ON "example_notes_versions_locales" USING btree ("locale","slug");