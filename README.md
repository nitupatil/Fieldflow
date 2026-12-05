# Fieldflow — Aquanic ERP

Fieldflow is the operations and business-management workspace for Aquanic's 20L reusable water-jar delivery business.

## Current architecture

- **Frontend:** responsive static web app in `frontend/`, published with GitHub Pages.
- **Authentication:** Supabase Auth (email + password).
- **Database:** Supabase Postgres in the existing `fieldflowpro` project, Mumbai region.
- **Authorization:** Aquanic organization membership, roles, permission codes and Postgres Row Level Security.
- **Storage / realtime:** the same Supabase project; use Supabase Storage and Realtime where needed.
- **Timezone / currency:** Asia/Kolkata and INR.
- **No Hostinger runtime is required for the current frontend/auth/database architecture.**

The Laravel code and original migrations remain in the repository as a legacy implementation/reference while the browser app is migrated to Supabase-native queries and database functions. Do not configure a Laravel API URL in the frontend.

## Existing infrastructure

- GitHub repository: https://github.com/nitupatil/Fieldflow
- Development branch: `aquanic-erp-dev`
- Production branch: `main`
- Frontend: https://nitupatil.github.io/Fieldflow/
- Existing Supabase project: `fieldflowpro`
- Supabase project ref: `pldwrbjolcytodqedrqc`

No replacement GitHub repository or Supabase project has been created.

## Supabase foundation

The Fieldflow foundation is installed in the existing Supabase project. It includes:

- Aquanic organization and member profiles
- Supabase Auth user-to-profile trigger
- First-administrator bootstrap protected by a one-time setup code
- Roles and permission catalogue with permission lookup RPC
- RLS enabled on application tables
- Leads, customers and addresses
- Product categories, units, products and price history
- Suppliers, purchase orders and goods receipts
- Stock balances, stock movements and reservations
- Sales orders, order items and status history
- Reusable jar types, custody balances and jar movements
- Delivery runs and stops
- Payments, expenses, vouchers and voucher lines
- Notifications, activity logs, business settings and financial years

The first administrator is provisioned only when the one-time setup code is valid. Subsequent signups do not automatically receive workspace access. Staff accounts should be created by an authorized administrator.

## Frontend configuration

The browser configuration is in `frontend/config.js`. It contains only the Supabase project URL and publishable key. A Supabase publishable key is intended for browser use; never put a service-role key, database password, or payment secret in frontend files.

GitHub Pages deploys the contents of `frontend/` using `.github/workflows/deploy-pages.yml`.

## Feature implementation status

The database foundation and Supabase authentication are the first integration milestone. The existing frontend currently has the navigation and UI shell for:

- Dashboard
- Orders and POS
- Customers and leads
- Delivery
- Inventory and reusable jars
- Products and pricing
- Suppliers and purchases
- Accounts and reports
- Staff and permissions
- Settings

The live data integration is being completed module by module. A visible screen or navigation item is not considered complete until its create, read, update, delete, validation, permission, audit and transaction workflows have been tested against Supabase. Demo dashboard figures must not be treated as real business data.

## Security and operational rules

- Enforce authorization in Postgres RLS and trusted database/Edge Function operations, not only by hiding frontend controls.
- Never expose the Supabase service-role key in GitHub Pages or browser JavaScript.
- Use atomic database functions for stock reservation, jar custody transfer, order confirmation, goods receipt and financial posting.
- Keep posted accounting vouchers immutable; corrections should use reversal entries.
- Keep audit history for sensitive changes.
- Use idempotency for payment/webhook integrations.
- Disable public account creation after the first administrator is established; provision future staff through the authorized staff workflow.
