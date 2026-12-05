# Aquanic ERP

Aquanic ERP is a business management and accounting application for the Aquanic 20L reusable water-jar delivery business.

## Architecture

- Backend: Laravel 13 / PHP 8.3+
- Primary database: MySQL 8.4 (InnoDB, utf8mb4)
- API authentication: Laravel Sanctum
- Realtime and object storage: existing Supabase project `fieldflowpro`
- Timezone: Asia/Kolkata; currency: INR
- Initial financial year: FY 2026–27

MySQL is the source of truth for customers, orders, stock, jar custody, payments and accounting. Supabase is retained for realtime messaging/presence and object storage; its Postgres database is not a second source of truth for financial records.

## Existing infrastructure retained

- GitHub: https://github.com/nitupatil/Fieldflow
- Development branch: `aquanic-erp-dev`
- Supabase project: `fieldflowpro`
- Supabase project ref: `pldwrbjolcytodqedrqc` (Mumbai / ap-south-1)

No replacement repository or Supabase project is being created.

## Backend setup

1. Install PHP 8.3+, Composer 2.7+, and MySQL 8.4.
2. Run `composer install`.
3. Copy `.env.example` to `.env`.
4. Configure the MySQL connection and a strong, unique initial admin password in the environment.
5. Run `php artisan key:generate`.
6. Run `php artisan migrate --seed`.
7. Run `php artisan serve`.

The initial admin user is created only when `AQUANIC_ADMIN_EMAIL` and `AQUANIC_ADMIN_PASSWORD` are supplied. Never commit a real `.env` file or credentials.

## Initial API

- `POST /api/v1/auth/login`
- `GET /api/v1/auth/me`
- `POST /api/v1/auth/logout`
- `GET /up` (framework health endpoint)

## Delivery sequence

1. Identity, roles, permissions, settings and financial-year foundation.
2. Customers, products, pricing and suppliers.
3. Purchases, stock ledger and order lifecycle.
4. Reusable jar custody, delivery runs and collections.
5. Payments and double-entry accounting.
6. WhatsApp order intake and notifications.
7. Desktop administration and mobile delivery experience.
8. Automated tests, reconciliation, security and deployment.

Financial postings and stock movements must be transactional and auditable. External webhooks must be idempotent. Posted vouchers are immutable; corrections use reversal entries.
