import { createRouter } from "../http/router.js";
import authRoutes from "./authRoutes.js";
import deliveryRoutes from "./deliveryRoutes.js";
import deliveryRequestRoutes from "./deliveryRequestRoutes.js";
import bookingRoutes from "./bookingRoutes.js";
import statusRoutes from "./statusRoutes.js";
import previewRoutes from "./previewRoutes.js";
import productRoutes from "./productRoutes.js";
import sellerRoutes from "./sellerRoutes.js";

const router = createRouter();

// Authentication routes
router.use("/auth", authRoutes);

// Seller marketplace routes
router.use("/products", productRoutes);
router.use("/sellers", sellerRoutes);

// Status tracking routes (merged into deliveries)
// Mount before deliveryRoutes so /my-orders and /statistics are not captured by /:id
router.use("/deliveries", statusRoutes);

// Delivery order routes (CRUD operations)
router.use("/deliveries", deliveryRoutes);

// Delivery request routes (offers and negotiations)
router.use("/delivery-requests", deliveryRequestRoutes);

// Booking routes (payments)
router.use("/bookings", bookingRoutes);

// Mobile-preview delivery rules live on the same /api surface as everything
// else. Mounted last so the existing delivery/booking routes win first.
router.use("/", previewRoutes);

export default router;
