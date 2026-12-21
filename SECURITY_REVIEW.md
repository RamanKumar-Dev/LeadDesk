# LeadDesk Security Review

## 1. Focused Security Audit Summary

| Check | Status | Notes |
| --- | --- | --- |
| Authentication & Authorization | PASS | Single-admin password verified via `bcryptjs`; HS256 JWT via `jose` validates signature, `exp`, `iss`, `aud`, `sub`, `role`. Cookie `leaddesk_session` is `HttpOnly`, `SameSite=Strict`, `Path=/`, `Secure` in production. All admin APIs call `requireAdmin()`. |
| Input Validation | PASS | Server-side Zod `.strict()` schemas validate all request bodies, query params, pagination (`limit <= 100`), Indian phone format, budgets, and ObjectIds. |
| Database Security | PASS | Parameterized Mongoose queries, regex metacharacter escaping (`escapeRegex()`), explicit field allowlists (no mass assignment), non-unique email/phone indexes paired with `LeadIdentityLock` transactions for 24h OR deduplication. |
| API Security & CSRF | PASS | `verifySameOriginRequest()` guards `POST /api/auth/login`, `POST /api/auth/logout`, and `PATCH /api/admin/leads/[id]`. Persistent MongoDB rate limiting protects both public lead submissions (5/hr) and admin login (5/15m). `Cache-Control: no-store` set on private/auth/cron endpoints. |
| Secret Management | PASS | No hardcoded secrets or credentials in `src/`. `.env.local` is ignored by `.gitignore`; `.env.example` contains placeholders only. |
| CSV Security | PASS | `sanitizeCsvCell()` prefixes cells starting with `=`, `+`, `-`, `@`, `\t`, `\r`, `\n` with `'` before RFC 4180 quoting. |
| Webhook Security | PASS | HMAC SHA-256 signature (`X-Webhook-Signature: sha256=...`) over exact raw JSON body; `AbortSignal.timeout(10000)`; bounded exponential backoff; atomic claim with processing lease; `timingSafeEqual` for `WEBHOOK_CRON_SECRET` and `CRON_SECRET`. |

### Findings & Remaining Considerations

| Issue | Severity | Affected File | Recommendation / Status |
| --- | --- | --- | --- |
| Stateless JWT revocation | Low | `src/lib/session-token.ts` | Logout clears the browser cookie on that device; rotate `SESSION_SECRET` or add a server-side session store if immediate global revocation is required. Not modified. |
| No explicit request body size limit at app layer | Low | `src/app/api/leads/route.ts` | Field lengths are capped by Zod; enforce platform body limits (e.g., Vercel defaults or reverse proxy) in production. |
| Live MongoDB integration tests | Low | `tests/` | Unit tests mock Mongoose; run an integration suite against a staging Atlas cluster before major releases. |
| Missing `updatePipeline: true` (previously fixed) | Medium | `src/lib/rate-limit.ts` | Fixed in Module 5 testing for Mongoose 9 compatibility; covered by unit assertion in `tests/rate-limit.test.ts`. |

---

## 2. Bug Hunt: Insecure Express Login Snippet

> **Note:** The original Express login snippet from the assessment materials was **not found** in this repository. The snippet below is a **clearly labeled illustrative example** created for review purposes and is not claimed to be the original assessment snippet.

### Illustrative Insecure Snippet

```js
app.post("/login", async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email, password });
  if (!user) return res.status(401).json({ error: "User not found or wrong password" });
  const token = jwt.sign({ user }, "hardcoded-secret");
  res.json({ token, user });
});
```

### Issues Identified

1. **Plaintext password query/comparison** — Storing/matching raw passwords exposes all accounts if the database leaks. *Fix:* Query by `email` only and compare with `bcrypt.compare(password, user.passwordHash)`.
2. **Hardcoded JWT secret** — `"hardcoded-secret"` in source code lets attackers forge arbitrary tokens. *Fix:* Load a strong secret from `process.env.JWT_SECRET` (fail fast if missing).
3. **Missing input validation** — Non-string/object payloads enable NoSQL operator injection (e.g., `{ "$ne": "" }`). *Fix:* Validate `email` and `password` strictly with Zod.
4. **Missing rate limiting** — Allows unlimited brute-force attempts. *Fix:* Apply persistent per-IP/per-account rate limiting returning HTTP `429`.
5. **Sensitive data exposure & token in JSON** — Returning `{ token, user }` leaks `passwordHash` and invites `localStorage` XSS theft. *Fix:* Send only minimal claims in an `HttpOnly`, `Secure`, `SameSite=Strict` cookie and return safe user fields only.
6. **Missing JWT expiration & error handling** — Tokens without `expiresIn` live forever; uncaught errors can leak stack traces. *Fix:* Set `expiresIn`, wrap in `try/catch`, and return generic error messages.

### Corrected Secure Express Login Implementation

```js
const { z } = require("zod");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(256),
}).strict();

app.post("/login", loginRateLimiter, async (req, res) => {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    return res.status(500).json({ success: false, message: "Authentication unavailable." });
  }

  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: "Invalid login request." });
  }

  try {
    const user = await User.findOne({ email: parsed.data.email }).select("_id role passwordHash");
    const valid = user ? await bcrypt.compare(parsed.data.password, user.passwordHash) : false;

    if (!user || !valid) {
      return res.status(401).json({ success: false, message: "Invalid credentials." });
    }

    const token = jwt.sign(
      { sub: user._id.toString(), role: user.role },
      secret,
      { algorithm: "HS256", expiresIn: "24h", issuer: "leaddesk", audience: "leaddesk-admin" }
    );

    res.cookie("session", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: 24 * 60 * 60 * 1000,
    });

    return res.status(200).json({ success: true, message: "Login successful." });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to sign in. Please try again." });
  }
});
```
