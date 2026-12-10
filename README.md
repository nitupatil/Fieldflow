# Fieldflow ERP v2 · Aquanic Operations

This is the clean rebuild workspace for Fieldflow. The original site remains intact until v2 is tested and ready to replace it.

## Repository branches
- `backup/pre-fieldflow-rebuild-2026-12-10` — snapshot of the original repository.
- `rebuild/fieldflow-v2` — active v2 build branch.
- `main` — existing published site; intentionally not overwritten yet.

## Application

Direct entry shortcuts included in the Vite build: `Admin.html`, `TakeOrder.html`, `Delivery.html` and `Inventory.html`. They open the matching module inside the authenticated Fieldflow app.
- React + TypeScript + Vite.
- Supabase Auth sign-in and one-time first-administrator setup.
- Role-aware modules: dashboard, POS, orders, leads, customers, delivery, inventory, accounts/T-ledgers, team, business settings and WhatsApp automation.
- Asia/Kolkata timezone, INR and FY 2026–27.
- Supabase is the source of truth; browser uses only the publishable key.

## Supabase project
Project ref: `pldwrbjolcytodqedrqc` · region `ap-south-1`.

Existing Aquanic tables and customer/order data are retained. The v2 database additions are:
- `fieldflow_members` for role-based membership.
- `fieldflow_inventory_items`, `fieldflow_inventory_movements`, `fieldflow_inventory_balances` and append-only `fieldflow_inventory_ledger`.
- `fieldflow_accounts`, `fieldflow_journal_entries`, `fieldflow_journal_lines` and `fieldflow_payments`.
- `fieldflow_whatsapp_rules` and durable `fieldflow_whatsapp_outbox`.
- Read-only inventory summary, account balances, customer ledger and staff ledger views.

Source SQL is tracked in `supabase/schema/`. Existing customer/order rows are not deleted or reset. Physical opening stock is intentionally not guessed: enter verified opening empty/filled quantities after a physical count.

## Backend functions
- `fieldflow-api`: verifies Supabase user session and active Fieldflow role, then serves role-checked operational actions.
- `fieldflow-bootstrap`: one-time first-admin provisioning, protected by `FIELDFLOW_BOOTSTRAP_TOKEN`.
- `process-whatsapp-outbox`: reads the internal worker token from Supabase Vault, claims queued events and sends approved Meta templates.
- Existing WhatsApp webhook, storefront and order functions remain in place. Their source snapshots are in `supabase/reference/edge-functions/` for audit.

## WhatsApp event automation
Database triggers enqueue messages for:
- Order received, confirmed, preparing, delivery assigned, out for delivery, delivered and cancelled.
- Payment received and jar deposit received.
- Verified refill completion and empty-jar collection.

A Supabase Cron job polls the outbox every minute using pg_cron + pg_net. The worker only sends when an active rule maps the event to a Meta-approved template. Configure event/template names, locale and component parameters in the WhatsApp Automation module. The existing `hello_world` test template is not assumed to be an approved production template.

The existing Meta token remains server-side in Supabase Edge Function secrets. Never put it in frontend code or GitHub.

## First administrator
The Supabase Auth project currently has no registered users and the new `fieldflow_members` table has no members yet. Generate a strong one-time code (for example, `openssl rand -hex 32`) and add it in Supabase → Edge Functions → Secrets as `FIELDFLOW_BOOTSTRAP_TOKEN`. Then open the v2 app, choose **First-time setup**, create the owner account and enter that one-time code. Once the first administrator exists, the bootstrap endpoint refuses further bootstrap attempts. The administrator can invite staff from Team & Access Control.

## Local development
Copy `.env.example` to `.env.local`, then:
```bash
npm install
npm run dev
```

The CI workflow runs a TypeScript/Vite production build and fails on high-severity npm dependency advisories.

Before the v2 branch is merged to `main`, set Repository Settings → Pages → Build and deployment → Source to **GitHub Actions**. The deploy workflow publishes only after a push to `main` (or manual dispatch).

Configure repository variables:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

Do not add Supabase secret/service-role keys or Meta tokens to repository variables used by the browser.

## Security items to review before production
- `private.whatsapp_meta_config` currently has RLS disabled. It has not been exposed to the browser or modified. Review and enable RLS with deliberate policies before any client access.
- Existing public Aquanic tables have RLS enabled but no direct client policies; v2 uses privileged, role-checked Edge Functions for these operations.
- Older `aquanic-staff` / `fieldflow-admin` functions reference legacy organization/profile tables that are absent from the current schema. They are not used by the v2 frontend and should be reviewed before removal.
- The existing production branch has not been replaced. Merge/deploy v2 only after build, login, stock and payment acceptance tests.


## Email verification redirect
The first-admin signup sends Supabase verification links back to the exact Fieldflow page that initiated signup. For the default GitHub Pages project URL, configure Supabase Dashboard → Authentication → URL Configuration:
- Site URL: `https://nitupatil.github.io/Fieldflow/`
- Additional Redirect URLs: `https://nitupatil.github.io/Fieldflow/**` and `http://localhost:5173/**` (local development only).

If a custom domain is connected later, change the Site URL and add that domain to the redirect allowlist. Do not use localhost as the production Site URL.

## PDF downloads
Orders include downloadable invoice/receipt PDFs; Accounts includes payment receipt PDFs and customer/staff ledger statement PDFs. PDF generation runs locally in the browser and does not upload financial documents to a third-party PDF service.
