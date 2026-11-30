ALTER TYPE "public"."bank_window" ADD VALUE '1y' BEFORE '6m_plus';--> statement-breakpoint
ALTER TYPE "public"."bank_window" ADD VALUE '2y' BEFORE '6m_plus';--> statement-breakpoint
ALTER TABLE "bank_problem_companies" ADD COLUMN "source" text DEFAULT 'company-lists' NOT NULL;--> statement-breakpoint
ALTER TABLE "bank_problem_companies" DROP CONSTRAINT "bank_problem_companies_problem_id_bank_company_id_window_pk";--> statement-breakpoint
ALTER TABLE "bank_problem_companies" ADD CONSTRAINT "bank_problem_companies_problem_id_bank_company_id_source_window_pk" PRIMARY KEY("problem_id","bank_company_id","source","window");
