ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "must_change_password" boolean DEFAULT false NOT NULL;
ALTER TABLE "roles" ADD COLUMN IF NOT EXISTS "is_template" boolean DEFAULT false NOT NULL;
ALTER TABLE "memberships" ADD COLUMN IF NOT EXISTS "display_name" text;
ALTER TABLE "admin_audit_log" ADD COLUMN IF NOT EXISTS "tenant_id" uuid REFERENCES "tenants"("id") ON DELETE SET NULL;

GRANT SELECT (id, tenant_id, status) ON TABLE "memberships" TO iteso_gateway;
