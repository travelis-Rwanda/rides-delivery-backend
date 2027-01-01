# Mobile-preview delivery rules

Implementation of the mobile-preview handover rules (negotiation, payments,
trips, tips, ratings and driver earnings) inside the existing backend. There is
no separate handover module or versioned API: these endpoints live on the same
`/api` surface as the rest of the app and reuse its controllers, middleware and
error envelope.

All endpoints require a bearer token from the existing `/api/auth` routes,
except the Mobile Money webhook. Errors use the existing envelope:
`{ error: { code, message, timestamp, details? } }` with 403 / 409 / 422 as
described in the handover.

## What the server owns

- Minimum fares, fee split, packaging tax, totals, tips and earnings. Client
  amounts are never trusted for delivery payments; the server computes them.
- Driver ranking (cheapest opening ask, or nearest for urgent pinned jobs),
  offer alternation, three messages per side, and the 60-second offer clock.
  If the assigned rider does not respond to the client's offer within that
  minute, the offer expires and is carried to the next live rider with a fresh
  60-second clock (or `job.no-drivers` when none are online).
- Payment attempts, the 120-second pending expiry, signed/idempotent webhooks,
  automatic trip creation, and tip recording.
- Trip transitions, proof-photo requirement, timestamps/history and permissions.
- Kigali-time day/week boundaries for earnings.

Timers are persisted as deadlines and rechecked by a startup/restart sweep, so
they survive a process restart. The same sweep deletes proof photos older than
`PROOF_PHOTO_RETENTION_DAYS` (default 90). Realtime events are available over SSE at
`GET /api/events`; swap the in-memory fan-out for push/WebSocket in production.

## Endpoints

All of the endpoints below are also available in Swagger UI at
`http://localhost:3000/api-docs` (raw spec: `GET /api-docs.json`). Use the
"Authorize" button with a bearer token from `/api/auth/login`; only the Mobile
Money webhook is unauthenticated.

### Requests and negotiation
- `POST /api/delivery-requests` (customer)
- `GET /api/delivery-requests/:id`
- `POST /api/delivery-requests/:id/negotiation`
- `GET /api/delivery-requests/:id/negotiation`
- `POST /api/delivery-requests/:id/negotiation/offers` — `{ amount }`
- `POST /api/negotiations/:id/offers` — `{ amount }`
- `POST /api/offers/:id/accept`
- `POST /api/offers/:id/decline`
- `GET /api/drivers/me/jobs`
- `POST /api/drivers/me/capability` — `{ vehicle, latitude?, longitude?, openingAskPercent? }`

### Payments
- `POST /api/delivery-requests/:id/payments` — `{ method, phone }`
- `GET /api/delivery-requests/:id/payment`
- `POST /api/delivery-requests/:id/tip-payments` — `{ amount, method, phone }`
- `POST /api/payment-attempts/:id/cancel` — only while the attempt is `initiated`
- `POST /api/webhooks/mobile-money` — signed with `x-webhook-signature`

### Trips
- `GET /api/trips?role=customer|driver`, `GET /api/trips/:requestId`
- `POST /api/trips/:requestId/start-driving` / `pick-up` / `deliver` / `complete`
- `POST /api/trips/:requestId/confirm-pickup`
- `POST /api/trips/:requestId/rating` — `{ stars, review? }`
- `GET /api/trips/:requestId/proof-photo`
- `POST /api/trips/:requestId/deliver` is multipart with a `photo` field
  (JPEG/PNG/WebP/HEIC, max 5 MB by default).

### Earnings
- `GET /api/drivers/me/earnings`
- `GET /api/drivers/me/earnings/history?limit=10`

## Database

`npm run migrate` applies the Prisma migrations, including
`20261127102222_handover_spec`, which adds the new tables without touching the
legacy delivery tables. The legacy `migrate:rollback` script is unchanged.

## Configuration

All prices and limits live in `src/config/index.js` (`pricing`, `handover`,
`mobileMoney`) and can be overridden with environment variables (see
`.env.example`). Defaults match the handover document.

## Simulated Mobile Money

`MOBILE_MONEY_MODE=mock` (default) starts an attempt, then posts a signed
`succeeded` outcome to the webhook after a short delay. The app never supplies
the result. For production, set the mode to `live`, implement the provider
initiation call in `src/services/mobileMoneyService.js`, and configure
`MOBILE_MONEY_WEBHOOK_SECRET` so only signed callbacks can change a payment.

## Shop bookings

A request created with `bookingSource: "shop"` is tracked by the shop's own
flow. A successful delivery payment does **not** create a trip for it.

## Tests

`npm test` runs the domain and service suites (no database required), covering
money, phones, matching, negotiation/expiry, payments/webhooks, trips, tips,
ratings and earnings.
