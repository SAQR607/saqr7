CREATE TYPE "public"."consultation_booking_status" AS ENUM('pending_payment', 'confirmed', 'completed', 'cancelled', 'no_show');--> statement-breakpoint
CREATE TYPE "public"."consultation_slot_status" AS ENUM('open', 'blocked');--> statement-breakpoint
CREATE TYPE "public"."consultation_type_status" AS ENUM('draft', 'published');--> statement-breakpoint
CREATE TABLE "consultation_bookings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"type_id" uuid NOT NULL,
	"slot_id" uuid NOT NULL,
	"type_slug" varchar(200) NOT NULL,
	"title_ar" text NOT NULL,
	"title_en" text NOT NULL,
	"duration_minutes" integer NOT NULL,
	"price_minor" integer NOT NULL,
	"deposit_minor" integer NOT NULL,
	"due_now_minor" integer NOT NULL,
	"balance_minor" integer NOT NULL,
	"cancellation_hours" integer NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"status" "consultation_booking_status" DEFAULT 'pending_payment' NOT NULL,
	"confirmed_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" varchar(16),
	"cancel_reason" text,
	"no_show_at" timestamp with time zone,
	"balance_paid_at" timestamp with time zone,
	"calendar_event_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "consultation_booking_due_le_price" CHECK ("consultation_bookings"."due_now_minor" <= "consultation_bookings"."price_minor"),
	CONSTRAINT "consultation_booking_balance_ok" CHECK ("consultation_bookings"."due_now_minor" + "consultation_bookings"."balance_minor" = "consultation_bookings"."price_minor")
);
--> statement-breakpoint
CREATE TABLE "consultation_slots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type_id" uuid NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"status" "consultation_slot_status" DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "consultation_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(200) NOT NULL,
	"title_ar" text NOT NULL,
	"title_en" text NOT NULL,
	"description_ar" text,
	"description_en" text,
	"duration_minutes" integer DEFAULT 60 NOT NULL,
	"price_minor" integer DEFAULT 0 NOT NULL,
	"deposit_minor" integer DEFAULT 0 NOT NULL,
	"cancellation_hours" integer DEFAULT 24 NOT NULL,
	"status" "consultation_type_status" DEFAULT 'draft' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "consultation_types_slug_unique" UNIQUE("slug"),
	CONSTRAINT "consultation_duration_range" CHECK ("consultation_types"."duration_minutes" >= 15 and "consultation_types"."duration_minutes" <= 480),
	CONSTRAINT "consultation_price_nonnegative" CHECK ("consultation_types"."price_minor" >= 0),
	CONSTRAINT "consultation_deposit_nonnegative" CHECK ("consultation_types"."deposit_minor" >= 0),
	CONSTRAINT "consultation_deposit_le_price" CHECK ("consultation_types"."deposit_minor" <= "consultation_types"."price_minor"),
	CONSTRAINT "consultation_cancel_hours_range" CHECK ("consultation_types"."cancellation_hours" >= 0 and "consultation_types"."cancellation_hours" <= 720)
);
--> statement-breakpoint
ALTER TABLE "orders" ALTER COLUMN "course_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ALTER COLUMN "course_slug" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "consultation_booking_id" uuid;--> statement-breakpoint
ALTER TABLE "consultation_bookings" ADD CONSTRAINT "consultation_bookings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consultation_bookings" ADD CONSTRAINT "consultation_bookings_type_id_consultation_types_id_fk" FOREIGN KEY ("type_id") REFERENCES "public"."consultation_types"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consultation_bookings" ADD CONSTRAINT "consultation_bookings_slot_id_consultation_slots_id_fk" FOREIGN KEY ("slot_id") REFERENCES "public"."consultation_slots"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consultation_slots" ADD CONSTRAINT "consultation_slots_type_id_consultation_types_id_fk" FOREIGN KEY ("type_id") REFERENCES "public"."consultation_types"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consultation_types" ADD CONSTRAINT "consultation_types_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "consultation_bookings_user_idx" ON "consultation_bookings" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "consultation_bookings_starts_idx" ON "consultation_bookings" USING btree ("starts_at");--> statement-breakpoint
CREATE UNIQUE INDEX "consultation_slots_type_time_uq" ON "consultation_slots" USING btree ("type_id","starts_at");--> statement-breakpoint
CREATE INDEX "consultation_slots_starts_idx" ON "consultation_slots" USING btree ("starts_at");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_consultation_booking_id_consultation_bookings_id_fk" FOREIGN KEY ("consultation_booking_id") REFERENCES "public"."consultation_bookings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_target_xor" CHECK ((case when "orders"."course_id" is null then 0 else 1 end) + (case when "orders"."consultation_booking_id" is null then 0 else 1 end) = 1);