import prisma from "../db/prisma.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../utils/errors.js";
import { requireObject } from "../utils/validation.js";
import negotiationService from "../services/negotiationService.js";

async function notifyUser(userId, event, payload) {
  try {
    console.log("[notify]", { userId, event, payload });
  } catch (_e) {
    // ignore
  }
}

/**
 * POST /api/delivery-requests/:requestId/price-requests
 * Customer requests a lower price (negotiation). Drivers type/submit actual offers.
 */
export async function requestLowerPrice(req, res, next) {
  try {
    const { requestId } = req.params;
    const { targetPriceRWF, message } = req.body || {};

    // req.user.id is the local database user id set by the auth middleware.
    const customer = await prisma.user.findUnique({
      where: { id: req.user?.id },
      select: { id: true, role: true },
    });
    if (!customer) {
      throw new ForbiddenError("Customer profile not found");
    }
    if (customer.role !== "customer") {
      throw new ForbiddenError("Only customers can request a lower price");
    }

    let target = null;
    if (targetPriceRWF !== undefined && targetPriceRWF !== null && targetPriceRWF !== "") {
      target = Number(targetPriceRWF);
      if (!Number.isFinite(target) || target <= 0) {
        throw new BadRequestError("targetPriceRWF must be a positive number when provided");
      }
    }

    const note = typeof message === "string" ? message.trim() : "";
    if (target == null && !note) {
      throw new BadRequestError("Provide targetPriceRWF and/or message");
    }

    const deliveryRequest = await prisma.deliveryRequest.findUnique({
      where: { id: requestId },
      select: { id: true, customerId: true, status: true },
    });
    if (!deliveryRequest) {
      throw new NotFoundError("Delivery request not found");
    }
    if (deliveryRequest.customerId !== customer.id) {
      throw new ForbiddenError("Not authorized to negotiate on this request");
    }
    if (!["open", "negotiating"].includes(deliveryRequest.status)) {
      throw new ConflictError(
        "Price requests are only allowed while request is open or negotiating"
      );
    }

    const history = await prisma.statusHistory.create({
      data: {
        deliveryRequestId: requestId,
        previousStatus: deliveryRequest.status,
        newStatus: deliveryRequest.status,
        changedBy: customer.id,
        changeReason: "Customer requested lower price",
        metadata: JSON.stringify({
          type: "price_request",
          targetPriceRWF: target,
          message: note || null,
        }),
      },
    });

    const offers = await prisma.priceOffer.findMany({
      where: { deliveryRequestId: requestId },
      select: { driverId: true },
      distinct: ["driverId"],
    });

    setImmediate(() => {
      for (const o of offers) {
        notifyUser(o.driverId, "price_request", {
          deliveryRequestId: requestId,
          targetPriceRWF: target,
          message: note || null,
          statusHistoryId: history.id,
        });
      }
    });

    return res.status(201).json({
      success: true,
      data: {
        id: history.id,
        deliveryRequestId: requestId,
        status: deliveryRequest.status,
        targetPriceRWF: target,
        message: note || null,
        createdAt: history.createdAt,
      },
    });
  } catch (err) {
    return next(err);
  }
}

/* ------------------------------------------------------------------------- *
 * Server-owned negotiation (matched offers, 60s clock, three messages each)
 * ------------------------------------------------------------------------- */

/** POST /api/delivery-requests/:requestId/negotiation */
export async function startNegotiation(req, res, next) {
  try {
    res.status(201).json(await negotiationService.start(
      req.params.requestId || req.params.id, req.user.id,
    ));
  } catch (error) {
    next(error);
  }
}

/** GET /api/delivery-requests/:requestId/negotiation */
export async function getNegotiation(req, res, next) {
  try {
    res.json(await negotiationService.get(
      req.params.requestId || req.params.id, req.user,
    ));
  } catch (error) {
    next(error);
  }
}

/** POST /api/delivery-requests/:requestId/negotiation/offers */
export async function sendCounterOffer(req, res, next) {
  try {
    const body = requireObject(req.body);
    let negotiationId = body.negotiationId || req.params.id || req.params.requestId;
    // Both /delivery-requests/:id/negotiation/offers and
    // /negotiations/:id/offers use :id, but only the latter carries a
    // negotiation id. Resolve the request-id form before calling the service.
    if (!body.negotiationId && negotiationId) {
      const byId = await prisma.negotiation.findUnique({
        where: { id: negotiationId },
        select: { id: true },
      });
      if (!byId) {
        const requestId = req.params.requestId || req.params.id;
        const byRequest = await prisma.negotiation.findUnique({
          where: { requestId },
          select: { id: true },
        });
        negotiationId = byRequest?.id || negotiationId;
      }
    }
    const offer = await negotiationService.send({
      negotiationId,
      caller: req.user.id,
      role: req.user.role,
      amount: body.amount,
      expectedOfferId: body.expectedOfferId,
    });
    res.status(201).json(offer);
  } catch (error) {
    next(error);
  }
}
