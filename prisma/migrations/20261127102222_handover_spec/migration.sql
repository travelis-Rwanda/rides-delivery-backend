-- CreateTable
CREATE TABLE "handover_delivery_jobs" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "service" TEXT NOT NULL,
    "parcelDirection" TEXT,
    "pickup" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "pickupLatitude" DOUBLE PRECISION,
    "pickupLongitude" DOUBLE PRECISION,
    "destinationLatitude" DOUBLE PRECISION,
    "destinationLongitude" DOUBLE PRECISION,
    "roadDistanceMeters" INTEGER,
    "roadDurationSeconds" INTEGER,
    "size" TEXT NOT NULL,
    "vehicle" TEXT,
    "urgent" BOOLEAN NOT NULL DEFAULT false,
    "packaging" BOOLEAN NOT NULL DEFAULT false,
    "pickupContactName" TEXT NOT NULL,
    "pickupContactPhone" TEXT NOT NULL,
    "receiverContactName" TEXT NOT NULL,
    "receiverContactPhone" TEXT NOT NULL,
    "method" TEXT,
    "description" TEXT,
    "notes" TEXT,
    "bookingSource" TEXT,
    "previewConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "handover_delivery_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "handover_negotiations" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "minimumFare" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "assignmentOrder" JSONB NOT NULL,
    "basis" TEXT NOT NULL,
    "currentDriverId" TEXT,
    "triedDriverIds" JSONB NOT NULL,
    "lockedFare" INTEGER,
    "lockedOfferId" TEXT,
    "customerMessages" INTEGER NOT NULL DEFAULT 0,
    "driverMessages" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "handover_negotiations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "handover_offers" (
    "id" TEXT NOT NULL,
    "negotiationId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "carriedFrom" TEXT,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "handover_offers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "handover_payments" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'none',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "handover_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "handover_payment_attempts" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'initiated',
    "providerRef" TEXT,
    "failureReason" TEXT,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "handover_payment_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "handover_webhook_events" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "handover_webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "handover_trips" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "total" INTEGER NOT NULL,
    "negotiated" INTEGER NOT NULL,
    "driverFare" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'booked',
    "history" JSONB NOT NULL,
    "pickupConfirmedAt" TIMESTAMP(3),
    "proofPhotoRef" TEXT,
    "tip" INTEGER NOT NULL DEFAULT 0,
    "ratingStars" INTEGER,
    "ratingReview" TEXT,
    "ratingAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "handover_trips_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "handover_driver_capabilities" (
    "userId" TEXT NOT NULL,
    "vehicle" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "openingAskPercent" INTEGER NOT NULL DEFAULT 110,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "handover_driver_capabilities_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "handover_delivery_jobs_customerId_idx" ON "handover_delivery_jobs"("customerId");

-- CreateIndex
CREATE INDEX "handover_delivery_jobs_bookingSource_idx" ON "handover_delivery_jobs"("bookingSource");

-- CreateIndex
CREATE INDEX "handover_delivery_jobs_createdAt_idx" ON "handover_delivery_jobs"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "handover_negotiations_requestId_key" ON "handover_negotiations"("requestId");

-- CreateIndex
CREATE INDEX "handover_negotiations_currentDriverId_idx" ON "handover_negotiations"("currentDriverId");

-- CreateIndex
CREATE INDEX "handover_negotiations_status_idx" ON "handover_negotiations"("status");

-- CreateIndex
CREATE INDEX "handover_offers_negotiationId_status_idx" ON "handover_offers"("negotiationId", "status");

-- CreateIndex
CREATE INDEX "handover_offers_driverId_idx" ON "handover_offers"("driverId");

-- CreateIndex
CREATE INDEX "handover_offers_expiresAt_idx" ON "handover_offers"("expiresAt");

-- CreateIndex
CREATE INDEX "handover_payments_status_idx" ON "handover_payments"("status");

-- CreateIndex
CREATE UNIQUE INDEX "handover_payments_requestId_scope_key" ON "handover_payments"("requestId", "scope");

-- CreateIndex
CREATE INDEX "handover_payment_attempts_paymentId_status_idx" ON "handover_payment_attempts"("paymentId", "status");

-- CreateIndex
CREATE INDEX "handover_payment_attempts_expiresAt_idx" ON "handover_payment_attempts"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "handover_webhook_events_eventId_key" ON "handover_webhook_events"("eventId");

-- CreateIndex
CREATE UNIQUE INDEX "handover_trips_requestId_key" ON "handover_trips"("requestId");

-- CreateIndex
CREATE INDEX "handover_trips_driverId_status_idx" ON "handover_trips"("driverId", "status");

-- CreateIndex
CREATE INDEX "handover_trips_completedAt_idx" ON "handover_trips"("completedAt");

-- CreateIndex
CREATE INDEX "handover_driver_capabilities_vehicle_idx" ON "handover_driver_capabilities"("vehicle");

-- AddForeignKey
ALTER TABLE "handover_negotiations" ADD CONSTRAINT "handover_negotiations_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "handover_delivery_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "handover_offers" ADD CONSTRAINT "handover_offers_negotiationId_fkey" FOREIGN KEY ("negotiationId") REFERENCES "handover_negotiations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "handover_payments" ADD CONSTRAINT "handover_payments_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "handover_delivery_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "handover_payment_attempts" ADD CONSTRAINT "handover_payment_attempts_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "handover_payments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "handover_trips" ADD CONSTRAINT "handover_trips_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "handover_delivery_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
