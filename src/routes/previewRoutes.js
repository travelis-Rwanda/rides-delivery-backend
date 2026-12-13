/**
 * Mobile-preview delivery rules, wired into the existing /api surface.
 * No versioned API: these handlers share the same controllers and routes as
 * the rest of the backend. Authentication is attached per route so that an
 * unknown /api/* path still reaches the application's 404 handler.
 */

import { createRouter } from "../http/router.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import {
  createDeliveryJob,
  getDeliveryJob,
} from "../controllers/deliveryController.js";
import {
  startNegotiation,
  getNegotiation,
  sendCounterOffer,
} from "../controllers/negotiationController.js";
import {
  acceptCounterOffer,
  declineCounterOffer,
} from "../controllers/offerController.js";
import {
  startDeliveryPayment,
  startTipPayment,
  getPayment,
  cancelPaymentAttempt,
  mobileMoneyWebhook,
} from "../controllers/bookingPaymentController.js";
import {
  listTrips,
  getTrip,
  startDriving,
  pickUp,
  deliver,
  confirmPickup,
  completeTrip,
  rateDriver,
  proofPhoto,
  driverJobs,
  upsertCapability,
  earnings,
  earningsHistory,
  events,
} from "../controllers/statusController.js";

const router = createRouter();

/**
 * @openapi
 * /api/webhooks/mobile-money:
 *   post:
 *     tags: [Webhooks]
 *     summary: Apply a signed Mobile Money outcome
 *     description: Provider callback. No bearer token is required; the raw request body must be signed. Idempotent by eventId.
 *     security: []
 *     parameters:
 *       - in: header
 *         name: x-webhook-signature
 *         required: true
 *         schema: { type: string }
 *         description: HMAC signature of the raw request body
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: "#/components/schemas/MobileMoneyWebhook"
 *     responses:
 *       200:
 *         description: Outcome applied, duplicate or ignored
 *         content:
 *           application/json:
 *             schema:
 *               oneOf:
 *                 - $ref: "#/components/schemas/Payment"
 *                 - type: object
 *                   properties:
 *                     duplicate: { type: boolean, example: true }
 *                     ignored: { type: boolean, example: true }
 *                     reason: { type: string, example: unknown attempt }
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       422:
 *         $ref: "#/components/responses/UnprocessableEntity"
 */
router.post("/webhooks/mobile-money", mobileMoneyWebhook);

/**
 * @openapi
 * /api/delivery-requests:
 *   post:
 *     tags: [Delivery Requests]
 *     summary: Create a preview delivery request
 *     description: Server validates contacts, money and coordinates. previewConfirmed must be true before negotiation can start.
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: "#/components/schemas/DeliveryJobRequest"
 *     responses:
 *       201:
 *         description: Created delivery request
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/DeliveryJob"
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       403:
 *         $ref: "#/components/responses/Forbidden"
 *       422:
 *         $ref: "#/components/responses/UnprocessableEntity"
 */
router.post("/delivery-requests", authenticate, requireRole("customer"), createDeliveryJob);

/**
 * @openapi
 * /api/delivery-requests/{id}:
 *   get:
 *     tags: [Delivery Requests]
 *     summary: Get a delivery request
 *     description: Available to the owning customer or the assigned/assigned-trip driver.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/RequestId"
 *     responses:
 *       200:
 *         description: Delivery request
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/DeliveryJob"
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       403:
 *         $ref: "#/components/responses/Forbidden"
 *       404:
 *         $ref: "#/components/responses/NotFound"
 */
router.get("/delivery-requests/:id", authenticate, getDeliveryJob);

/**
 * @openapi
 * /api/delivery-requests/{id}/negotiation:
 *   post:
 *     tags: [Negotiation]
 *     summary: Start negotiation for a delivery request
 *     description: Computes the server minimum fare and ranks eligible drivers. Only the request owner may start it.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/RequestId"
 *     responses:
 *       201:
 *         description: Open negotiation with the first driver offer
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/Negotiation"
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       403:
 *         $ref: "#/components/responses/Forbidden"
 *       404:
 *         $ref: "#/components/responses/NotFound"
 *       409:
 *         $ref: "#/components/responses/Conflict"
 */
router.post(
  "/delivery-requests/:id/negotiation",
  authenticate,
  requireRole("customer"),
  startNegotiation,
);

/**
 * @openapi
 * /api/delivery-requests/{id}/negotiation:
 *   get:
 *     tags: [Negotiation]
 *     summary: Get the current negotiation
 *     description: Includes offers, assignment order, message counts and the 20-second offer deadline.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/RequestId"
 *     responses:
 *       200:
 *         description: Negotiation state
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/Negotiation"
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       403:
 *         $ref: "#/components/responses/Forbidden"
 *       404:
 *         $ref: "#/components/responses/NotFound"
 */
router.get("/delivery-requests/:id/negotiation", authenticate, getNegotiation);

/**
 * @openapi
 * /api/delivery-requests/{id}/negotiation/offers:
 *   post:
 *     tags: [Negotiation]
 *     summary: Send or counter an offer by delivery request id
 *     description: Offers must alternate and each side may send at most three. The customer may only counter a driver offer.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/RequestId"
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: "#/components/schemas/OfferRequest"
 *     responses:
 *       201:
 *         description: Updated negotiation
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/Negotiation"
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       403:
 *         $ref: "#/components/responses/Forbidden"
 *       404:
 *         $ref: "#/components/responses/NotFound"
 *       409:
 *         $ref: "#/components/responses/Conflict"
 *       422:
 *         $ref: "#/components/responses/UnprocessableEntity"
 */
router.post("/delivery-requests/:id/negotiation/offers", authenticate, sendCounterOffer);

/**
 * @openapi
 * /api/negotiations/{id}/offers:
 *   post:
 *     tags: [Negotiation]
 *     summary: Send or counter an offer by negotiation id
 *     description: Alternative to the delivery-request route for clients that already hold the negotiation id.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/NegotiationId"
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: "#/components/schemas/OfferRequest"
 *     responses:
 *       201:
 *         description: Updated negotiation
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/Negotiation"
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       403:
 *         $ref: "#/components/responses/Forbidden"
 *       404:
 *         $ref: "#/components/responses/NotFound"
 *       409:
 *         $ref: "#/components/responses/Conflict"
 *       422:
 *         $ref: "#/components/responses/UnprocessableEntity"
 */
router.post("/negotiations/:id/offers", authenticate, sendCounterOffer);

/**
 * @openapi
 * /api/offers/{id}/accept:
 *   post:
 *     tags: [Negotiation]
 *     summary: Accept a counter-offer
 *     description: Locks the negotiation and the agreed fare. The receiving party, not the offer author, accepts.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/OfferId"
 *     responses:
 *       200:
 *         description: Locked negotiation
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/Negotiation"
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       403:
 *         $ref: "#/components/responses/Forbidden"
 *       404:
 *         $ref: "#/components/responses/NotFound"
 *       409:
 *         $ref: "#/components/responses/Conflict"
 */
router.post("/offers/:id/accept", authenticate, acceptCounterOffer);

/**
 * @openapi
 * /api/offers/{id}/decline:
 *   post:
 *     tags: [Negotiation]
 *     summary: Decline a counter-offer
 *     description: Declining a customer offer moves the job to the next ranked driver with the amount carried over.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/OfferId"
 *     responses:
 *       200:
 *         description: Updated negotiation
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/Negotiation"
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       403:
 *         $ref: "#/components/responses/Forbidden"
 *       404:
 *         $ref: "#/components/responses/NotFound"
 *       409:
 *         $ref: "#/components/responses/Conflict"
 */
router.post("/offers/:id/decline", authenticate, declineCounterOffer);

/**
 * @openapi
 * /api/drivers/me/jobs:
 *   get:
 *     tags: [Driver Workspace]
 *     summary: List negotiations assigned to the signed-in driver
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Driver's current negotiations
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: "#/components/schemas/Negotiation"
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       403:
 *         $ref: "#/components/responses/Forbidden"
 */
router.get("/drivers/me/jobs", authenticate, requireRole("driver"), driverJobs);

/**
 * @openapi
 * /api/drivers/me/capability:
 *   post:
 *     tags: [Driver Workspace]
 *     summary: Upsert the signed-in driver's capability
 *     description: openingAskPercent defaults to 110. Latitude and longitude must be supplied together.
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: "#/components/schemas/DriverCapabilityRequest"
 *     responses:
 *       201:
 *         description: Saved capability
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 vehicle: { type: string, example: moto }
 *                 latitude: { type: number, nullable: true }
 *                 longitude: { type: number, nullable: true }
 *                 openingAskPercent: { type: integer, example: 110 }
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       403:
 *         $ref: "#/components/responses/Forbidden"
 *       422:
 *         $ref: "#/components/responses/UnprocessableEntity"
 */
router.post("/drivers/me/capability", authenticate, requireRole("driver"), upsertCapability);

/**
 * @openapi
 * /api/drivers/me/earnings:
 *   get:
 *     tags: [Driver Workspace]
 *     summary: Earnings summary for the signed-in driver
 *     description: Day and week boundaries use Kigali time. Fares include received tips.
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Earnings summary
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/EarningsSummary"
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       403:
 *         $ref: "#/components/responses/Forbidden"
 */
router.get("/drivers/me/earnings", authenticate, requireRole("driver"), earnings);

/**
 * @openapi
 * /api/drivers/me/earnings/history:
 *   get:
 *     tags: [Driver Workspace]
 *     summary: Earnings history for the signed-in driver
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 10, maximum: 100 }
 *         description: Number of completed trips to return (defaults to 10)
 *     responses:
 *       200:
 *         description: Completed trips, newest first
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: "#/components/schemas/EarningsHistoryEntry"
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       403:
 *         $ref: "#/components/responses/Forbidden"
 */
router.get("/drivers/me/earnings/history", authenticate, requireRole("driver"), earningsHistory);

/**
 * @openapi
 * /api/delivery-requests/{id}/payments:
 *   post:
 *     tags: [Payments]
 *     summary: Start a delivery payment
 *     description: The server computes the total from the locked fare. A successful outcome creates the trip unless bookingSource is shop.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/RequestId"
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: "#/components/schemas/PaymentRequest"
 *     responses:
 *       201:
 *         description: Pending payment and attempt
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/Payment"
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       403:
 *         $ref: "#/components/responses/Forbidden"
 *       404:
 *         $ref: "#/components/responses/NotFound"
 *       409:
 *         $ref: "#/components/responses/Conflict"
 *       422:
 *         $ref: "#/components/responses/UnprocessableEntity"
 */
router.post(
  "/delivery-requests/:id/payments",
  authenticate,
  requireRole("customer"),
  startDeliveryPayment,
);

/**
 * @openapi
 * /api/delivery-requests/{id}/payment:
 *   get:
 *     tags: [Payments]
 *     summary: Get a payment and its attempts
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/RequestId"
 *       - in: query
 *         name: scope
 *         schema: { type: string, enum: [delivery, tip], default: delivery }
 *     responses:
 *       200:
 *         description: Payment state
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/Payment"
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       403:
 *         $ref: "#/components/responses/Forbidden"
 *       404:
 *         $ref: "#/components/responses/NotFound"
 */
router.get("/delivery-requests/:id/payment", authenticate, requireRole("customer"), getPayment);

/**
 * @openapi
 * /api/payment-attempts/{id}/cancel:
 *   post:
 *     tags: [Payments]
 *     summary: Cancel a payment attempt
 *     description: Only the request owner may cancel, and only while the attempt is still open (initiated or pending).
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *         description: Payment attempt id
 *     responses:
 *       200:
 *         description: Cancelled payment
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/Payment"
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       403:
 *         $ref: "#/components/responses/Forbidden"
 *       404:
 *         $ref: "#/components/responses/NotFound"
 *       409:
 *         $ref: "#/components/responses/Conflict"
 */
router.post("/payment-attempts/:id/cancel", authenticate, requireRole("customer"), cancelPaymentAttempt);

/**
 * @openapi
 * /api/delivery-requests/{id}/tip-payments:
 *   post:
 *     tags: [Payments]
 *     summary: Start a tip payment
 *     description: Only available after the trip is completed; one tip per trip.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/RequestId"
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: "#/components/schemas/TipRequest"
 *     responses:
 *       201:
 *         description: Pending tip payment and attempt
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/Payment"
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       403:
 *         $ref: "#/components/responses/Forbidden"
 *       404:
 *         $ref: "#/components/responses/NotFound"
 *       409:
 *         $ref: "#/components/responses/Conflict"
 *       422:
 *         $ref: "#/components/responses/UnprocessableEntity"
 */
router.post(
  "/delivery-requests/:id/tip-payments",
  authenticate,
  requireRole("customer"),
  startTipPayment,
);

/**
 * @openapi
 * /api/trips:
 *   get:
 *     tags: [Trips]
 *     summary: List trips for the signed-in user
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: role
 *         schema: { type: string, enum: [customer, driver] }
 *         description: Defaults to the signed-in user's role
 *     responses:
 *       200:
 *         description: Trips
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: "#/components/schemas/Trip"
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       403:
 *         $ref: "#/components/responses/Forbidden"
 *       422:
 *         $ref: "#/components/responses/UnprocessableEntity"
 */
router.get("/trips", authenticate, listTrips);

/**
 * @openapi
 * /api/trips/{requestId}/proof-photo:
 *   get:
 *     tags: [Trips]
 *     summary: Download the proof photo for a trip
 *     description: Returns the stored image bytes with the original content type.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/RequestId"
 *     responses:
 *       200:
 *         description: Proof photo image
 *         content:
 *           image/jpeg:
 *             schema: { type: string, format: binary }
 *           image/png:
 *             schema: { type: string, format: binary }
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       403:
 *         $ref: "#/components/responses/Forbidden"
 *       404:
 *         $ref: "#/components/responses/NotFound"
 */
router.get("/trips/:requestId/proof-photo", authenticate, proofPhoto);

/**
 * @openapi
 * /api/trips/{requestId}:
 *   get:
 *     tags: [Trips]
 *     summary: Get a trip
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/RequestId"
 *     responses:
 *       200:
 *         description: Trip state, including history, fare split, tip and rating
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/Trip"
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       403:
 *         $ref: "#/components/responses/Forbidden"
 *       404:
 *         $ref: "#/components/responses/NotFound"
 */
router.get("/trips/:requestId", authenticate, getTrip);

/**
 * @openapi
 * /api/trips/{requestId}/start-driving:
 *   post:
 *     tags: [Trips]
 *     summary: Driver marks the trip as on the way
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/RequestId"
 *     responses:
 *       200:
 *         description: Updated trip
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/Trip"
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       403:
 *         $ref: "#/components/responses/Forbidden"
 *       404:
 *         $ref: "#/components/responses/NotFound"
 *       409:
 *         $ref: "#/components/responses/Conflict"
 */
router.post("/trips/:requestId/start-driving", authenticate, requireRole("driver"), startDriving);

/**
 * @openapi
 * /api/trips/{requestId}/pick-up:
 *   post:
 *     tags: [Trips]
 *     summary: Driver marks the parcel as picked up (in transit)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/RequestId"
 *     responses:
 *       200:
 *         description: Updated trip
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/Trip"
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       403:
 *         $ref: "#/components/responses/Forbidden"
 *       404:
 *         $ref: "#/components/responses/NotFound"
 *       409:
 *         $ref: "#/components/responses/Conflict"
 */
router.post("/trips/:requestId/pick-up", authenticate, requireRole("driver"), pickUp);

/**
 * @openapi
 * /api/trips/{requestId}/deliver:
 *   post:
 *     tags: [Trips]
 *     summary: Driver marks the trip as delivered with a proof photo
 *     description: Multipart request with a JPEG/PNG/WebP/HEIC photo up to 5 MB by default.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/RequestId"
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [photo]
 *             properties:
 *               photo:
 *                 type: string
 *                 format: binary
 *                 description: Proof-of-delivery image
 *     responses:
 *       200:
 *         description: Updated trip
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/Trip"
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       403:
 *         $ref: "#/components/responses/Forbidden"
 *       404:
 *         $ref: "#/components/responses/NotFound"
 *       409:
 *         $ref: "#/components/responses/Conflict"
 *       422:
 *         $ref: "#/components/responses/UnprocessableEntity"
 */
router.post("/trips/:requestId/deliver", authenticate, requireRole("driver"), deliver);

/**
 * @openapi
 * /api/trips/{requestId}/confirm-pickup:
 *   post:
 *     tags: [Trips]
 *     summary: Customer confirms pickup
 *     description: Only valid while the trip is in transit and only once.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/RequestId"
 *     responses:
 *       200:
 *         description: Updated trip
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/Trip"
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       403:
 *         $ref: "#/components/responses/Forbidden"
 *       404:
 *         $ref: "#/components/responses/NotFound"
 *       409:
 *         $ref: "#/components/responses/Conflict"
 */
router.post("/trips/:requestId/confirm-pickup", authenticate, requireRole("customer"), confirmPickup);

/**
 * @openapi
 * /api/trips/{requestId}/complete:
 *   post:
 *     tags: [Trips]
 *     summary: Customer confirms completion
 *     description: Only the request owner may complete a delivered trip.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/RequestId"
 *     responses:
 *       200:
 *         description: Completed trip
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/Trip"
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       403:
 *         $ref: "#/components/responses/Forbidden"
 *       404:
 *         $ref: "#/components/responses/NotFound"
 *       409:
 *         $ref: "#/components/responses/Conflict"
 */
router.post("/trips/:requestId/complete", authenticate, requireRole("customer"), completeTrip);

/**
 * @openapi
 * /api/trips/{requestId}/rating:
 *   post:
 *     tags: [Trips]
 *     summary: Rate the driver after completion
 *     description: One rating per completed trip, 1 to 5 stars with an optional review.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/RequestId"
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: "#/components/schemas/RatingRequest"
 *     responses:
 *       200:
 *         description: Rated trip
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/Trip"
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 *       403:
 *         $ref: "#/components/responses/Forbidden"
 *       404:
 *         $ref: "#/components/responses/NotFound"
 *       409:
 *         $ref: "#/components/responses/Conflict"
 *       422:
 *         $ref: "#/components/responses/UnprocessableEntity"
 */
router.post("/trips/:requestId/rating", authenticate, requireRole("customer"), rateDriver);

/**
 * @openapi
 * /api/events:
 *   get:
 *     tags: [Realtime]
 *     summary: Subscribe to server-sent events for the signed-in user
 *     description: Long-lived text/event-stream connection carrying negotiation, payment, tip and trip updates.
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Event stream (text/event-stream)
 *         content:
 *           text/event-stream:
 *             schema: { type: string, example: "event: trip.status\ndata: {\"type\":\"trip.status\"}\n\n" }
 *       401:
 *         $ref: "#/components/responses/Unauthorized"
 */
router.get("/events", authenticate, events);

export default router;
