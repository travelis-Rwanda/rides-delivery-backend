/**
 * Product Routes
 * Seller catalogue management and public product browsing.
 */

import { createRouter } from "../http/router.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import {
  createProduct,
  listProducts,
  listMyProducts,
  getProduct,
  updateProduct,
  deleteProduct,
} from "../controllers/productController.js";

const router = createRouter();

/**
 * @openapi
 * /api/products:
 *   get:
 *     tags: [Products]
 *     summary: Browse products
 *     description: Public catalogue. Only available products are returned unless `available=false` is passed.
 *     parameters:
 *       - in: query
 *         name: sellerId
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: category
 *         schema: { type: string, enum: [Parcel, Restaurant, Shop, Cargo] }
 *       - in: query
 *         name: search
 *         schema: { type: string }
 *         description: Case-insensitive product name search
 *       - in: query
 *         name: available
 *         schema: { type: boolean, default: true }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 50, maximum: 100 }
 *       - in: query
 *         name: offset
 *         schema: { type: integer, default: 0 }
 *     responses:
 *       200:
 *         description: Product list
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: array
 *                   items: { $ref: '#/components/schemas/Product' }
 *                 pagination: { $ref: '#/components/schemas/Pagination' }
 *       422:
 *         $ref: '#/components/responses/UnprocessableEntity'
 *   post:
 *     tags: [Products]
 *     summary: Create a product (seller)
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/ProductRequest' }
 *     responses:
 *       201:
 *         description: Product created
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 message: { type: string }
 *                 data: { $ref: '#/components/schemas/Product' }
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       422:
 *         $ref: '#/components/responses/UnprocessableEntity'
 */
router.get("/", listProducts);
router.post("/", authenticate, requireRole("seller"), createProduct);

/**
 * @openapi
 * /api/products/my:
 *   get:
 *     tags: [Products]
 *     summary: List the signed-in seller's products
 *     description: Includes unavailable products. Seller accounts only.
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Seller product list
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: array
 *                   items: { $ref: '#/components/schemas/Product' }
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 */
router.get("/my", authenticate, requireRole("seller"), listMyProducts);

/**
 * @openapi
 * /api/products/{id}:
 *   get:
 *     tags: [Products]
 *     summary: Get a product
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Product
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data: { $ref: '#/components/schemas/Product' }
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *   patch:
 *     tags: [Products]
 *     summary: Update a product (owner seller or admin)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/ProductUpdateRequest' }
 *     responses:
 *       200:
 *         description: Product updated
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 message: { type: string }
 *                 data: { $ref: '#/components/schemas/Product' }
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       422:
 *         $ref: '#/components/responses/UnprocessableEntity'
 *   delete:
 *     tags: [Products]
 *     summary: Remove a product from the catalogue
 *     description: Soft delete. Historical order items are preserved.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Product removed
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 */
router.get("/:id", getProduct);
router.patch("/:id", authenticate, requireRole(["seller", "admin"]), updateProduct);
router.delete("/:id", authenticate, requireRole(["seller", "admin"]), deleteProduct);

export default router;
