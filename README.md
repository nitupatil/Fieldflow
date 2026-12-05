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

## Implemented API modules

- Authentication: `POST /api/v1/auth/login`, `GET /api/v1/auth/me`, `POST /api/v1/auth/logout`
- Customers: `GET|POST /api/v1/customers`, `GET|PATCH /api/v1/customers/{id}`, customer-specific product prices
- Products: `GET|POST /api/v1/products`, `GET|PATCH /api/v1/products/{id}`
- Suppliers: `GET|POST /api/v1/suppliers`, `GET|PATCH /api/v1/suppliers/{id}`
- Purchases: purchase-order creation, approval, goods receipt and stock ledger posting
- Sales orders: create, list, confirm and cancel; confirmation reserves available warehouse stock
- Reusable jars: jar type catalogue, custody balances, movement history and atomic holder transfers
- `GET /up` (framework health endpoint)

All API routes except login require a Sanctum bearer token and module permission. Purchase receipt and jar/order state changes are performed in database transactions.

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


## Frontend and GitHub Pages

The static Fieldflow web client lives in `frontend/` and is deployed separately from the Laravel API.

1. In GitHub, open **Settings → Pages** for this repository.
2. Set **Build and deployment → Source** to **GitHub Actions**.
3. The `Deploy Fieldflow frontend to GitHub Pages` workflow publishes the contents of `frontend/` when that directory changes on `aquanic-erp-dev`.
4. The frontend URL remains `https://nitupatil.github.io/Fieldflow/`.

### Connect the Laravel API

The browser client intentionally starts in preview mode. After the Laravel API is deployed to a PHP-compatible host:

- Set `apiBaseUrl` in `frontend/config.js` to the API origin ending in `/api/v1`.
- Configure Laravel CORS to allow `https://nitupatil.github.io`.
- Keep database credentials, Supabase secret keys and payment secrets only on the backend.
- Test login, `/auth/me`, role permissions and each API module before disabling preview mode.

GitHub Pages hosts static frontend files only. It does not execute Laravel/PHP. The API and MySQL database run on the backend host while staff continue using the GitHub Pages URL.

### Preview limitations

Preview records are illustrative and are not saved to MySQL. Live sign-in and API-backed customer, product, order, supplier and jar data require the backend URL and CORS configuration. API routes remain protected by Laravel Sanctum and server-side permission middleware.
