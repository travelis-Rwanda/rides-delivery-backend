# Rides Delivery Backend System

Backend system for courier and package delivery services integrated with the Rides platform in Rwanda.

## Features

- **Multi-Category Delivery**: Parcel, Restaurant, Shop, and Cargo delivery support
- **Seller Marketplace**: Restaurants, shops and individual sellers publish products; customers buy from a seller's catalogue and the normal delivery flow handles fulfilment
- **Negotiation-Based Pricing**: Drivers submit price offers; customers choose the best option
- **Real-Time Tracking**: Continuous driver location updates during delivery
- **Comprehensive Status Management**: Handles full delivery lifecycle including failures, returns, refunds, and disputes
- **Mobile Money Integration**: Payment processing through MTN Mobile Money and Airtel Money
- **Module Integration**: Seamless connections with Restaurant, Shop, and Collection Point modules

## Technology Stack

- **Runtime**: Node.js (built-in `node:http`, no web framework)
- **Database**: PostgreSQL
- **Migrations**: Knex.js
- **Authentication**: JWT integration with Rides Platform
- **Caching**: Redis
- **Payment**: MTN Mobile Money & Airtel Money
- **Testing**: Jest & Supertest

## Prerequisites

- Node.js >= 16.x
- PostgreSQL >= 13.x
- Redis >= 6.x

## Installation

1. Clone the repository
2. Install dependencies:
   ```bash
   npm install
   ```

3. Copy environment variables:
   ```bash
   cp .env.example .env
   ```

4. Configure your `.env` file with appropriate values

5. Run database migrations:
   ```bash
   npm run migrate
   ```

6. Start the development server:
   ```bash
   npm run dev
   ```

## Scripts

- `npm start` - Start production server
- `npm run dev` - Start development server with nodemon
- `npm test` - Run tests with coverage
- `npm run test:watch` - Run tests in watch mode
- `npm run migrate` - Run database migrations
- `npm run migrate:rollback` - Rollback last migration
- `npm run migrate:make <name>` - Create new migration

## API Documentation

API runs on `http://localhost:3000` by default.

- Swagger UI: `http://localhost:3000/api-docs`
- OpenAPI JSON: `http://localhost:3000/api-docs.json`

The Swagger UI includes all handover endpoints (delivery requests, negotiation,
payments, trips, earnings, events and the Mobile Money webhook). Use "Authorize"
in the UI to supply the bearer token from `/api/auth/login`.

### Health Check
```
GET /health
```

### API Base URL
```
/api
```

All endpoints below are relative to that base unless marked otherwise. Protected
routes expect `Authorization: Bearer <token>`; get the token from
`POST /api/auth/login` (or `POST /api/auth/register`). Rate limits are 100
requests/minute per authenticated user and 20 requests/minute per anonymous IP.

Responses from the controller-based routes use `{ success: true, data: ... }`
(and a `message` where relevant). Handover/trip endpoints return the domain
object directly. Errors always use
`{ error: { code, message, timestamp, details? } }`.

### Endpoint reference

| Method | Path | Access | Purpose / key body fields |
| --- | --- | --- | --- |
| `GET` | `/health` | public | Liveness probe. |
| `GET` | `/api-docs` | public | Swagger UI. |
| `GET` | `/api-docs.json` | public | Raw OpenAPI document. |
| `POST` | `/api/auth/register` | public | `username`, `email`, `phoneNumber` (`+250XXXXXXXXX`), `password`, optional `role` (`customer`/`driver`/`seller`/`admin`), `gender`, `address`. Seller accounts also require `sellerType` (`restaurant`/`shop`/`individual`/`other`) and `businessName`. Returns user + JWT. |
| `POST` | `/api/auth/login` | public | `login` (email/username/phone) + `password`. Returns user + JWT. |
| `GET` | `/api/auth/me` | bearer | Current user profile. |
| `PATCH` | `/api/auth/profile` | bearer | Update `username`, `email`, `phoneNumber`, `address`, `gender`, `categoryPreferences`; sellers may also update `sellerType`, `businessName`, `businessDescription`. |
| `POST` | `/api/auth/change-password` | bearer | `currentPassword`, `newPassword` (min 8 chars). |
| `POST` | `/api/auth/toggle-availability` | driver | Flip `isAvailable`. |
| `POST` | `/api/deliveries` | customer | Order: coordinates (4), `category` (`Parcel`/`Restaurant`/`Shop`/`Cargo`), `itemDescription`, optional recipient phone and category details. To buy from a seller add `items: [{ productId, quantity }]` (all items must belong to one seller); the server validates stock, decrements it and records `sellerId` + `sellerSubtotalRWF`. Status starts `open`. |
| `GET` | `/api/deliveries` | bearer | Role-filtered list. Filters: `status`, `category`, `limit` (1–100, default 50), `offset`. |
| `GET` | `/api/deliveries/:id` | owner / assigned driver / seller / admin | Legacy order detail with price offers. |
| `DELETE` | `/api/deliveries/:id/cancel` | customer / seller / admin | Customer: `open`, `negotiating`, `confirmed`; seller: `confirmed`, `preparing`, `ready_for_pickup`; admin: any non-terminal order. Optional `reason`. Restores product stock. |
| `GET` | `/api/deliveries/my-orders` | bearer | Caller's orders; `status`, `limit`, `offset`. |
| `GET` | `/api/deliveries/statistics` | bearer | Counts by status. |
| `GET` | `/api/deliveries/:id/status` | owner / assigned driver / seller / admin | Current status, allowed next statuses and timeline. |
| `POST` | `/api/deliveries/:id/status` | role rules apply | `status` + optional `reason`. Drivers: pickup/delivery/failure; customers: cancel; sellers: `preparing` then `ready_for_pickup` on their own orders; admins: any transition. |
| `GET` | `/api/products` | public | Browse available products. Filters: `sellerId`, `category`, `search`, `available`, `limit`, `offset`. |
| `POST` | `/api/products` | seller | Create a product: `name`, `category`, `priceRWF`, optional `description`, `imageUrl`, `stock`, `isAvailable`. |
| `GET` | `/api/products/my` | seller | The signed-in seller's products, including unavailable ones. |
| `GET` | `/api/products/:id` | public | Product detail with seller information. |
| `PATCH` | `/api/products/:id` | seller owner / admin | Partial product update (price, stock, availability, etc.). |
| `DELETE` | `/api/products/:id` | seller owner / admin | Soft-delete a product from the catalogue. |
| `GET` | `/api/sellers` | public | Seller directory. Filters: `sellerType`, `search`, `limit`, `offset`. |
| `GET` | `/api/sellers/:id` | public | Seller storefront with their available products. |
| `GET` | `/api/sellers/me/orders` | seller | Incoming orders for the signed-in seller. |
| `POST` | `/api/delivery-requests/:requestId/price-requests` | customer | Legacy negotiation: `targetPriceRWF` and/or `message`. |
| `POST` | `/api/delivery-requests/:requestId/offers` | driver | Legacy bid: `offeredPriceRWF`. Requires an available, active Rides driver. |
| `GET` | `/api/delivery-requests/:requestId/offers` | customer / admin | Non-rejected legacy bids, cheapest first. |
| `POST` | `/api/delivery-requests/:requestId/offers/:offerId/accept` | customer | Accepts a bid, creates the booking and confirms the order. |
| `POST` | `/api/bookings/:bookingId/payment-method` | customer | `paymentMethod`: `MTN_Mobile_Money` or `Airtel_Money`. Records a pending transaction only. |
| `GET` | `/api/bookings/:bookingId/payment` | customer / admin | Payment transaction for a booking (may be `null`). |
| `POST` | `/api/delivery-requests` | customer | Handover job: `service` (`parcel`/`cargo`), `size`, contacts, `pickup`, `destination`, optional points/route, `previewConfirmed`. |
| `GET` | `/api/delivery-requests/:id` | owner / assigned driver | Handover job detail. |
| `POST` | `/api/delivery-requests/:id/negotiation` | customer | Compute server minimum fare, rank drivers, open negotiation with first offer. |
| `GET` | `/api/delivery-requests/:id/negotiation` | customer / assigned driver | Offers, assignment order, message counts and deadlines. |
| `POST` | `/api/delivery-requests/:id/negotiation/offers` | customer / assigned driver | `amount` (whole RWF, ≥ minimum fare). Offers must alternate, max 3 per side. |
| `POST` | `/api/negotiations/:id/offers` | customer / assigned driver | Same as above when the client already has the negotiation id. |
| `POST` | `/api/offers/:id/accept` | receiving party | Lock the fare; the offer author cannot accept their own offer. |
| `POST` | `/api/offers/:id/decline` | receiving party | Move the job to the next ranked driver. |
| `POST` | `/api/delivery-requests/:id/payments` | customer | `method` (`mtn_momo`/`airtel_money`), `phone`. Requires a locked fare. Amount is server-computed. |
| `GET` | `/api/delivery-requests/:id/payment` | customer | `?scope=delivery` (default) or `?scope=tip`; includes attempts. |
| `POST` | `/api/payment-attempts/:id/cancel` | customer | Cancel an open (`initiated`/`pending`) attempt. |
| `POST` | `/api/delivery-requests/:id/tip-payments` | customer | `amount`, `method`, `phone`. Only after the trip is completed; one tip per trip. |
| `POST` | `/api/webhooks/mobile-money` | signed, no bearer | Provider callback: `eventId`, `provider`, `attemptId`, `status` (`succeeded`/`failed`), `providerRef`, `failureReason`. Requires `x-webhook-signature` = HMAC-SHA256 of the raw body with `MOBILE_MONEY_WEBHOOK_SECRET` (optional `sha256=` prefix). Idempotent by `eventId`. |
| `GET` | `/api/drivers/me/jobs` | driver | Negotiations assigned to the signed-in driver. |
| `POST` | `/api/drivers/me/capability` | driver | `vehicle` (`moto`/`cab`/`hilux`), `latitude` + `longitude` together, `openingAskPercent` (100–500, default 110). |
| `GET` | `/api/drivers/me/earnings` | driver | Day/week (Kigali time) and all-time totals; tips included. |
| `GET` | `/api/drivers/me/earnings/history?limit=10` | driver | Completed trips, newest first. |
| `GET` | `/api/trips?role=customer\|driver` | bearer | Trips for the caller; `role` defaults to the caller's role. |
| `GET` | `/api/trips/:requestId` | customer / assigned driver | Trip state, history, fare split, tip and rating. |
| `POST` | `/api/trips/:requestId/start-driving` | driver | Move trip to `on-the-way`. |
| `POST` | `/api/trips/:requestId/pick-up` | driver | Move trip to `in-transit`. |
| `POST` | `/api/trips/:requestId/confirm-pickup` | customer | Record pickup confirmation while `in-transit`. |
| `POST` | `/api/trips/:requestId/deliver` | driver | `multipart/form-data` with `photo` (JPEG/PNG/WebP/HEIC, ≤ 5 MB default). Moves trip to `delivered`. |
| `GET` | `/api/trips/:requestId/proof-photo` | customer / assigned driver | Download the stored proof image. |
| `POST` | `/api/trips/:requestId/complete` | customer | Confirm completion of a delivered trip. |
| `POST` | `/api/trips/:requestId/rating` | customer | `stars` (1–5), optional `review`. One rating per completed trip. |
| `GET` | `/api/events` | bearer | Server-sent events (`text/event-stream`) for negotiation, payment, tip and trip updates. |

Any other `/api/*` path returns `404` with `error.code = "NOT_FOUND"`.

### Typical handover flow

```
POST /api/delivery-requests            (customer creates a confirmed job)
POST /api/drivers/me/capability        (driver opts in with vehicle + location)
POST /api/delivery-requests/:id/negotiation
POST /api/delivery-requests/:id/negotiation/offers   (counter-offers)
POST /api/offers/:id/accept            (fare is locked)
POST /api/delivery-requests/:id/payments
POST /api/webhooks/mobile-money        (signed outcome creates the trip)
POST /api/trips/:id/start-driving → pick-up → deliver → confirm-pickup → complete
POST /api/trips/:id/rating
POST /api/delivery-requests/:id/tip-payments
```

### Typical seller flow

```
POST /api/auth/register                (role=seller + sellerType + businessName)
POST /api/products                     (seller publishes products)
GET  /api/sellers/:id                  (customer opens the storefront)
GET  /api/products?sellerId=...        (customer browses the catalogue)
POST /api/deliveries                   (customer orders items: [{ productId, quantity }])
GET  /api/sellers/me/orders            (seller sees incoming orders)
POST /api/deliveries/:id/status        (seller: preparing → ready_for_pickup)
POST /api/deliveries/:id/status        (driver: out_for_delivery → delivered)
```

Stock is decremented atomically when the order is created and restored if the order is cancelled.

## Project Structure

```
.
├── src/
│   ├── config/           # Configuration files
│   ├── middleware/       # Auth and rate-limit middleware
│   ├── http/             # Native HTTP router, body parser and response helpers
│   ├── routes/          # API routes
│   ├── controllers/     # Request handlers
│   ├── services/        # Business logic
│   ├── models/          # Database queries
│   ├── validators/      # Input validation schemas
│   ├── utils/           # Utility functions
│   ├── app.js           # Native HTTP app setup
│   └── index.js         # Application entry point
├── migrations/          # Database migrations
├── __tests__/          # Test files
└── package.json

```

## Deploy to Render

`render.yaml` is a Render Blueprint that provisions a PostgreSQL database and
the web service:

1. In Render, choose **New → Blueprint** and connect this repository.
2. Deploy the `main` branch. The blueprint runs `npm ci && npx prisma generate`
   as the build command, `npm run migrate` as the pre-deploy command, and serves
   on `/health`.
3. `JWT_SECRET`, `MOBILE_MONEY_WEBHOOK_SECRET` and `DATABASE_URL` are wired
   automatically. Set `RIDES_PLATFORM_API_URL` and `RIDES_PLATFORM_JWT_SECRET`
   in the dashboard when enabling the Rides Platform integration.
4. Proof photos are stored on the attached 1 GB persistent disk at
   `/data/proof-photos` (`PROOF_PHOTO_DIRECTORY`). Persistent disks require a
   paid web service plan, so use `0.5c-512mb` or higher rather than `free`.

Keep the service at **1 instance**: SSE events, expiry timers and rate limiting
are in-memory.

## Environment Variables

See `.env.example` for all available configuration options.

## Testing

`npm test` runs the full Jest suite **with coverage**. It includes:

- service-level tests for status transitions, negotiation, money, phones and the rate limiter;
- `api.smoke.test.js`, an HTTP-level sweep of **every registered endpoint** (health/docs, auth, seller registration, products, storefronts, legacy orders, offers, bookings, handover requests, negotiation, payments, webhook, driver workspace, trips and SSE). It uses in-memory fakes for Prisma, auth headers, the handover store and the external Rides Platform lookup, so it needs no running database;
- route/spec checks that keep the Swagger document in sync.

Run the whole suite with coverage:
```bash
npm test
```

Run a single suite while developing:
```bash
npm run test:watch
# or
node --experimental-vm-modules node_modules/jest/bin/jest.js --runInBand __tests__/api.smoke.test.js
```

The suite does not require PostgreSQL or Redis. For a real deployment check,
start the server (`npm run dev`) and call `GET /health` plus the read routes in
the table above with a real bearer token.

## License

ISC
