# Plonora · Financial life optimizer

Plonora combines a personal ledger, housing and shopping comparisons, savings planning, portfolio simulations, and a permission-scoped financial assistant. The app runs locally without paid APIs. Visit **/demo** for sample data, **/dashboard** for your own records, **/pricing** for public prices, and **/tools/billing** to manage membership.

## Membership

Premium is **USD 7.99 per month or USD 89.99 per year**, a USD 5.89 saving over twelve monthly periods. Each interval has the same Premium allowances. Changing a plan or interval persists the selection and updates workspace limits. Local development supports simulated billing. Hosted web subscriptions use Stripe Checkout, its billing portal and signed lifecycle notifications when configured. Free and Pro retain their configured plan limits. An authorized administrator can edit catalog prices.

## Run the complete application

Use Node 24, pnpm 11, Python 3.11+, and a Supabase project (hosted or local). Copy .env.example to .env.local for a fresh installation. Keep existing configured environment files when updating. Apply the migrations in timestamp order, as described below. For local Supabase, use the bundled email verification templates.

1. In web/, run `pnpm install --frozen-lockfile` then `pnpm run build`.
2. From the project root, run `python3 -m venv .venv` and `.venv/bin/pip install -r service/requirements.txt`.
3. Configure APP_ORIGIN, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY and PORT. For the private services, set FOLIO_WEB_URL=http://127.0.0.1:3050, FOLIO_SERVICE_URL=http://127.0.0.1:3051, a randomly generated FOLIO_SERVICE_KEY shared between gateway and Python, and FOLIO_DATABASE_URL. Use a direct PostgreSQL SQLAlchemy URL with the postgresql+psycopg scheme. Use a dedicated non-superuser login granted membership in folio_tools_worker so the service can SET LOCAL ROLE. Use TLS for hosted database access. For the local test stack, the authenticator login is configured for this.
4. Run `node scripts/start.mjs`. For development with rebuilding, use `node scripts/start.mjs --dev`. The public web origin defaults to http://localhost:3000. Keep the renderer and tools ports private.
5. For a container deployment, configure .env.production and run `docker compose up --build`. Point the app at an accessible, migrated Supabase project. Terminate HTTPS at a reverse proxy and set APP_ORIGIN accordingly. The compose file exposes only the gateway on loopback. The container recipe is provided for deployment; local verification uses native processes.

## Release and Stripe configuration

The paid web launch uses a deployed HTTPS gateway, a migrated production Supabase project, outbound SMTP and an activated Stripe account. Keep local demo users and sandbox memberships in a separate database. If promoting an existing database, reconcile any rows where `tool_subscriptions.mode='sandbox'` against real paid memberships before opening access.

1. Apply all migrations, including `20261129000100_stripe.sql`. Copy the server variable names from `.env.example` into the deployment's secret manager. Set `NODE_ENV=production`, the exact public `APP_ORIGIN` and `FOLIO_BILLING_MODE=stripe`. Only the public gateway should be reachable externally.
2. In Stripe, create recurring fixed USD prices matching the Plonora catalog. Premium is $7.99 monthly and $89.99 yearly, Pro is $29 monthly by default, and Company is $199.99 monthly and $1,919.90 yearly. Set the matching `STRIPE_PRICE_<PLAN>_<MONTHLY|YEARLY>` variables to the price IDs. Set `STRIPE_SECRET_KEY` on the server. The payment button checks the price, interval and currency with Stripe before starting a new checkout.
3. In Stripe Workbench, register an event destination for your account at `https://YOUR-DOMAIN/api/stripe/webhook`. Subscribe to `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated` and `customer.subscription.deleted`. Use that endpoint’s signing secret for `STRIPE_WEBHOOK_SECRET`. Test mode and live mode have separate keys, prices and endpoint secrets.
4. Enable the Stripe customer portal. Configure cancellation, billing details, invoices and the exact allowed products and prices for plan switching. Configure business, tax and invoice details for the countries where you sell. The server reconciles subscription state on signed callbacks. Active and trialing subscriptions grant access. A completed redirect alone does not grant access. Removing a Plonora account cancels its Stripe subscriptions by deleting its linked Stripe customer.
5. On staging, complete a Stripe test checkout, return to Plonora, confirm a delivered webhook and the purchased entitlement, change interval, cancel and verify access at the end of the term. Test failed payment and repeated webhook delivery. Enable production SMTP, configure both OAuth providers below, then verify delivery and login with real provider accounts. Use the app’s in-account data download and deletion flows.
6. With the production settings loaded, run `node --env-file=.env.production scripts/check-release.mjs`. It reads public configuration, provider availability, news, the plan catalog and live Stripe price settings. It performs no charges. Confirm backups, restore access, published support/privacy details, source rights and monitoring for failed webhooks and upstream failures before launch.

The sibling SwiftUI iPhone project includes a native launch and Welcome experience, native account registration and verification, savings planning, publisher news and a two-factor authentication foundation. The native and web clients share Supabase accounts. Staging configuration, the available endpoints and remaining banking integrations are documented in the [iPhone setup guide](../ios-app/README.md) and [mobile security checklist](../ios-app/Docs/Security-and-API.md).

## Workspace features and source

| Directory | Contents |
| --- | --- |
| web/app, web/components, web/lib | Next.js/React/TypeScript pages, Tailwind styles, components, charts, dashboard calculations and sample workspace |
| public, server, scripts | Authentication and onboarding, HTTP-only session gateway, validated financial record API, report generation and application launcher |
| service | FastAPI/Pydantic/SQLAlchemy assistant, rules engine, model adapters, notifications, automation, sandbox subscriptions and administration |
| supabase/migrations, supabase/templates | PostgreSQL tables, access policies, sample catalogs, subscription pricing, approvals and email templates |
| test, supabase/tests | API, live integration, and SQL isolation tests |

Income, expenses, budgets, savings goals, saved shopping lists, watchlists, housing preferences, simulated positions, approvals and subscriptions persist by account. The dashboard supports onboarding estimates and detailed records. Currency totals stay separate. Rent and retail catalogs, historical prices and investment assets ship as labeled examples; live catalog data needs a licensed supplier and a verified import. Savings rules and portfolio calculations model scenarios. They cannot move money, place orders or sign agreements.

The assistant defaults to the local financial rules engine. Users select data scopes before asking questions. An optional model explains the calculated scenario when authorized. Set FOLIO_AI_PROVIDER to rules, ollama, or openai-compatible. Model adapters use FOLIO_AI_BASE_URL and FOLIO_AI_MODEL; hosted endpoints may require the backend-only FOLIO_AI_API_KEY. Financial education and scenario estimates are sensitive to missing records and assumptions.

## API and verification

Browser endpoints use same-origin session cookies. Mutations require a matching Origin. GET /api/finance/state reads member data and labeled catalogs. POST /api/finance/records accepts table, operation (create/update/delete), values and an id for existing records. POST /api/finance/approval records approve/dismiss/undo. GET /api/finance/report?month=YYYY-MM creates a plan-gated report. GET /api/plans lists public prices. GET /api/tools/billing returns the current plan and billing_interval. POST the plan code and billing_interval (monthly or yearly) to the same endpoint to change a local sandbox membership or start hosted Stripe checkout. Annual billing requires a configured annual price. GET /api/export downloads member data. The running internal service exposes full endpoint schemas on /docs and /openapi.json on its private port.

Run `node --test test/*.test.mjs`, `node --experimental-transform-types --test web/app/modules/_markets/model.test.mjs` and `.venv/bin/python -m unittest discover -s service -p 'test_*.py' -t .`. Run `node --env-file=.env.local --env-file-if-exists=.env.services.local test/local-stack.mjs` against a disposable local stack and Mailpit. The live suite creates then deletes its own test user. Use supabase/tests/finance-security.sql on a migrated test DB to verify isolation.

Administration requires the server-issued app_metadata.role value admin. Never grant this based on user-editable metadata. No account is promoted by default. Before public launch configure production SMTP, Google and Apple, backups, monitoring, multi-instance rate limits, retention, consent/legal review, licensed feeds and the payment provider. Bank connections and brokerage execution are outside this release.

# Plonora

Plonora is a personal finance web app built around Supabase Auth and a private PostgreSQL financial profile. The browser talks to a same-origin server. Node 22.9+ runs the app locally with no package installation. The build also produces a self-contained Cloudflare-compatible Worker.

## Start locally

From this directory:

```sh
cp .env.example .env.local
node --env-file-if-exists=.env.local scripts/dev.mjs
```

Open http://localhost:3000. The public pages work before configuration. Authentication requires the environment below and an initialized Supabase project. Development displays configuration feedback and hides unavailable providers.

| Server variable | Value |
| --- | --- |
| APP_ORIGIN | Exact browser origin including scheme and local port. Use HTTPS outside localhost. No path or trailing slash. |
| SUPABASE_URL | Supabase project URL, e.g. https://PROJECT_REF.supabase.co. Local CLI default is http://127.0.0.1:54321. |
| SUPABASE_PUBLISHABLE_KEY | Project publishable key or local anon JWT key. Find it in Project Settings → API Keys. |
| SUPABASE_SECRET_KEY | Project secret key or local service_role JWT. Stored only in server secrets. Required for authenticated account deletion. |
| NODE_ENV | development for local configuration messages; production in hosting. |
| PORT | Local HTTP port, default 3000. Match APP_ORIGIN. |

Supply runtime variables through the hosting provider's server environment. Keep .env.local out of source control. OAuth client secrets belong in Supabase's provider settings. Only public/ is browser code.

## Prepare Supabase

1. Create a project or use a dedicated development project. In its SQL Editor, execute the SQL in supabase/migrations/ in chronological order. Alternatively, from this directory run `supabase link --project-ref PROJECT_REF` then `supabase db push`. The migration installs the profile, consent trigger and owner-only policies. Apply it before opening signups.
2. Under Authentication → Sign In / Providers, enable new signups, Email and Confirm email. Disable anonymous sign-ins. Enable manual identity linking for signed-in users. Enable secure email change with confirmation at both addresses and use the password controls supported by your project. Set the minimum password length to 12. Plonora also validates passwords and matching confirmation on the server.
3. Under Authentication → URL Configuration, set **Site URL** to APP_ORIGIN. Add the exact **Redirect URL** `APP_ORIGIN/api/callback`. For a local app using a hosted project this is `http://localhost:3000/api/callback`. Use a dedicated project per environment so the email links point at the correct origin.
4. Under Authentication → Email Templates, replace Confirm signup, Magic Link, Reset Password and Change Email Address with the corresponding files from supabase/templates/. These send a token hash to the app; opening the email link presents a confirmation action before redeeming the token. Using the default implicit-flow templates will bypass this flow.
5. Configure custom SMTP under Authentication → Emails before testing delivery to external users. Disable email click tracking that rewrites auth links. Use the project's auth rate limits and email OTP expiration controls. Test using an inbox you control.
6. To use the local stack instead, install Supabase CLI 2.108 or newer and a Docker-compatible runtime, then run `supabase start` from this directory. It applies the checked-in configuration, migrations and email templates. Use `supabase status` privately to obtain local API keys and the Mailpit URL. Set .env.local and restart the app. Use `supabase migration up --local` for a pending migration on an existing local database.

## Google Cloud

1. In Google Cloud Console, select your project. Open Google Auth Platform → Branding. Set the app name, support email, homepage, privacy policy and terms URLs for your deployed domain. Supply the developer contact and authorized domains as requested.
2. Under Audience, select External for a public app or Internal for a Workspace-only app. Add test accounts while the app is in Testing. Under Data Access, include openid, userinfo.email and userinfo.profile.
3. Under Clients → Create client, select **Web application**. Under Authorized JavaScript origins add your deployed APP_ORIGIN and, for local testing, http://localhost:3000. Under Authorized redirect URIs paste the callback shown by Supabase's Google provider panel, typically `https://PROJECT_REF.supabase.co/auth/v1/callback`. A custom Supabase auth domain changes this URL. For the local CLI, use its accepted loopback callback `http://127.0.0.1:54321/auth/v1/callback` and configure it on the Google client.
4. Copy the generated client ID and secret into Supabase → Authentication → Sign In / Providers → Google, enable the provider and save. Keep nonce validation enabled. Reload Plonora and confirm the Google button appears. Complete Google's publication or verification steps for your audience.

[Supabase Google provider setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)

## Apple Developer

1. In Apple Developer → Certificates, Identifiers & Profiles → Identifiers, select or register a primary App ID with **Sign in with Apple** enabled. You need access to an Apple Developer Program team.
2. Create a **Services ID** for the web app. Enable Sign in with Apple, click Configure, and select the primary App ID. Add the Supabase auth hostname (e.g. PROJECT_REF.supabase.co) under Domains and Subdomains and the exact HTTPS URL from Supabase's Apple provider panel under Return URLs (typically `https://PROJECT_REF.supabase.co/auth/v1/callback`). Save the configuration and register the identifier. Use an HTTPS staging Supabase callback for Apple tests.
3. Under Keys, create a key with Sign in with Apple enabled and associate it with the primary App ID. Download the .p8 key once and store it securely. Record the Key ID and your Team ID.
4. Generate the Apple OAuth client-secret JWT using the generator linked from the Supabase Apple provider guide, or sign it offline with ES256. JWT header kid is the Key ID. Claims are iss = Team ID, sub = Services ID, aud = https://appleid.apple.com, iat = current Unix timestamp, and exp within Apple's six-month limit. Rotate the JWT before expiration.
5. Under Supabase → Authentication → Sign In / Providers → Apple, enter the **Services ID** as the OAuth client ID and the signed **JWT** as the client secret. Enable and save. Never include the .p8 or JWT in frontend assets.
6. For Hide My Email delivery, register the SMTP sender domain or sender address under Apple Developer → Certificates, Identifiers & Profiles → More → Configure Sign in with Apple for Email Communication. Authenticate the sender with SPF and/or DKIM as required by Apple. Test using a real relay address.

[Supabase Apple provider setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-apple) · [Apple private email relay](https://developer.apple.com/help/account/capabilities/configure-private-email-relay-service/)

### Provider settings for a local CLI stack

For Google, set SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID and SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET in the environment used to launch the CLI and change `[auth.external.google].enabled` to true in supabase/config.toml. For Apple, the corresponding variables are SUPABASE_AUTH_EXTERNAL_APPLE_CLIENT_ID (Services ID) and SUPABASE_AUTH_EXTERNAL_APPLE_SECRET (signed JWT). Enable `[auth.external.apple]` only when using a reachable HTTPS callback registered with Apple. Restart the local stack after editing the provider configuration. You can alternatively point a local Plonora at a hosted staging Supabase project for both OAuth providers. Use its provider callback and allow the local Plonora callback as described above.

## Identity and data

Plonora requires acceptance of both current policies before it creates an account. For first-time social registration, it verifies the supplied email and then requests authorization to connect the chosen provider. This lets an Apple user authorize a relay identity while signed into their verified account. Returning users can sign in directly with their connected provider. A database trigger rejects direct provider-first creation without the consented enrollment path.

Supabase performs provider identity verification. Plonora stores profiles by the Supabase user UUID and never merges rows by name, provider email or relay address. Apple's web OAuth response may omit the name. The registration and profile forms let users supply it. Logging in again leaves saved financial fields alone. The first two onboarding steps gather identity and regional preferences. The five financial steps are optional.

## Build and verification

```sh
node --test test/*.test.mjs
node scripts/build.mjs
```

For the complete application use the Node/Next/Python deployment above. The optional Worker artifact contains only the gateway and legacy assets. Configure the server variables above and set Site URL, email templates and allowed redirects to the deployed origin. The local Node server serves the same routes. Run the checked-in database tests against a **disposable** local project. Never reset a production database to run tests.

For release acceptance, register a fresh address, check both consent boxes, confirm the email, try an incorrect password, then sign in. Complete or skip the seven steps and check the dashboard. Verify that a second browser cannot access the account and a second user can only read their own profile. Test both session and remembered login, logout, global logout, resend, expired links, reset and secure email change. Download the profile and delete the test account. Use the Google test audience and an Apple test account for new enrollment, cancellation, repeat login, relay email and intentional identity linking. Compare the saved financial fields before and after each provider login.

With the local app, Supabase and Mailpit running, execute the live email/account suite. It creates and deletes a uniquely named disposable account and reads actual delivered mail from the local inbox.

```sh
node --env-file-if-exists=.env.local test/local-stack.mjs
```

Set MAILPIT_URL if the local mail catcher uses a URL other than http://127.0.0.1:54324. The separate flows.test.mjs suite uses a simulated upstream to check OAuth callbacks, cancellation, PKCE, and preserved profile data without provider credentials. Real Google and Apple consent screens require configured provider accounts.

The SQL regression suite is supabase/tests/profile-security.sql. Run it with psql against the migrated disposable database, or execute `node supabase/tests/run-sql.mjs /absolute/path/to/pglite/dist/index.js` for the standalone PostgreSQL test. The standalone harness supplies the Auth schema and roles consumed by the migration.

### International catalog connections

The financial service refreshes the ECB 90-day euro reference-rate history and up to 100 recently submitted Open Prices grocery observations every six hours. Observations over 14 days old are hidden. Store and currency coverage varies by submission. Source links and observation dates are visible in Investments and Shopping. Open Prices data is attributed to Open Food Facts under ODbL, with store locations from OpenStreetMap contributors. Apply migration 20261128000700 before starting the service. Run `python -m service.feeds` with the service environment for an immediate refresh.

Rent supports a licensed multi-country partner snapshot. Configure the server-only `FOLIO_RENT_FEED_URL` and optional `FOLIO_RENT_FEED_TOKEN` (HTTPS bearer authentication). The provider must authorize display of the listings. The JSON object must contain `complete: true`, today's ISO date in `as_of`, and a `listings` array. Each listing requires a stable alphanumeric ID (dots, underscores and hyphens allowed), title, two-letter country, city, neighborhood, integer bedrooms, numeric monthly_rent, three-letter currency, source_name, HTTPS source_url and ISO available_until. Omitted homes in a successful snapshot are withdrawn. Failed snapshots roll back, and expired homes are hidden. No partner inventory is bundled.


### Company workspace

Company costs USD 199.99 per month or USD 1,919.90 for twelve months (20% annual discount, rounded to cents) in the plan catalog. Apply migration 20261128000800_company.sql and restart the service and web app. Select Company in Billing, then open Company books or Stock research in the Business menu. Books are private to the subscribing account.

Import a bank statement CSV with the headers `reference,date,description,amount,currency`. Use ISO dates, globally unique bank references per account and signed decimal amounts. Imports post balanced cash journal entries, classify recognized descriptions, and leave ambiguous entries for review. Identical imports are idempotent. Conflicting references roll back the batch. Classifications, period and currency filters drive the cash-basis income statement and bank reconciliation. Invoices and supplier bills match a single payment by exact bank reference, currency and signed amount. This release covers cash bookkeeping; accrual accounting, partial payment allocation, payroll processing, statutory filings and bank synchronization require additional workflows.

Stock research retrieves annual USD sales, net income and diluted EPS for five US issuers from the SEC Company Facts API, with six-hour caching and direct EDGAR filing links. The valuation calculator uses a share price entered by the user. Research and portfolio simulations do not execute trades.

Investments → ETFs displays IVV, IXUS and AGG with USD closing prices and observation dates from the issuer, iShares. The catalog refreshes every six hours and accumulates one price per trading date. Company annual pricing is set by migration 20261128000900_company_annual_discount.sql.

### Market charts and Pro FX

Market charts embeds TradingView’s hosted Advanced Chart in a separate frame. Use its ticker search, exchange selector and range controls. Exchanges and the provider determine which listings, intervals and history appear and which prices are delayed. No customer credentials are passed to the frame.

FX desk is available to Pro and Company in the plan catalog. Apply migration 20261128001000_fx_practice.sql. The desk streams Kraken WebSocket v2 OHLC updates into the open five-minute candle, reconnects after interruptions and refreshes its REST snapshot every 15 seconds. The server uses Kraken Public OHLC for EUR/USD, GBP/USD and EUR/GBP and evaluates four explicit patterns on completed five-minute venue candles. The newest candle is displayed as provisional. A sweep crosses a previous 20-bar extreme and closes back inside; a gap separates the outer candles of a three-bar sequence. The two structure/key-level rules use a 20-bar closing breakout and a pullback to a five-bar mean aligned with the 20-bar mean. The rank uses up to 319 recent closed candles and next-bar open-to-close returns, charging a modeled two basis points. It requires at least ten historical signals, positive average return and a current directional signal. SK is the desk’s structure/key-level interpretation, not a standardized vendor methodology.

Practice fills are server-authorized, limited to one open position per pair and use no broker credentials. Gross position P/L excludes fees. Fills pause 30 minutes before through 30 minutes after scheduled high-impact events in either currency, on relevant holidays, during the regular weekend FX closure, when fresh traded candles are missing, and when the Forex Factory calendar export cannot establish coverage. Unscheduled news cannot be ruled out. Hosted charts, venue candles and economic calendar access require outbound HTTPS.

Investments opens the TradingView chart with instrument search, interval selection, draggable price history and range controls. Market shortcuts cover stocks, ETFs, metals, crypto, forex, indices, energy, government bond yields and futures. Pro FX has a separate history explorer while the strategy engine retains five-minute candles.

World finance news at `/news` is public. Plonora reads RSS and Atom feeds directly from The Conversation, the European Central Bank, the Federal Reserve, the Bank of Japan and the Reserve Bank of Australia. Each headline links to the issuing publisher and shows its publication time in UTC. The active page checks for updates every five minutes. If an individual feed fails, Plonora labels its saved headlines for up to 24 hours, then shows a link to that publisher until its feed recovers. No news API key is required.

The Pro markets navigation has separate Forex, Metals and Crypto desks. The forex and crypto directories refresh from Kraken’s public online spot pair list hourly. Venue-supported fiat pairs use the existing FX practice controls. Additional currency pairs and metal contracts use TradingView charts. The metals picker includes exchange and contract names; a full market directory link is available in each desk.

### Live position tickets and Trader Skill

The metals and crypto strategy panel evaluates a completed-bar EMA breakout using one-tick entry and stop buffers. The server refreshes indicator/quote snapshots on a 10-second cache bucket. A candidate needs a fresh one-minute price, streaming feed designation, a two-sided quote, acceptable spread and volatility, and high-impact news coverage. The screen checks the latest trade and executable quote against the trigger and maximum entry. Provider time is the minute bar start, not a tick timestamp. A qualifying indication expires after at most 20 seconds. The 2R target is a mechanical gross objective; futures contract multipliers, fees, slippage, borrowing and actual fills are outside this calculation.

Plonora runs the upstream trader-screener rule engine in-process for each priced candidate. Source: Jakeschincariol/trader-skill, commit 5189e79b9a480755a3733ac9713f5353981dbe18, trader-screener/screen.py, MIT license in service/vendor/trader_skill/LICENSE. The engine receives ephemeral numeric metrics and returns each pass/fail reason. The integration requires no broker credentials or shared portfolio files.
