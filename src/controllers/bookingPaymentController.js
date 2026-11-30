import prisma from "../db/prisma.js";
import { asyncHandler, problem } from "../errors.js";
import { requireObject } from "../utils/validation.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../utils/errors.js";
import paymentService from "../services/paymentService.js";
import { verifySignature } from "../services/mobileMoneyService.js";

// req.user.id is the local database id supplied by the auth middleware.
async function getDbUser(userId) {
  if (userId == null) return null;
  return prisma.user.findUnique({ where: { id: String(userId) } });
}

const ALLOWED_PAYMENT_METHODS = new Set(["MTN_Mobile_Money", "Airtel_Money"]);

/**
 * POST /api/bookings/:bookingId/payment-method
 * Customer selects payment method (MTN/Airtel) and records PaymentTransaction (no live provider call).
 */
export async function setBookingPaymentMethod(req, res, next) {
  try {
    const { bookingId } = req.params;
    const { paymentMethod } = req.body || {};

    if (!ALLOWED_PAYMENT_METHODS.has(paymentMethod)) {
      throw new BadRequestError(
        "paymentMethod must be one of: MTN_Mobile_Money, Airtel_Money"
      );
    }

    const customer = await getDbUser(req.user?.id);
    if (!customer) {
      throw new ForbiddenError("Customer profile not found");
    }
    if (customer.role !== "customer") {
      throw new ForbiddenError("Only customers can set booking payment method");
    }

    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        deliveryRequest: { select: { id: true, customerId: true } },
        paymentTransaction: true,
      },
    });
    if (!booking) {
      throw new NotFoundError("Booking not found");
    }
    if (booking.deliveryRequest.customerId !== customer.id) {
      throw new ForbiddenError("Not authorized to manage payment for this booking");
    }

    // Record transaction (pending). If one exists and still pending, allow updating method.
    let txRecord;
    if (booking.paymentTransaction) {
      if (booking.paymentTransaction.status !== "pending") {
        throw new ConflictError(
          "Payment transaction already processed; method cannot be changed"
        );
      }
      txRecord = await prisma.paymentTransaction.update({
        where: { id: booking.paymentTransaction.id },
        data: {
          paymentMethod,
          amountRWF: booking.agreedPriceRWF,
        },
      });
    } else {
      txRecord = await prisma.paymentTransaction.create({
        data: {
          bookingId: booking.id,
          amountRWF: booking.agreedPriceRWF,
          paymentMethod,
          status: "pending",
          initiatedAt: new Date(),
        },
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        id: txRecord.id,
        bookingId: txRecord.bookingId,
        amountRWF: txRecord.amountRWF,
        paymentMethod: txRecord.paymentMethod,
        status: txRecord.status,
        initiatedAt: txRecord.initiatedAt,
        transactionReference: txRecord.transactionReference,
      },
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/bookings/:bookingId/payment
 * Get payment transaction for a booking (customer owner or admin).
 */
export async function getBookingPayment(req, res, next) {
  try {
    const { bookingId } = req.params;
    const user = await getDbUser(req.user?.id);
    if (!user) {
      throw new ForbiddenError("User profile not found");
    }

    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        deliveryRequest: { select: { customerId: true } },
        paymentTransaction: true,
      },
    });
    if (!booking) {
      throw new NotFoundError("Booking not found");
    }
    if (user.role !== "admin" && booking.deliveryRequest.customerId !== user.id) {
      throw new ForbiddenError("Not authorized to view payment for this booking");
    }

    return res.status(200).json({
      success: true,
      data: booking.paymentTransaction,
    });
  } catch (err) {
    return next(err);
  }
}

/* ------------------------------------------------------------------------- *
 * Mobile-preview Mobile Money payments (integrated into /api)
 * ------------------------------------------------------------------------- */

/** POST /api/delivery-requests/:id/payments */
export const startDeliveryPayment = asyncHandler(async (req, res) => {
  res.status(201).json(await paymentService.startDeliveryPayment(
    req.params.id, req.user.id, req.body,
  ));
});

/** POST /api/delivery-requests/:id/tip-payments */
export const startTipPayment = asyncHandler(async (req, res) => {
  res.status(201).json(await paymentService.startTipPayment(
    req.params.id, req.user.id, req.body,
  ));
});

/** GET /api/delivery-requests/:id/payment?scope=delivery|tip */
export const getPayment = asyncHandler(async (req, res) => {
  res.json(await paymentService.getPayment(
    req.params.id, req.query.scope || 'delivery',
  ));
});

/** POST /api/payment-attempts/:id/cancel */
export const cancelPaymentAttempt = asyncHandler(async (req, res) => {
  res.json(await paymentService.cancelAttempt(req.params.id, req.user.id));
});

/**
 * POST /api/webhooks/mobile-money
 * Provider callbacks: signed against the raw body and idempotent by eventId.
 * No JWT is required, and the client never submits its own outcome.
 */
export const mobileMoneyWebhook = asyncHandler(async (req, res) => {
  const raw = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
  if (!verifySignature(raw, req.header('x-webhook-signature'))) {
    throw problem('INVALID_SIGNATURE', 'Invalid webhook signature', 401);
  }
  const body = requireObject(req.body);
  res.json(await paymentService.applyOutcome({
    eventId: body.eventId,
    provider: body.provider,
    attemptId: body.attemptId,
    status: body.status,
    providerRef: body.providerRef,
    failureReason: body.failureReason,
  }));
});
