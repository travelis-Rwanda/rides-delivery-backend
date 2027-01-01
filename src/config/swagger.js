import swaggerJsdoc from "swagger-jsdoc";
import config from "./index.js";

const options = {
  definition: {
    openapi: "3.0.0",
    info: {
      title: "Rides Delivery Backend API",
      version: "1.0.0",
      description:
        "API documentation for Rides Delivery Backend (Rwanda market). Add/update docs with every new endpoint.",
    },
    servers: [
      {
        url: "/",
        description: "Current server",
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "JWT",
          description: "JWT token validated via Rides Platform",
        },
      },
      schemas: {
        User: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid" },
            username: { type: "string", example: "john_doe" },
            email: { type: "string", format: "email", example: "john@example.com" },
            phoneNumber: { type: "string", example: "+250788123456" },
            address: { type: "string", nullable: true, example: "KN 5 Ave, Kigali" },
            role: { 
              type: "string", 
              enum: ["customer", "driver", "seller", "admin"],
              example: "customer"
            },
            sellerType: {
              type: "string",
              enum: ["restaurant", "shop", "individual", "other"],
              nullable: true,
              description: "Only for seller accounts"
            },
            businessName: { type: "string", nullable: true, example: "Kigali Fresh Foods" },
            businessDescription: { type: "string", nullable: true, example: "Groceries and fresh produce" },
            gender: {
              type: "string",
              enum: ["male", "female", "other", "prefer_not_to_say"],
              nullable: true
            },
            categoryPreferences: {
              type: "array",
              items: {
                type: "string",
                enum: ["Parcel", "Restaurant", "Shop", "Cargo"]
              }
            },
            isAvailable: { type: "boolean", example: false },
            isActive: { type: "boolean", example: true },
            createdAt: { type: "string", format: "date-time" },
            updatedAt: { type: "string", format: "date-time" },
          },
        },
        ErrorResponse: {
          type: "object",
          description: "Standard error envelope returned by every API error",
          properties: {
            error: {
              type: "object",
              properties: {
                code: { type: "string", example: "VALIDATION_ERROR" },
                message: { type: "string", example: "Validation failed" },
                timestamp: { type: "string", format: "date-time" },
                details: { type: "object", nullable: true },
              },
            },
          },
        },
        Pagination: {
          type: "object",
          properties: {
            total: { type: "integer", example: 12 },
            limit: { type: "integer", example: 50 },
            offset: { type: "integer", example: 0 },
            hasMore: { type: "boolean", example: false },
          },
        },
        Seller: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid" },
            username: { type: "string", example: "kigali_fresh" },
            phoneNumber: { type: "string", example: "+250788123456" },
            address: { type: "string", nullable: true, example: "Kimironko, Kigali" },
            sellerType: { type: "string", enum: ["restaurant", "shop", "individual", "other"] },
            businessName: { type: "string", example: "Kigali Fresh Foods" },
            businessDescription: { type: "string", nullable: true },
            createdAt: { type: "string", format: "date-time" },
          },
        },
        Product: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid" },
            sellerId: { type: "string", format: "uuid" },
            name: { type: "string", example: "Chicken brochette" },
            description: { type: "string", nullable: true },
            category: { type: "string", enum: ["Parcel", "Restaurant", "Shop", "Cargo"] },
            priceRWF: { type: "integer", example: 3500, description: "Whole Rwandan Francs" },
            imageUrl: { type: "string", nullable: true },
            stock: { type: "integer", example: 20 },
            isAvailable: { type: "boolean", example: true },
            seller: { $ref: "#/components/schemas/Seller" },
            createdAt: { type: "string", format: "date-time" },
            updatedAt: { type: "string", format: "date-time" },
          },
        },
        ProductRequest: {
          type: "object",
          required: ["name", "category", "priceRWF"],
          properties: {
            name: { type: "string", minLength: 2, maxLength: 150, example: "Chicken brochette" },
            description: { type: "string", maxLength: 2000, nullable: true },
            category: { type: "string", enum: ["Parcel", "Restaurant", "Shop", "Cargo"], example: "Restaurant" },
            priceRWF: { type: "integer", minimum: 1, example: 3500 },
            imageUrl: { type: "string", maxLength: 500, nullable: true },
            stock: { type: "integer", minimum: 0, default: 0, example: 20 },
            isAvailable: { type: "boolean", default: true },
          },
        },
        ProductUpdateRequest: {
          type: "object",
          properties: {
            name: { type: "string", minLength: 2, maxLength: 150 },
            description: { type: "string", maxLength: 2000, nullable: true },
            category: { type: "string", enum: ["Parcel", "Restaurant", "Shop", "Cargo"] },
            priceRWF: { type: "integer", minimum: 1 },
            imageUrl: { type: "string", maxLength: 500, nullable: true },
            stock: { type: "integer", minimum: 0 },
            isAvailable: { type: "boolean" },
          },
        },
        Contact: {
          type: "object",
          required: ["name", "phone"],
          properties: {
            name: { type: "string", example: "Alice Uwimana" },
            phone: { type: "string", example: "+250788000111", description: "Rwanda phone number; accepts local 07xxxxxxxx format" },
          },
        },
        GeoPoint: {
          type: "object",
          properties: {
            latitude: { type: "number", example: -1.9441 },
            longitude: { type: "number", example: 30.0619 },
          },
        },
        DeliveryJobRequest: {
          type: "object",
          required: ["service", "size", "pickupContact", "receiverContact", "pickup", "destination", "previewConfirmed"],
          properties: {
            service: { type: "string", enum: ["parcel", "cargo"], example: "parcel" },
            parcelDirection: { type: "string", enum: ["send", "receive"], nullable: true, description: "Required for parcel jobs" },
            size: { type: "string", enum: ["Small", "Medium", "Large"], example: "Small" },
            vehicle: { type: "string", enum: ["moto", "cab", "hilux"], nullable: true, description: "Cargo jobs always use hilux" },
            pickup: { type: "string", example: "Kigali City" },
            destination: { type: "string", example: "Gasabo" },
            pickupPoint: { $ref: "#/components/schemas/GeoPoint" },
            destinationPoint: { $ref: "#/components/schemas/GeoPoint" },
            pickupContact: { $ref: "#/components/schemas/Contact" },
            receiverContact: { $ref: "#/components/schemas/Contact" },
            roadRoute: {
              type: "object",
              description: "Optional server-supplied route; client values are used for pricing only as a hint",
              properties: {
                distanceMeters: { type: "integer", example: 8500 },
                durationSeconds: { type: "integer", example: 1800 },
              },
            },
            urgent: { type: "boolean", default: false },
            packaging: { type: "boolean", default: false },
            method: { type: "string", enum: ["pickup", "collection"], nullable: true },
            description: { type: "string", example: "Documents" },
            notes: { type: "string", example: "Call on arrival" },
            bookingSource: { type: "string", enum: ["shop"], nullable: true, description: "Shop bookings do not create a delivery trip" },
            previewConfirmed: { type: "boolean", description: "Must be true before negotiation can start", example: true },
          },
        },
        DeliveryJob: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid" },
            customerId: { type: "string", format: "uuid" },
            service: { type: "string", example: "parcel" },
            size: { type: "string", example: "Small" },
            pickup: { type: "string" },
            destination: { type: "string" },
            previewConfirmed: { type: "boolean" },
            createdAt: { type: "string", format: "date-time" },
          },
        },
        OfferRequest: {
          type: "object",
          required: ["amount"],
          properties: {
            amount: {
              type: "integer",
              minimum: 1,
              maximum: 2147483647,
              example: 3000,
              description: "Whole RWF; must be at least the negotiation minimum fare and within the database integer range",
            },
            expectedOfferId: {
              type: "string",
              format: "uuid",
              nullable: true,
              description: "Optional. When provided, the counteroffer is accepted only if this is still the latest offer; otherwise the server returns 409 Conflict.",
            },
          },
        },
        Offer: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid" },
            driverId: { type: "string", format: "uuid" },
            by: { type: "string", enum: ["customer", "driver"] },
            amount: { type: "integer", example: 3000 },
            status: { type: "string", enum: ["pending", "accepted", "countered", "declined", "expired"] },
            carriedFrom: { type: "string", format: "uuid", nullable: true },
            expiresAt: { type: "string", format: "date-time", nullable: true },
            createdAt: { type: "string", format: "date-time" },
          },
        },
        Negotiation: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid" },
            requestId: { type: "string", format: "uuid" },
            minimumFare: { type: "integer", example: 2500 },
            status: { type: "string", enum: ["open", "locked"] },
            assignment: {
              type: "object",
              properties: {
                order: { type: "array", items: { type: "string", format: "uuid" } },
                basis: { type: "string", enum: ["cheapest", "nearest"] },
                currentDriverId: { type: "string", format: "uuid", nullable: true },
                triedDriverIds: { type: "array", items: { type: "string" } },
              },
            },
            messageCounts: {
              type: "object",
              properties: {
                customer: { type: "integer", maximum: 3 },
                driver: { type: "integer", maximum: 3 },
              },
            },
            lockedFare: { type: "integer", nullable: true },
            lockedOfferId: { type: "string", format: "uuid", nullable: true },
            offers: { type: "array", items: { $ref: "#/components/schemas/Offer" } },
          },
        },
        DriverCapabilityRequest: {
          type: "object",
          required: ["vehicle"],
          properties: {
            vehicle: { type: "string", enum: ["moto", "cab", "hilux"], example: "moto" },
            latitude: { type: "number", nullable: true, example: -1.9441 },
            longitude: { type: "number", nullable: true, example: 30.0619 },
            openingAskPercent: { type: "integer", minimum: 100, maximum: 500, default: 110 },
          },
        },
        PaymentRequest: {
          type: "object",
          required: ["method", "phone"],
          properties: {
            method: { type: "string", enum: ["mtn_momo", "airtel_money"], example: "mtn_momo" },
            phone: { type: "string", example: "0788000111" },
          },
        },
        TipRequest: {
          allOf: [
            { $ref: "#/components/schemas/PaymentRequest" },
            {
              type: "object",
              required: ["amount"],
              properties: { amount: { type: "integer", minimum: 1, maximum: 100000, example: 500 } },
            },
          ],
        },
        PaymentAttempt: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid" },
            method: { type: "string", example: "mtn_momo" },
            phone: { type: "string" },
            amount: { type: "integer" },
            status: { type: "string", enum: ["initiated", "pending", "succeeded", "failed", "cancelled"] },
            providerRef: { type: "string", nullable: true },
            failureReason: { type: "string", nullable: true },
            expiresAt: { type: "string", format: "date-time", nullable: true },
            createdAt: { type: "string", format: "date-time" },
          },
        },
        Payment: {
          type: "object",
          properties: {
            id: { type: "string" },
            requestId: { type: "string", format: "uuid" },
            scope: { type: "string", enum: ["delivery", "tip"] },
            amount: { type: "integer" },
            status: { type: "string", enum: ["none", "initiated", "pending", "succeeded", "failed", "cancelled"] },
            attempts: { type: "array", items: { $ref: "#/components/schemas/PaymentAttempt" } },
          },
        },
        MobileMoneyWebhook: {
          type: "object",
          required: ["eventId", "attemptId", "status"],
          properties: {
            eventId: { type: "string", example: "provider-event-123" },
            provider: { type: "string", enum: ["mtn_momo", "airtel_money"], example: "mtn_momo" },
            attemptId: { type: "string", format: "uuid" },
            status: { type: "string", enum: ["succeeded", "failed"] },
            providerRef: { type: "string", example: "MTN-REF-123" },
            failureReason: { type: "string", nullable: true },
          },
        },
        Trip: {
          type: "object",
          properties: {
            requestId: { type: "string", format: "uuid" },
            driverId: { type: "string", format: "uuid" },
            total: { type: "integer" },
            negotiated: { type: "integer" },
            driverFare: { type: "integer" },
            status: { type: "string", enum: ["booked", "on-the-way", "in-transit", "delivered", "completed"] },
            history: { type: "array", items: { type: "object" } },
            pickupConfirmedAt: { type: "string", format: "date-time", nullable: true },
            proofPhoto: { type: "string", nullable: true },
            tip: { type: "integer" },
            rating: { type: "object", nullable: true, properties: { stars: { type: "integer" }, review: { type: "string", nullable: true }, at: { type: "string", format: "date-time" } } },
            completedAt: { type: "string", format: "date-time", nullable: true },
          },
        },
        RatingRequest: {
          type: "object",
          required: ["stars"],
          properties: {
            stars: { type: "integer", minimum: 1, maximum: 5, example: 5 },
            review: { type: "string", maxLength: 500, example: "Great service" },
          },
        },
        EarningsSummary: {
          type: "object",
          properties: {
            today: { type: "integer", example: 3000 },
            thisWeek: { type: "integer", example: 3000 },
            allTime: { type: "integer", example: 3000 },
            deliveries: { type: "integer", example: 1 },
            averageRating: { type: "number", example: 5 },
            ratingCount: { type: "integer", example: 1 },
          },
        },
        EarningsHistoryEntry: {
          type: "object",
          properties: {
            requestId: { type: "string", format: "uuid" },
            date: { type: "string", format: "date-time" },
            destination: { type: "string" },
            fare: { type: "integer" },
            tip: { type: "integer" },
            total: { type: "integer" },
          },
        },
        PriceOffer: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid" },
            deliveryRequestId: { type: "string", format: "uuid" },
            driverId: { type: "string", format: "uuid" },
            offeredPriceRWF: { type: "number", example: 2500 },
            isAccepted: { type: "boolean" },
            isRejected: { type: "boolean" },
            createdAt: { type: "string", format: "date-time" },
            updatedAt: { type: "string", format: "date-time" },
            driver: {
              type: "object",
              nullable: true,
              properties: {
                id: { type: "string", format: "uuid" },
                ridesUserId: { type: "string" },
                phoneNumber: { type: "string", example: "+2507XXXXXXXX" },
              },
            },
          },
        },
        SubmitOfferRequest: {
          type: "object",
          required: ["offeredPriceRWF"],
          properties: {
            offeredPriceRWF: {
              type: "integer",
              minimum: 1,
              maximum: 2147483647,
              example: 2500,
              description: "Positive whole RWF amount within the supported database integer range",
            },
          },
        },
        SubmitOfferResponse: {
          type: "object",
          properties: {
            success: { type: "boolean", example: true },
            data: {
              type: "object",
              properties: {
                id: { type: "string", format: "uuid" },
                deliveryRequestId: { type: "string", format: "uuid" },
                driverId: { type: "string", format: "uuid" },
                offeredPriceRWF: { type: "number" },
                isAccepted: { type: "boolean" },
                isRejected: { type: "boolean" },
                createdAt: { type: "string", format: "date-time" },
              },
            },
          },
        },
        GetOffersResponse: {
          type: "object",
          properties: {
            success: { type: "boolean", example: true },
            data: {
              type: "array",
              items: { $ref: "#/components/schemas/PriceOffer" },
            },
          },
        },
        AcceptOfferResponse: {
          type: "object",
          properties: {
            success: { type: "boolean", example: true },
            data: {
              type: "object",
              properties: {
                bookingId: { type: "string", format: "uuid" },
                deliveryRequestId: { type: "string", format: "uuid" },
                offerId: { type: "string", format: "uuid" },
                driverId: { type: "string", format: "uuid" },
                agreedPriceRWF: { type: "number" },
                status: { type: "string", example: "confirmed" },
              },
            },
          },
        },
      },
      parameters: {
        RequestId: {
          in: "path",
          name: "id",
          required: true,
          schema: { type: "string", format: "uuid" },
          description: "Delivery request id",
        },
        NegotiationId: {
          in: "path",
          name: "id",
          required: true,
          schema: { type: "string", format: "uuid" },
          description: "Negotiation id",
        },
        OfferId: {
          in: "path",
          name: "id",
          required: true,
          schema: { type: "string", format: "uuid" },
          description: "Offer id",
        },
      },
      responses: {
        ApiError: {
          description: "Error response",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ErrorResponse" },
            },
          },
        },
        BadRequest: {
          description: "Invalid request",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ErrorResponse" },
            },
          },
        },
        Unauthorized: {
          description: "Missing or invalid bearer token / signature",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ErrorResponse" },
            },
          },
        },
        Forbidden: {
          description: "The signed-in user cannot perform this action",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ErrorResponse" },
            },
          },
        },
        NotFound: {
          description: "Resource not found",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ErrorResponse" },
            },
          },
        },
        Conflict: {
          description: "The resource is in a conflicting state",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ErrorResponse" },
            },
          },
        },
        UnprocessableEntity: {
          description: "Validation failed",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ErrorResponse" },
            },
          },
        },
      },
    },
    tags: [
      { 
        name: "Authentication", 
        description: "User registration, login, and profile management"
      },
      { name: "Health", description: "Service health" },
      { 
        name: "Orders", 
        description: "Create and manage delivery orders (CRUD operations)"
      },
      { 
        name: "Order Tracking", 
        description: "Real-time order status tracking and updates"
      },
      { name: "Products", description: "Seller product catalogue management and browsing" },
      { name: "Sellers", description: "Seller storefronts, directory and incoming orders" },
      { name: "Offers", description: "Driver price offers and negotiations" },
      { name: "Negotiation", description: "Price negotiation between customers and drivers" },
      { name: "Payments", description: "Payment methods and transactions" },
      { name: "Delivery Requests", description: "Create and retrieve preview delivery requests" },
      { name: "Driver Workspace", description: "Driver jobs, capability and earnings" },
      { name: "Trips", description: "Trip lifecycle, proof photos, ratings and tips" },
      { name: "Realtime", description: "Server-sent event subscriptions" },
      { name: "Webhooks", description: "Signed provider callbacks" },
    ],
  },
  apis: ["./src/app.js", "./src/routes/**/*.js", "./src/controllers/**/*.js"],
};

const swaggerSpec = swaggerJsdoc(options);

export default swaggerSpec;
