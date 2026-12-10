# Fieldflow ERP v2

Fieldflow is the operations and accounts platform for Aquanic. This branch is the v2 rebuild workspace.

## Architecture
- Frontend: React + TypeScript + Vite; responsive desktop and delivery-mobile UI.
- Authentication: Supabase Auth email/password sessions.
- Authorization: database-backed Fieldflow roles and server-side permission checks.
- Database: Supabase Postgres is the source of truth for customers, orders, stock custody, payments and accounting.
- Integrations: Supabase Edge Functions for WhatsApp Cloud API, inbound webhook processing, notifications and privileged operations.
- Timezone: Asia/Kolkata. Currency: INR. Financial year: FY 2026–27.

## Rebuild status
- Current repository snapshot preserved in `backup/pre-fieldflow-rebuild-2026-12-10`.
- V2 development branch: `rebuild/fieldflow-v2`.
- React/Vite application shell and Supabase Auth sign-in scaffolded.
- Existing live WhatsApp and order Edge Function sources copied to `supabase/reference/edge-functions` for audit only; this folder is not deployed.
- Inventory custody, refilling, customer/staff ledgers, payments, roles and WhatsApp event-outbox are being designed as additive modules.
- Existing customer/order data and Meta configuration are to be preserved.

## Supabase project
Project ref: `pldwrbjolcytodqedrqc` (ap-south-1).

Existing live tables include Aquanic products, customers, addresses, orders, order items, leads, conversations, messages, form tokens, service area and admin users.

## Environment
Copy `.env.example` to `.env.local`. The browser uses only the Supabase publishable key. Never place a Supabase secret/service-role key or Meta access token in frontend files.

For GitHub Actions, configure repository variables:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

## Local development
```bash
npm install
npm run dev
```

## WhatsApp automation target
Order and operational events (received, confirmed, assigned, out for delivery, delivered, cancelled, payment received, jar return and refill) will create durable notification-outbox records. A protected Edge Function will send the configured approved WhatsApp template, record Meta message IDs and delivery status, and retry transient failures. Inbound customer messages continue through the existing webhook. Meta credentials stay in Supabase Edge Function secrets.

## Security findings to resolve before production
- `private.whatsapp_meta_config` currently has Row Level Security disabled. Keep it inaccessible to browser clients; enable RLS and add deliberate policies before any client access.
- The current public Aquanic tables have RLS enabled but no policies. Existing privileged operations use server-side Edge Functions. V2 must keep server-side authorization or add narrowly scoped policies.
- Some older staff functions reference legacy `organization_members` / `profiles` tables absent from the current database schema. Do not redeploy those functions as-is.
- `aquanic_admin_users` currently has zero membership rows, so no administrator is provisioned through that table yet.
