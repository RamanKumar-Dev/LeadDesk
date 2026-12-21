# LeadDesk

Lead management application built with Next.js App Router, TypeScript, Tailwind CSS, MongoDB Atlas, Mongoose, Zod, `bcryptjs`, `jose`, and Vitest.

For day-to-day administration, SOP-07, automation workflows, troubleshooting, and escalation procedures, see [OPERATIONS.md](./OPERATIONS.md).

## Qualified Lead Webhook

When an admin changes a lead's status to `qualified`, LeadDesk atomically updates the lead and enqueues a persistent `WebhookEvent` record (`lead.qualified`) inside a MongoDB transaction. External HTTP delivery happens strictly **after** the transaction commits, so a webhook outage never rolls back lead qualification.

### Environment Variables

Configure these server-side variables in `.env.local` (never expose them as `NEXT_PUBLIC_*`):

- `QUALIFIED_LEAD_WEBHOOK_URL` — Destination HTTPS endpoint for `POST` delivery.
- `WEBHOOK_SECRET` — Shared secret used to generate HMAC SHA-256 signatures.
- `WEBHOOK_MAX_ATTEMPTS` — Maximum delivery attempts per event (default: `5`).
- `WEBHOOK_CRON_SECRET` — Bearer token required by `POST /api/cron/webhooks`.

### Payload Format

```json
{
  "event": "lead.qualified",
  "eventId": "unique-event-id",
  "timestamp": "2026-12-21T12:00:00.000Z",
  "data": {
    "leadId": "lead-id",
    "name": "Raman Kumar",
    "email": "raman@example.com",
    "phone": "9876543210",
    "company": "Example Company",
    "budget": "₹5L – ₹10L",
    "message": "Interested in the service",
    "status": "qualified"
  }
}
```

### Signature Verification

Every delivery includes:

- `X-Webhook-Event: lead.qualified`
- `X-Webhook-Event-Id: <eventId>`
- `X-Webhook-Signature: sha256=<hmac-hex>`

Receivers should verify `X-Webhook-Signature` by computing `HMAC-SHA256(WEBHOOK_SECRET, rawRequestBody)` and comparing with `crypto.timingSafeEqual`.

### Retries & At-Least-Once Semantics

- Transient errors (network errors, timeouts, HTTP `408`, `429`, `5xx`) are retried with exponential backoff: **1 min → 5 min → 15 min → 60 min** (respecting bounded `Retry-After` headers).
- Permanent client errors (`400`, `401`, `403`, `404`, `422`) are marked `failed` immediately.
- Delivery is **at-least-once**: receivers should deduplicate using the stable `eventId` / `X-Webhook-Event-Id`.

### Processing Worker Endpoint

Trigger pending retries and expired-lease recovery with:

```bash
curl -X POST https://your-domain.example/api/cron/webhooks \
  -H "Authorization: Bearer $WEBHOOK_CRON_SECRET"
```

## Daily Summary Cron API

`GET /api/cron/daily` returns yesterday's lead analytics for the `Asia/Kolkata` (IST) calendar day using an exclusive UTC upper bound (`[startOfYesterday, startOfToday)`).

### Environment Variable

- `CRON_SECRET` — Required server-side secret (never expose as `NEXT_PUBLIC_*`).

### Authentication

Requests must include the header:

```
x-cron-secret: <CRON_SECRET>
```

### Local Testing

Enter the exact `CRON_SECRET` value from `.env.local` when prompted; it will not be echoed.

```bash
printf 'CRON_SECRET: '
read -s CRON_SECRET
printf '\n'
curl -X GET http://localhost:3000/api/cron/daily \
  -H "x-cron-secret: $CRON_SECRET"
unset CRON_SECRET
```

This endpoint does not run automatically on its own; configure an external scheduler (such as Vercel Cron or GitHub Actions) to invoke it daily.

