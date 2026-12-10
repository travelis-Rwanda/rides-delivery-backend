import "dotenv/config";

import app from "./app.js";
import config from "./config/index.js";
import testDatabaseConnection from "./db/testConnection.js  ";
import { startSweeper } from "./services/timerService.js";
import negotiationService from "./services/negotiationService.js";
import paymentService from "./services/paymentService.js";
import { setOutcomeHandler } from "./services/mobileMoneyService.js";
import { cleanupExpiredProofPhotos } from "./services/proofPhotoService.js";

const PORT = config.port;

async function startServer() {
  try {
    // Test database connection
    const isDatabaseConnected = await testDatabaseConnection();

    if (!isDatabaseConnected) {
      console.error(
        "Server startup aborted because the database is unavailable.",
      );
      process.exit(1);
    }

    // Server-owned clocks: simulated provider outcomes, offer expiry and
    // payment expiry are all resolved here rather than on the phone.
    setOutcomeHandler((payload) => paymentService.applyOutcome(payload));
    startSweeper(async () => {
      await negotiationService.expireDueOffers();
      await paymentService.expireDueAttempts();
      await cleanupExpiredProofPhotos();
    });

    // Start the native node:http server
    app.listen(PORT, () => {
      console.log(`Rides Delivery Backend running on port ${PORT}`);
      console.log(`Environment: ${config.nodeEnv}`);
    });
  } catch (error) {
    console.error("Server startup failed:", error);
    process.exit(1);
  }
}

startServer();
