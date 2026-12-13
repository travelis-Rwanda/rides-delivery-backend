/**
 * Seller Controller
 * Public seller directory and seller storefronts.
 */

import prisma from '../db/index.js';
import { NotFoundError, ValidationError } from '../errors.js';

const VALID_SELLER_TYPES = ['restaurant', 'shop', 'individual', 'other'];

const SELLER_SELECT = {
  id: true,
  username: true,
  phoneNumber: true,
  address: true,
  sellerType: true,
  businessName: true,
  businessDescription: true,
  createdAt: true,
};

function formatSeller(seller) {
  return {
    id: seller.id,
    username: seller.username,
    phoneNumber: seller.phoneNumber,
    address: seller.address,
    sellerType: seller.sellerType,
    businessName: seller.businessName,
    businessDescription: seller.businessDescription,
    createdAt: seller.createdAt,
    products: seller.products || undefined,
  };
}

/**
 * List active sellers.
 * GET /api/sellers
 */
export async function listSellers(req, res, next) {
  try {
    const { sellerType, search } = req.query;
    const limit = req.query.limit === undefined ? 50 : Number(req.query.limit);
    const offset = req.query.offset === undefined ? 0 : Number(req.query.offset);

    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new ValidationError('limit must be an integer between 1 and 100', { field: 'limit' });
    }
    if (!Number.isInteger(offset) || offset < 0) {
      throw new ValidationError('offset must be a non-negative integer', { field: 'offset' });
    }
    if (sellerType !== undefined && !VALID_SELLER_TYPES.includes(sellerType)) {
      throw new ValidationError(`sellerType must be one of: ${VALID_SELLER_TYPES.join(', ')}`, {
        field: 'sellerType',
      });
    }

    const where = { role: 'seller', isActive: true };
    if (sellerType !== undefined) where.sellerType = sellerType;
    if (search !== undefined && String(search).trim() !== '') {
      where.businessName = { contains: String(search).trim(), mode: 'insensitive' };
    }

    const [sellers, total] = await Promise.all([
      prisma.user.findMany({
        where,
        select: SELLER_SELECT,
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      prisma.user.count({ where }),
    ]);

    res.json({
      success: true,
      data: sellers.map(formatSeller),
      pagination: {
        total,
        limit,
        offset,
        hasMore: offset + sellers.length < total,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Seller storefront with available products.
 * GET /api/sellers/:id
 */
export async function getSeller(req, res, next) {
  try {
    const seller = await prisma.user.findFirst({
      where: { id: req.params.id, role: 'seller', isActive: true },
      select: {
        ...SELLER_SELECT,
        products: {
          where: { isAvailable: true },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!seller) throw new NotFoundError('Seller not found');

    res.json({ success: true, data: formatSeller(seller) });
  } catch (error) {
    next(error);
  }
}
