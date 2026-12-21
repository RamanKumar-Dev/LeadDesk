# LeadDesk Operations Guide

This guide explains how business owners, operations teams, and technical maintainers run, use, and support **LeadDesk** on a day-to-day basis.

---

## 1. System Overview

**LeadDesk** is a lead management system for collecting, tracking, and reporting customer enquiries.

How the business workflow operates:

1. **Public Enquiry Submission:** Customers submit their details (name, email, 10-digit Indian mobile number, company, budget tier, and message) on the public home page (`/`). Submissions are validated on both the browser and server, protected against bots with a hidden honeypot field, and rate-limited per IP address (5 submissions per rolling hour).
2. **Smart Duplicate Handling:** If a customer submits again with the **same email OR same phone** within 24 hours, LeadDesk updates the existing lead instead of creating a duplicate, while preserving its current status and status history.
3. **Admin Access:** Authorized administrators sign in at `/admin/login` using the configured admin password. Sessions are stored in a secure, `HttpOnly`, `SameSite=Strict` cookie (`leaddesk_session`).
4. **Lead Management:** Inside `/admin/dashboard`, admins review summary counts, search and filter leads, inspect full lead details and status history, update lead statuses, and export filtered leads to CSV.
5. **Qualified Lead Notifications:** Whenever a lead's status changes to `qualified`, LeadDesk records a persistent webhook event (`lead.qualified`) and delivers a signed `POST` request to the configured external endpoint with automatic retry handling.
6. **Daily Summary Reporting:** The protected endpoint `GET /api/cron/daily` generates yesterday's lead counts (total, by status, and by budget) for the `Asia/Kolkata` (IST) calendar day.

---

## 2. Daily Operating Procedure

Follow these steps each business day:

1. Open the LeadDesk admin dashboard (`/admin/dashboard`).
2. Log in at `/admin/login` using the authorized administrator password.
3. Review the summary cards (**Total**, **New**, **Contacted**, **Qualified**, **Lost**).
4. Filter or search for newly submitted enquiries (status: `new`).
5. Open lead details to read the full enquiry message, budget, and history.
6. Contact the customer via phone or email.
7. Update the lead status accurately in the dashboard.
8. Mark leads that meet your business criteria as `qualified`.
9. Export filtered leads to CSV whenever needed for reporting or handoff.
10. Review the daily summary report from `GET /api/cron/daily` (when invoked by your scheduler or manually).

### Lead Status Definitions

| Status | Meaning |
| --- | --- |
| `new` | Enquiry received but not yet contacted. |
| `contacted` | Customer has been contacted by the team. |
| `qualified` | Lead meets business qualification criteria (triggers the webhook event). |
| `lost` | Lead is no longer being pursued. |

Keeping statuses accurate ensures dashboard metrics, daily summaries, and qualified-lead notifications reflect the real sales pipeline.

---

## 3. Lead Management Instructions

All lead management tasks are performed on `/admin/dashboard`:

- **View all leads:** Leads appear newest first (`createdAt` descending) with pagination (10 per page in the dashboard; API allows up to 100 per page).
- **Search:** Type a name, email address, or phone number into the search box. Search is case-insensitive and debounced briefly to avoid unnecessary requests.
- **Filter by status:** Select `new`, `contacted`, `qualified`, `lost`, or `All statuses`.
- **Filter by budget:** Select `Below ₹1 lakh`, `₹1L – ₹5L`, `₹5L – ₹10L`, `Above ₹10 lakh`, or `All budgets`.
- **Combine search and filters:** You can use search, status, and budget together. Changing any filter resets pagination to page 1. Use **Clear** to reset all filters.
- **Navigate pages:** Use **Previous** and **Next** below the table.
- **Open lead details:** Click **View details** on any row (or mobile card) to inspect full contact information, message, timestamps, and chronological status history.
- **Update lead status:** Use the status dropdown inside the table, mobile card, or details modal. Updating to a different status records a new server-timestamped entry in `statusHistory`. Updating to the **same** status does not create a duplicate history entry.
- **Export CSV:** Click **Export CSV** to download `leaddesk-leads-YYYY-MM-DD.csv`. The export applies the **currently active search, status, and budget filters** and includes **all matching records across every page**, not just the currently visible page. Spreadsheet formula characters (`=`, `+`, `-`, `@`, tabs, newlines) are neutralized for safety.

---

## 4. Qualified Lead Webhook

When an administrator changes a lead's status to `qualified`:

- LeadDesk saves the status update **and** creates a persistent `WebhookEvent` record (`lead.qualified`) inside the same MongoDB transaction.
- External delivery runs **after** the database transaction commits. If the external service is down or slow, the lead **remains qualified**—webhook failures never roll back the status change.
- Each delivery includes:
  - `X-Webhook-Event: lead.qualified`
  - `X-Webhook-Event-Id: <eventId>`
  - `X-Webhook-Signature: sha256=<hmac-hex>` (HMAC SHA-256 of the exact raw JSON body using `WEBHOOK_SECRET`; the secret itself is never sent)
- **Retry Policy:**
  - Retries on network errors, timeouts (10 seconds), HTTP `408`, HTTP `429`, and HTTP `5xx`.
  - Exponential backoff: **1 minute → 5 minutes → 15 minutes → 60 minutes** (bounded `Retry-After` headers are respected up to 1 hour).
  - Permanent client errors (`400`, `401`, `403`, `404`, `422`) are marked `failed` immediately without retrying.
  - Default maximum attempts: `5` (`WEBHOOK_MAX_ATTEMPTS`). After max attempts, the event is marked `failed`.
- **At-Least-Once Delivery:** External webhook delivery may occasionally send the same event more than once (for example, if the receiver accepts the request but the network response times out). The receiving system must deduplicate using the stable `eventId` / `X-Webhook-Event-Id`.
- If a lead changes `qualified → contacted → qualified`, the second qualification is a new event with a new `eventId`.

---

## 5. Daily Summary Report

**Endpoint:** `GET /api/cron/daily`

- **Authentication:** Requires header `x-cron-secret: <CRON_SECRET>`. Secrets are never accepted via query parameters or request body.
- **Timezone:** `Asia/Kolkata` (IST, UTC+05:30).
- **Reporting Window:** Yesterday's full calendar day in IST, queried in UTC using `[startOfYesterday, startOfToday)`.
- **Returned Data:**
  - `date` and `timezone` (`Asia/Kolkata`)
  - `period.start` and `period.end` (ISO-8601 UTC timestamps)
  - `totalLeads`
  - `statusBreakdown` (`new`, `contacted`, `qualified`, `lost`)
  - `budgetBreakdown` (`Below ₹1 lakh`, `₹1L – ₹5L`, `₹5L – ₹10L`, `Above ₹10 lakh`)
- Categories with no leads are always returned as `0`. No personal lead data (names, emails, phones, companies, or messages) is included.

**Safe example request:**

```bash
curl -X GET http://localhost:3000/api/cron/daily \
  -H "x-cron-secret: <YOUR_CRON_SECRET>"
```

---

## 6. Environment Variables and Configuration

Configure all variables in `.env.local` for local development and in your hosting platform (e.g., Vercel Environment Variables) for production. Never commit `.env.local` or expose any of these as `NEXT_PUBLIC_*`.

| Variable | Purpose | Required | Secret | Where to Configure |
| --- | --- | --- | --- | --- |
| `MONGODB_URI` | MongoDB Atlas connection string (`mongodb://` or `mongodb+srv://`). | Yes | Yes | `.env.local` / Vercel |
| `ADMIN_PASSWORD` | Administrator login password (plaintext or pre-hashed bcrypt value). | Yes | Yes | `.env.local` / Vercel |
| `SESSION_SECRET` | Signing key for admin HS256 JWT sessions (minimum 32 bytes). | Yes | Yes | `.env.local` / Vercel |
| `QUALIFIED_LEAD_WEBHOOK_URL` | Destination HTTP/HTTPS URL for `lead.qualified` webhooks. | Optional (for webhook delivery) | No (keep private) | `.env.local` / Vercel |
| `WEBHOOK_SECRET` | Shared HMAC SHA-256 secret used to sign webhook payloads. | Optional (for webhook delivery) | Yes | `.env.local` / Vercel |
| `WEBHOOK_MAX_ATTEMPTS` | Maximum delivery attempts per webhook event (default: `5`). | No | No | `.env.local` / Vercel |
| `WEBHOOK_CRON_SECRET` | Bearer secret required by `POST /api/cron/webhooks`. | Optional (for webhook worker) | Yes | `.env.local` / Vercel |
| `CRON_SECRET` | Secret required in `x-cron-secret` header for `GET /api/cron/daily`. | Optional (for daily summary) | Yes | `.env.local` / Vercel |

---

## 7. Troubleshooting

| Issue | Possible Reason | What to Check | Recommended Action |
| --- | --- | --- | --- |
| **A. Admin cannot log in** | Wrong password, missing `ADMIN_PASSWORD`/`SESSION_SECRET`, or login rate limit reached (5 attempts per 15 min). | Verify server logs and environment variables; check for HTTP `429`. | Wait 15 minutes if rate-limited, verify env vars, restart server if changed. Never share passwords in public channels. |
| **B. Lead form submission fails** | Validation error, malformed request, or server/database outage. | Check highlighted inline field errors and browser/server logs. | Correct invalid fields (e.g., 10-digit Indian phone starting with 6–9) or retry if database is temporarily unavailable. |
| **C. MongoDB connection unavailable** | Invalid `MONGODB_URI`, Atlas network access rule blocking IP, or cluster paused. | Check `GET /api/health` (returns `503` when disconnected). | Verify `MONGODB_URI`, Atlas IP allowlist, and cluster status. |
| **D. Duplicate enquiry updates existing lead** | Same normalized email **OR** same phone submitted within the previous 24 hours. | Check `createdAt` of the existing lead in Atlas or dashboard. | This is expected behavior. Repeat submissions after 24 hours create a new lead. |
| **E. Rate limit prevents submission** | More than 5 public submissions from the same IP in a rolling hour. | Check for HTTP `429` and `Retry-After` response header. | Wait until the oldest submission ages past 1 hour and retry. |
| **F. CSV export fails** | Expired admin session (`401`) or database error (`500`). | Verify you are logged in and check dashboard error banner. | Sign in again if expired; retry or contact the technical maintainer if `500` persists. |
| **G. Qualified lead webhook fails** | Missing `QUALIFIED_LEAD_WEBHOOK_URL`/`WEBHOOK_SECRET`, receiver down, or permanent `4xx` error. | Check `webhook_events` collection in MongoDB (`status`, `attempts`, `lastError`). | Fix receiver/config and invoke `POST /api/cron/webhooks` to process due retries. |
| **H. Daily summary returns `401`** | Missing or incorrect `x-cron-secret` header. | Ensure scheduler sends `x-cron-secret` matching `CRON_SECRET`. | Update the scheduler's secret header without sharing the secret in logs or chat. |
| **I. Daily summary returns `500`** | `CRON_SECRET` is missing or MongoDB is unreachable. | Check server logs and `GET /api/health`. | Set `CRON_SECRET` in environment variables and verify MongoDB connectivity. |

---

## 8. Security and Access Control

- Only authorized administrators should have access to `/admin/dashboard`.
- Keep `ADMIN_PASSWORD`, `SESSION_SECRET`, `WEBHOOK_SECRET`, `WEBHOOK_CRON_SECRET`, `CRON_SECRET`, and `MONGODB_URI` strictly private.
- Never commit `.env.local` to Git.
- Always deploy over HTTPS so session cookies use the `Secure` attribute in production.
- Always click **Sign out** when using a shared computer.
- Restrict CSV exports to authorized staff and handle exported customer data responsibly.

---

## 9. Backup and Maintenance

- **MongoDB Backups:** Ensure backups are enabled in MongoDB Atlas. *(Automatic backups are managed in Atlas and are not configured inside this application repository.)*
- **Database Indexes:** Keep Mongoose indexes synced in Atlas (`leads`, `lead_identity_locks`, `rate_limits`, `webhook_events`).
- **Logs:** Review server logs periodically for repeated `500` errors, rate-limit spikes, or permanently failed webhook events.
- **Updates & Testing:** Update dependencies carefully and run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` before every deployment.

---

## 10. Contact and Escalation

Escalate to the designated technical maintainer when:

- `GET /api/health` repeatedly reports the database as disconnected.
- All administrators are unable to sign in.
- Webhook events repeatedly enter `failed` status.
- Unexpected data loss or deployment failures occur.

---

## SOP-07: Daily Status Update

Use this **exact one-line format** for daily status updates:

```text
Done: <max 3 items> | Blocked: <item or 'none'> | Next: <first task tomorrow> | Hours: <number>
```

**Example A – No blocker:**

`Done: Lead dashboard completed, CSV export tested | Blocked: none | Next: Verify webhook retry handling | Hours: 6`

**Example B – Blocker:**

`Done: API validation completed, tests passed | Blocked: MongoDB connection unavailable | Next: Restore database connection and rerun tests | Hours: 5`

**Escalation Rule:**

If a blocker remains unresolved for **more than four hours**:
- Tag the designated backup person.
- Do **not** escalate directly to the founder.
- Clearly state the impact and the specific support required.

---

## Automation Workflow

### Daily Automation (Lead Reporting)

| Step | Actor / Type | Description |
| --- | --- | --- |
| 1 | Proposed (external scheduler) | Trigger daily in the morning (e.g., Vercel Cron or GitHub Actions). |
| 2 | Implemented (`GET /api/cron/daily`) | Validate `x-cron-secret` header using timing-safe comparison. |
| 3 | Implemented (`src/lib/daily-summary.ts`) | Calculate yesterday's `Asia/Kolkata` calendar-day boundaries in UTC. |
| 4 | Implemented (MongoDB `$facet`) | Aggregate `totalLeads`, `statusBreakdown`, and `budgetBreakdown`. |
| 5 | Implemented (`GET /api/cron/daily`) | Return JSON summary with `Cache-Control: no-store`. |
| 6 | Proposed (future integration) | Deliver/archive the report to an external reporting destination (email/Slack is **not** currently implemented). |
| 7 | Human | Authorized team member reviews the daily summary. |
| 8 | Human / Monitoring | On failure (`401`/`500`), logs are reviewed and the technical maintainer is notified. |

### Weekly Automation (Lead Review)

| Step | Actor / Type | Description |
| --- | --- | --- |
| 1 | Proposed (external scheduler / reminder) | Trigger every Monday morning. |
| 2 | Human / Existing Dashboard | Open `/admin/dashboard` and review leads created during the previous week. |
| 3 | Existing Dashboard | Filter and group leads by status and budget tier. |
| 4 | Human | Identify `new`, `contacted`, `qualified`, and `lost` leads. |
| 5 | Human | Review pending follow-ups for `new` and `contacted` leads. |
| 6 | Existing Feature (`GET /api/admin/export`) | Export filtered leads to CSV if needed for offline review. |
| 7 | Human | Manager checks the summary/export. |
| 8 | Human | Manager assigns follow-up actions to the team. |

---

## Qualified Lead Notification Workflow

1. Administrator marks a lead as `qualified` in `/admin/dashboard`.
2. LeadDesk updates the lead status, appends a `statusHistory` entry, and inserts a `pending` `WebhookEvent` in one MongoDB transaction.
3. After the transaction commits, LeadDesk attempts a signed `POST` request to `QUALIFIED_LEAD_WEBHOOK_URL` with `X-Webhook-Signature` and `X-Webhook-Event-Id`.
4. If the receiver responds with `2xx`, the event is marked `delivered`.
5. If a transient error occurs (network error, timeout, `408`, `429`, `5xx`), LeadDesk schedules a retry with exponential backoff (**1m → 5m → 15m → 60m**).
6. The protected worker endpoint `POST /api/cron/webhooks` (using `Authorization: Bearer <WEBHOOK_CRON_SECRET>`) processes due retries and recovers expired processing leases.
7. Permanent client errors (`400`, `401`, `403`, `404`, `422`) or exhausted attempts (`maxAttempts`, default `5`) mark the event as `failed`.
8. The technical maintainer reviews failed events in MongoDB.

This workflow removes manual copy-pasting to downstream systems, keeps a stable `eventId` so receivers can safely deduplicate at-least-once deliveries, and guarantees that webhook outages never undo a lead's `qualified` status.

---

## Workflow Diagrams

### Diagram 1: Daily Reporting Workflow

```mermaid
flowchart TD
    A["External Scheduler (Proposed)"] --> B["GET /api/cron/daily (Implemented)"]
    B --> C{"Valid x-cron-secret?"}
    C -- "No" --> D["Return 401 / Log Failure"]
    C -- "Yes" --> E["Compute Yesterday IST Range (UTC)"]
    E --> F["MongoDB $facet Aggregation"]
    F --> G["Return JSON Summary (no-store)"]
    G --> H["Deliver to Reporting Channel (Proposed)"]
    H --> I["Human Reviews Report"]
```

### Diagram 2: Weekly Lead Review Workflow

```mermaid
flowchart TD
    A["Monday Morning Trigger (Proposed)"] --> B["Open /admin/dashboard (Implemented)"]
    B --> C["Filter by Status & Budget"]
    C --> D["Review New / Contacted / Qualified / Lost"]
    D --> E{"Need Offline Copy?"}
    E -- "Yes" --> F["Export Filtered CSV (Implemented)"]
    E -- "No" --> G["Manager Reviews Pipeline"]
    F --> G
    G --> H["Assign Follow-Up Actions (Human)"]
```

### Diagram 3: Qualified Lead Webhook Workflow

```mermaid
flowchart TD
    A["Admin Marks Lead Qualified"] --> B["MongoDB Transaction: Update Lead + Create WebhookEvent"]
    B --> C["Commit (Lead Status Saved)"]
    C --> D["POST Webhook with HMAC Signature & eventId"]
    D --> E{"HTTP 2xx?"}
    E -- "Yes" --> F["Mark Event delivered"]
    E -- "No" --> G{"Transient Error & Attempts < maxAttempts?"}
    G -- "Yes" --> H["Schedule Retry (1m / 5m / 15m / 60m)"]
    H --> I["POST /api/cron/webhooks Claims Due Event"]
    I --> D
    G -- "No" --> J["Mark Event failed for Maintainer Review"]
```
