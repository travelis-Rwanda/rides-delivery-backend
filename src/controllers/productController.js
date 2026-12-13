/**
 * Product Controller
 * Sellers (restaurants, shops and individuals) publish products here.
 * Customers browse the catalogue and attach products to delivery orders.
 */

import prisma from '../db/index.js';
import { AppError, ValidationError, NotFoundError } from '../errors.js';

const VALID_CATEGORIES = ['Parcel', 'Restaurant', 'Shop', 'Cargo'];
const MAX_PAGE_SIZE = 100;

const SELLER_SELECT = {
  id: true,
  username: true,
  sellerType: true,
  businessName: true,
  businessDescription: true,
  address: true,
  phoneNumber: true,
};

function parsePrice(value, field = 'priceRWF') {
  const price = Number(value);
  if (!Number.isInteger(price) || price <= 0) {
    throw new ValidationError(`${field} must be a positive whole number in RWF`, { field });
  }
  return price;
}

function parseStock(value, field = 'stock') {
  const stock = Number(value);
  if (!Number.isInteger(stock) || stock < 0) {
    throw new ValidationError(`${field} must be a non-negative whole number`, { field });
  }
  return stock;
}

function parseBoolean(value, field) {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new ValidationError(`${field} must be a boolean`, { field });
}

function formatProduct(product) {
  if (!product) return null;
  return {
    id: product.id,
    sellerId: product.sellerId,
    name: product.name,
    description: product.description,
    category: product.category,
    priceRWF: product.priceRWF,
    imageUrl: product.imageUrl,
    stock: product.stock,
    isAvailable: product.isAvailable,
    seller: product.seller || null,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}

function assertProductOwner(product, user) {
  if (user.role === 'admin') return;
  if (product.sellerId !== user.id) {
    throw new AppError('FORBIDDEN', 'You can only manage your own products', 403);
  }
}

/**
 * Create a product.
 * POST /api/products
 */
export async function createProduct(req, res, next) {
  try {
    const {
      name,
      description,
      category,
      priceRWF,
      imageUrl,
      stock,
      isAvailable,
    } = req.body;

    if (!name || String(name).trim().length < 2) {
      throw new ValidationError('Product name must be at least 2 characters', { field: 'name' });
    }
    const trimmedName = String(name).trim();
    if (trimmedName.length > 150) {
      throw new ValidationError('Product name must be at most 150 characters', { field: 'name' });
    }

    if (!VALID_CATEGORIES.includes(category)) {
      throw new ValidationError(`Category must be one of: ${VALID_CATEGORIES.join(', ')}`, {
        field: 'category',
      });
    }

    const price = parsePrice(priceRWF);
    const parsedStock = stock === undefined ? 0 : parseStock(stock);

    if (description !== undefined && description !== null && String(description).length > 2000) {
      throw new ValidationError('Description must be at most 2000 characters', {
        field: 'description',
      });
    }
    if (imageUrl !== undefined && imageUrl !== null && String(imageUrl).length > 500) {
      throw new ValidationError('imageUrl must be at most 500 characters', { field: 'imageUrl' });
    }

    const product = await prisma.product.create({
      data: {
        sellerId: req.user.id,
        name: trimmedName,
        description: description === undefined || description === null
          ? null
          : String(description).trim(),
        category,
        priceRWF: price,
        imageUrl: imageUrl === undefined || imageUrl === null ? null : String(imageUrl).trim(),
        stock: parsedStock,
        isAvailable: isAvailable === undefined ? true : parseBoolean(isAvailable, 'isAvailable'),
      },
      include: { seller: { select: SELLER_SELECT } },
    });

    res.status(201).json({
      success: true,
      message: 'Product created successfully',
      data: formatProduct(product),
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Browse products.
 * GET /api/products
 * Public catalogue: only available products by default.
 */
export async function listProducts(req, res, next) {
  try {
    const { sellerId, category, search } = req.query;
    const limit = req.query.limit === undefined ? 50 : Number(req.query.limit);
    const offset = req.query.offset === undefined ? 0 : Number(req.query.offset);

    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
      throw new ValidationError(`limit must be an integer between 1 and ${MAX_PAGE_SIZE}`, {
        field: 'limit',
      });
    }
    if (!Number.isInteger(offset) || offset < 0) {
      throw new ValidationError('offset must be a non-negative integer', { field: 'offset' });
    }
    if (category !== undefined && !VALID_CATEGORIES.includes(category)) {
      throw new ValidationError(`category must be one of: ${VALID_CATEGORIES.join(', ')}`, {
        field: 'category',
      });
    }

    const where = {};
    if (sellerId !== undefined) where.sellerId = sellerId;
    if (category !== undefined) where.category = category;
    if (req.query.available === undefined) {
      where.isAvailable = true;
    } else {
      where.isAvailable = parseBoolean(req.query.available, 'available');
    }
    if (search !== undefined && String(search).trim() !== '') {
      where.name = { contains: String(search).trim(), mode: 'insensitive' };
    }

    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where,
        include: { seller: { select: SELLER_SELECT } },
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      prisma.product.count({ where }),
    ]);

    res.json({
      success: true,
      data: products.map(formatProduct),
      pagination: {
        total,
        limit,
        offset,
        hasMore: offset + products.length < total,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * List the signed-in seller's products (including unavailable ones).
 * GET /api/products/my
 */
export async function listMyProducts(req, res, next) {
  try {
    const products = await prisma.product.findMany({
      where: { sellerId: req.user.id },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ success: true, data: products.map(formatProduct) });
  } catch (error) {
    next(error);
  }
}

/**
 * Get one product.
 * GET /api/products/:id
 */
export async function getProduct(req, res, next) {
  try {
    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: { seller: { select: SELLER_SELECT } },
    });

    if (!product) throw new NotFoundError('Product not found');

    res.json({ success: true, data: formatProduct(product) });
  } catch (error) {
    next(error);
  }
}

/**
 * Update a product.
 * PATCH /api/products/:id
 */
export async function updateProduct(req, res, next) {
  try {
    const product = await prisma.product.findUnique({ where: { id: req.params.id } });
    if (!product) throw new NotFoundError('Product not found');
    assertProductOwner(product, req.user);

    const {
      name,
      description,
      category,
      priceRWF,
      imageUrl,
      stock,
      isAvailable,
    } = req.body;
    const data = {};

    if (name !== undefined) {
      const trimmed = String(name).trim();
      if (trimmed.length < 2 || trimmed.length > 150) {
        throw new ValidationError('Product name must be between 2 and 150 characters', {
          field: 'name',
        });
      }
      data.name = trimmed;
    }
    if (category !== undefined) {
      if (!VALID_CATEGORIES.includes(category)) {
        throw new ValidationError(`Category must be one of: ${VALID_CATEGORIES.join(', ')}`, {
          field: 'category',
        });
      }
      data.category = category;
    }
    if (priceRWF !== undefined) data.priceRWF = parsePrice(priceRWF);
    if (stock !== undefined) data.stock = parseStock(stock);
    if (isAvailable !== undefined) {
      data.isAvailable = parseBoolean(isAvailable, 'isAvailable');
    }
    if (description !== undefined) {
      if (description !== null && String(description).length > 2000) {
        throw new ValidationError('Description must be at most 2000 characters', {
          field: 'description',
        });
      }
      data.description = description === null ? null : String(description).trim();
    }
    if (imageUrl !== undefined) {
      if (imageUrl !== null && String(imageUrl).length > 500) {
        throw new ValidationError('imageUrl must be at most 500 characters', { field: 'imageUrl' });
      }
      data.imageUrl = imageUrl === null ? null : String(imageUrl).trim();
    }

    if (!Object.keys(data).length) {
      throw new ValidationError('Provide at least one field to update');
    }

    const updated = await prisma.product.update({
      where: { id: product.id },
      data,
      include: { seller: { select: SELLER_SELECT } },
    });

    res.json({
      success: true,
      message: 'Product updated successfully',
      data: formatProduct(updated),
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Soft-delete a product so historical order items stay intact.
 * DELETE /api/products/:id
 */
export async function deleteProduct(req, res, next) {
  try {
    const product = await prisma.product.findUnique({ where: { id: req.params.id } });
    if (!product) throw new NotFoundError('Product not found');
    assertProductOwner(product, req.user);

    await prisma.product.update({
      where: { id: product.id },
      data: { isAvailable: false },
    });

    res.json({
      success: true,
      message: 'Product removed from the catalogue',
      data: { id: product.id, isAvailable: false },
    });
  } catch (error) {
    next(error);
  }
}
