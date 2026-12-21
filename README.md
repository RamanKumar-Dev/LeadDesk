# LeadDesk

LeadDesk is a production-quality lead management system for collecting, tracking, qualifying, exporting, and reporting customer enquiries.

## Live Demo

[Visit LeadDesk](https://lead-desk-mocha.vercel.app/admin/dashboard)

## Documentation

- [OPERATIONS.md](./OPERATIONS.md) — Operations guide, SOP-07 daily updates, automation workflows, troubleshooting, and Mermaid diagrams.
- [SECURITY_REVIEW.md](./SECURITY_REVIEW.md) — Security audit summary and illustrative Express login bug-hunt analysis.
- [SCALABILITY.md](./SCALABILITY.md) — Concise scaling strategy (under 200 words).
- [ASSESSMENT_CHECKLIST.md](./ASSESSMENT_CHECKLIST.md) — Requirement-by-requirement traceability checklist.

## Main Features

- Public enquiry form with client-side and server-side Zod validation.
- 24-hour duplicate lead detection (same normalized email **or** phone) using a concurrency-safe MongoDB identity-lock transaction that preserves status and history.
- Hidden honeypot field and persistent MongoDB rolling-hour IP rate limiting (5 submissions/hour).
- Single-admin authentication using `bcryptjs`, HS256 JWT sessions (`jose`), `HttpOnly` / `SameSite=Strict` cookies, CSRF origin validation, and persistent login rate limiting (5 attempts/15 min).
- Protected admin dashboard (`/admin/dashboard`) with live summary cards, debounced search, status/budget filters, pagination, status updates, chronological status history, and filtered full-dataset CSV export with formula injection protection.
- Transactional `lead.qualified` webhook outbox with HMAC SHA-256 signing, exponential backoff retries, lease recovery, and `POST /api/cron/webhooks`.
- Protected daily summary analytics endpoint (`GET /api/cron/daily`) reporting yesterday's `Asia/Kolkata` lead totals and breakdowns.

## Technology Stack

- **Framework:** Next.js 16 (App Router), React 19, TypeScript (strict)
- **Styling:** Tailwind CSS v4
- **Database:** MongoDB Atlas & Mongoose 9
- **Validation & Security:** Zod 4, `bcryptjs`, `jose`, Node.js `crypto`
- **Testing:** Vitest 4

## Project Structure

```text
src/
  app/
    page.tsx                          # Public enquiry form page
    admin/login/page.tsx              # Admin login page
    admin/(protected)/dashboard/      # Protected admin dashboard
    api/
      health/route.ts                 # GET /api/health
      leads/route.ts                  # POST /api/leads
      auth/login/route.ts             # POST /api/auth/login
      auth/logout/route.ts            # POST /api/auth/logout
      auth/me/route.ts                # GET /api/auth/me
      admin/leads/route.ts            # GET /api/admin/leads
      admin/leads/[id]/route.ts       # PATCH /api/admin/leads/[id]
      admin/stats/route.ts            # GET /api/admin/stats
      admin/export/route.ts           # GET /api/admin/export
      cron/webhooks/route.ts          # POST /api/cron/webhooks
      cron/daily/route.ts             # GET /api/cron/daily
  components/                         # Public form, login/logout, admin dashboard UI
  lib/                                # MongoDB, env, auth, CSRF, rate-limit, dedup, CSV, webhook, daily-summary
  models/                             # Lead, LeadIdentityLock, RateLimit, WebhookEvent
  types/                              # Shared TypeScript interfaces
  proxy.ts                            # Next.js 16 Proxy guarding /admin/:path*
tests/                                # 20 Vitest test files (132 unit & flow tests)
```

## Prerequisites

- Node.js 20+
- npm 10+
- A MongoDB Atlas cluster (replica set required for transactions)

## Local Setup

```bash
git clone <repository-url>
cd LeadDesk
npm install
cp .env.example .env.local
```

Configure `.env.local` with your own values (never commit `.env.local`):

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | MongoDB Atlas connection string |
| `ADMIN_PASSWORD` | Admin login password (plaintext or bcrypt hash) |
| `SESSION_SECRET` | Random secret ≥ 32 bytes (`openssl rand -base64 32`) |
| `QUALIFIED_LEAD_WEBHOOK_URL` | Outbound URL for `lead.qualified` webhooks |
| `WEBHOOK_SECRET` | HMAC SHA-256 signing secret |
| `WEBHOOK_MAX_ATTEMPTS` | Max delivery attempts (default: `5`) |
| `WEBHOOK_CRON_SECRET` | Bearer secret for `POST /api/cron/webhooks` |
| `CRON_SECRET` | Header secret (`x-cron-secret`) for `GET /api/cron/daily` |

## Commands

```bash
npm run dev        # Start development server
npm run typecheck  # Run TypeScript compiler check
npm run lint       # Run ESLint
npm test           # Run Vitest suite
npm run build      # Create production build
npm start          # Run production server
```

## API Endpoint Summary

| Method & Path | Auth | Description |
| --- | --- | --- |
| `GET /api/health` | Public | Verify live MongoDB connectivity |
| `POST /api/leads` | Public (rate-limited) | Validate, dedup (24h), and save enquiry |
| `POST /api/auth/login` | Public (rate-limited, CSRF) | Verify admin password and set HttpOnly session cookie |
| `POST /api/auth/logout` | Cookie (CSRF) | Clear session cookie |
| `GET /api/auth/me` | Cookie | Return authenticated admin role |
| `GET /api/admin/leads` | Admin cookie | Paginated, searchable, filterable lead list |
| `GET /api/admin/stats` | Admin cookie | Aggregated lead counts by status |
| `PATCH /api/admin/leads/[id]` | Admin cookie (CSRF) | Update status, append history, enqueue webhook if qualified |
| `GET /api/admin/export` | Admin cookie | Export all filtered leads to sanitized CSV |
| `POST /api/cron/webhooks` | `Authorization: Bearer <WEBHOOK_CRON_SECRET>` | Process due webhook retries and expired leases |
| `GET /api/cron/daily` | `x-cron-secret: <CRON_SECRET>` | Yesterday's lead summary (`Asia/Kolkata`) |

## Qualified Lead Webhook

When an admin changes a lead's status to `qualified`, LeadDesk atomically updates the lead and enqueues a `WebhookEvent` (`lead.qualified`) inside a MongoDB transaction. Delivery runs after commit so webhook outages never roll back qualification.

Headers sent on every delivery:
- `X-Webhook-Event: lead.qualified`
- `X-Webhook-Event-Id: <eventId>`
- `X-Webhook-Signature: sha256=<hmac-hex>` (HMAC SHA-256 of the raw JSON body using `WEBHOOK_SECRET`)

Transient errors (network failures, timeouts, `408`, `429`, `5xx`) retry with exponential backoff (**1m → 5m → 15m → 60m**). Delivery is **at-least-once**; receivers should deduplicate using `eventId`.

## Daily Summary Cron API

`GET /api/cron/daily` returns yesterday's `Asia/Kolkata` lead analytics (`totalLeads`, `statusBreakdown`, `budgetBreakdown`) using `[startOfYesterday, startOfToday)` in UTC.

```bash
curl -X GET http://localhost:3000/api/cron/daily \
  -H "x-cron-secret: <YOUR_CRON_SECRET>"
```

This endpoint does not run automatically; invoke it daily using an external scheduler (such as Vercel Cron or GitHub Actions).

## Known Limitations & Future Improvements

- Automated unit tests mock Mongoose models; run end-to-end tests against a staging MongoDB Atlas cluster before production launches.
- Stateless JWT logout clears the cookie on the current browser; immediate global revocation would require a server-side session store or secret rotation.
- CSV export buffers matching rows in memory; streaming via a Mongoose cursor is recommended for very large datasets (100k+ rows).
- External daily/weekly schedulers and email/Slack report delivery are documented as proposed future integrations.

## AI Usage Disclosure

AI-assisted development tools (Antigravity) were used during this project to assist with architecture scaffolding, code generation, debugging (including the Mongoose 9 `updatePipeline: true` fix), automated test generation, and documentation drafting. Generated code and documentation were reviewed and verified with TypeScript, ESLint, Vitest, and Next.js production builds; final responsibility for implementation, security review, and deployment verification remains with the developer.
