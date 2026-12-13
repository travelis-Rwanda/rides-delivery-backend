/**
 * Seller Routes
 * Public seller directory plus the seller's incoming orders.
 */

import { createRouter } from "../http/router.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import { listSellers, getSeller } from "../controllers/sellerController.js";
import { getMyOrders } from "../controllers/statusController.js";

const router = createRouter();

/**
 * @openapi
 * /api/sellers:
 *   get:
 *     tags: [Sellers]
 *     summary: Browse sellers
 *     description: Active restaurant, shop and individual seller accounts.
 *     parameters:
 *       - in: query
 *         name: sellerType
 *         schema: { type: string, enum: [restaurant, shop, individual, other] }
 *       - in: query
 *         name: search
 *         schema: { type: string }
 *         description: Case-insensitive business name search
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 50, maximum: 100 }
 *       - in: query
 *         name: offset
 *         schema: { type: integer, default: 0 }
 *     responses:
 *       200:
 *         description: Seller list
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: array
 *                   items: { $ref: '#/components/schemas/Seller' }
 *                 pagination: { $ref: '#/components/schemas/Pagination' }
 *       422:
 *         $ref: '#/components/responses/UnprocessableEntity'
 */
router.get("/", listSellers);

/**
 * @openapi
 * /api/sellers/me/orders:
 *   get:
 *     tags: [Sellers]
 *     summary: List the signed-in seller's incoming orders
 *     description: Same filters as /api/deliveries/my-orders. Ordered newest first.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: status
 *         schema: { type: string }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 50, maximum: 100 }
 *       - in: query
 *         name: offset
 *         schema: { type: integer, default: 0 }
 *     responses:
 *       200:
 *         description: Seller orders
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 */
router.get("/me/orders", authenticate, requireRole("seller"), getMyOrders);

/**
 * @openapi
 * /api/sellers/{id}:
 *   get:
 *     tags: [Sellers]
 *     summary: Get a seller storefront
 *     description: Seller profile with their available products.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Seller storefront
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   allOf:
 *                     - $ref: '#/components/schemas/Seller'
 *                     - type: object
 *                       properties:
 *                         products:
 *                           type: array
 *                           items: { $ref: '#/components/schemas/Product' }
 *       404:
 *         $ref: '#/components/responses/NotFound'
 */
router.get("/:id", getSeller);

export default router;
