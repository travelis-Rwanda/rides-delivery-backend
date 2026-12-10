import http from "node:http";

import config from "./config/index.js";
import swaggerSpec from "./config/swagger.js";
import { errorHandler, notFoundHandler } from "./errors.js";
import { optionalAuth } from "./middleware/auth.js";
import { rateLimiter } from "./middleware/rateLimiter.js";
import routes from "./routes/index.js";
import { bodyParser } from "./http/bodyParser.js";
import { decorateRequest, decorateResponse } from "./http/context.js";
import {
  cors,
  requestLogger,
  securityHeaders,
} from "./http/middleware.js";
import { createRouter } from "./http/router.js";
import { swaggerUiHandler } from "./http/swaggerUi.js";

const router = createRouter();

// Security and logging
router.use(securityHeaders);
router.use(cors);
router.use(requestLogger);

// Body parsing. Keep the raw bytes so signed Mobile Money webhooks can be
// verified against exactly what the provider sent. Multipart uploads are
// streamed straight to formidable by the proof-photo controller.
router.use(bodyParser);

// Optional authentication (adds user context if a token is present)
router.use(optionalAuth);

// Rate limiting (applies different limits based on authentication status)
router.use(rateLimiter);

// Swagger API docs (keep updated with every new endpoint)
router.get("/api-docs.json", (req, res) => res.json(swaggerSpec));
router.use("/api-docs", swaggerUiHandler);

/**
 * @openapi
 * /health:
 *   get:
 *     tags: [Health]
 *     summary: Health check
 *     responses:
 *       200:
 *         description: Service is healthy
 */
router.get("/health", (req, res) => {
  res.status(200).json({
    status: "ok",
    service: "rides-delivery-backend",
    timestamp: new Date().toISOString(),
    environment: config.nodeEnv,
  });
});

// API routes
router.use("/api", routes);

// 404 and global error handlers
router.use(notFoundHandler);
router.use(errorHandler);

/** Native node:http request listener with a `.listen()` helper. */
const app = (req, res) => {
  decorateRequest(req);
  decorateResponse(res);

  router(req, res, (error) => {
    if (res.writableEnded) return;
    if (error !== undefined) {
      errorHandler(error, req, res, () => {});
      return;
    }
    if (!res.headersSent) notFoundHandler(req, res, () => {});
  });
};

app.listen = (...args) => http.createServer(app).listen(...args);

export default app;
