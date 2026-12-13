/**
 * Small in-memory Prisma substitute used by the HTTP smoke suite.
 * It implements only the model operations the controllers actually call, so
 * the whole HTTP app can be exercised without a live PostgreSQL instance.
 */
import { randomUUID } from 'node:crypto';

const clone = (value) => (value === undefined ? undefined : structuredClone(value));

export function createFakePrisma() {
  const rows = {
    user: new Map(),
    deliveryRequest: new Map(),
    statusHistory: new Map(),
    priceOffer: new Map(),
    booking: new Map(),
    paymentTransaction: new Map(),
    product: new Map(),
    orderItem: new Map(),
  };

  const insert = (table, data = {}) => {
    const id = data.id || randomUUID();
    const row = { ...clone(data), id, createdAt: data.createdAt || new Date(), updatedAt: new Date() };
    rows[table].set(id, row);
    return clone(row);
  };

  const findRelated = (key, value) => {
    if ((key === 'customer' || key === 'driver' || key === 'user' || key === 'changedBy') && value) {
      return rows.user.get(value) || null;
    }
    if (key === 'deliveryRequest' && value) return rows.deliveryRequest.get(value) || null;
    if (key === 'booking' && value) {
      return [...rows.booking.values()].find((booking) => booking.deliveryRequestId === value) || null;
    }
    if (key === 'seller' && value) return rows.user.get(value) || null;
    if (key === 'product' && value) return rows.product.get(value) || null;
    return null;
  };

  const matches = (row, where = {}) => {
    if (!row) return false;
    for (const [key, condition] of Object.entries(where)) {
      if (key === 'OR') {
        if (!condition.some((branch) => matches(row, branch))) return false;
        continue;
      }
      if (key === 'NOT') {
        if (matches(row, condition)) return false;
        continue;
      }
      const value = row[key];
      if (condition && typeof condition === 'object') {
        if ('in' in condition) {
          if (!condition.in.includes(value)) return false;
        } else if ('not' in condition) {
          if (value === condition.not) return false;
        } else if ('gte' in condition) {
          if (!(value >= condition.gte)) return false;
        } else if ('lte' in condition) {
          if (!(value <= condition.lte)) return false;
        } else if ('gt' in condition) {
          if (!(value > condition.gt)) return false;
        } else if ('lt' in condition) {
          if (!(value < condition.lt)) return false;
        } else if (!matches(findRelated(key, value), condition)) {
          return false;
        }
        continue;
      }
      if (value !== condition) return false;
    }
    return true;
  };

  const selectMany = (table, where) => [...rows[table].values()].filter((row) => matches(row, where));

  const enrichProduct = (row) => {
    if (!row) return null;
    return clone({
      ...row,
      seller: rows.user.get(row.sellerId) || null,
    });
  };

  const enrichOrderItem = (row) => {
    if (!row) return null;
    return clone({
      ...row,
      product: rows.product.get(row.productId) || null,
    });
  };

  const enrichDelivery = (row) => {
    if (!row) return null;
    const booking = [...rows.booking.values()].find((entry) => entry.deliveryRequestId === row.id);
    return clone({
      ...row,
      customer: rows.user.get(row.customerId) || null,
      seller: row.sellerId ? rows.user.get(row.sellerId) || null : null,
      items: selectMany('orderItem', { deliveryRequestId: row.id }).map(enrichOrderItem),
      booking: booking
        ? { ...booking, driver: rows.user.get(booking.driverId) || null }
        : null,
      priceOffers: selectMany('priceOffer', { deliveryRequestId: row.id }),
      statusHistory: selectMany('statusHistory', { deliveryRequestId: row.id }).map((history) => ({
        ...history,
        user: rows.user.get(history.changedBy) || null,
      })),
    });
  };

  const applyProductPatch = (row, data = {}) => {
    const patch = clone(data);
    for (const [key, value] of Object.entries(patch)) {
      if (value && typeof value === 'object') {
        if (typeof value.increment === 'number') {
          row[key] = (row[key] || 0) + value.increment;
          delete patch[key];
        } else if (typeof value.decrement === 'number') {
          row[key] = (row[key] || 0) - value.decrement;
          delete patch[key];
        }
      }
    }
    Object.assign(row, patch, { updatedAt: new Date() });
  };

  let negotiationLookup = () => null;

  const prisma = {
    __seed(table, data) {
      return insert(table, data);
    },
    __setNegotiationLookup(fn) {
      negotiationLookup = fn;
    },
    __reset() {
      for (const table of Object.values(rows)) table.clear();
    },
    async $transaction(work) {
      return work(prisma);
    },
    // The accept-offer route uses raw SQL with row locks. In this fake the
    // embedded id is enough to find the matching seeded row.
    async $queryRaw(strings, ...args) {
      const sql = (strings.raw || strings).join('');
      const id = args[0];
      if (sql.includes('FROM delivery_requests')) {
        return [rows.deliveryRequest.get(id)].filter(Boolean).map(clone);
      }
      if (sql.includes('FROM price_offers')) {
        return [rows.priceOffer.get(id)].filter(Boolean).map(clone);
      }
      if (sql.includes('FROM users')) {
        return [rows.user.get(id)].filter(Boolean).map(clone);
      }
      if (sql.includes('FROM bookings')) return [];
      return [];
    },
    user: {
      findUnique: async ({ where }) => clone(rows.user.get(where.id)) || null,
      findFirst: async ({ where }) => selectMany('user', where)[0] || null,
      findMany: async ({ where }) => selectMany('user', where).map(clone),
      count: async ({ where }) => selectMany('user', where).length,
      create: async ({ data }) => insert('user', data),
      update: async ({ where, data }) => {
        const row = rows.user.get(where.id);
        if (!row) throw new Error(`fake prisma: user ${where.id} not found`);
        Object.assign(row, clone(data), { updatedAt: new Date() });
        return clone(row);
      },
    },
    deliveryRequest: {
      findUnique: async ({ where }) => enrichDelivery(rows.deliveryRequest.get(where.id)),
      findMany: async ({ where }) => selectMany('deliveryRequest', where).map(enrichDelivery),
      count: async ({ where }) => selectMany('deliveryRequest', where).length,
      create: async ({ data }) => enrichDelivery(insert('deliveryRequest', data)),
      update: async ({ where, data }) => {
        const row = rows.deliveryRequest.get(where.id);
        if (!row) throw new Error(`fake prisma: delivery request ${where.id} not found`);
        Object.assign(row, clone(data), { updatedAt: new Date() });
        return enrichDelivery(row);
      },
      groupBy: async ({ where, _count }) => {
        const counts = new Map();
        for (const row of selectMany('deliveryRequest', where)) {
          counts.set(row.status, (counts.get(row.status) || 0) + 1);
        }
        return [...counts].map(([status, count]) => ({ status, ...( _count ? { _count: count } : {}) }));
      },
    },
    statusHistory: {
      create: async ({ data }) => insert('statusHistory', data),
    },
    priceOffer: {
      findMany: async ({ where }) => selectMany('priceOffer', where),
      findFirst: async ({ where }) => selectMany('priceOffer', where)[0] || null,
      create: async ({ data }) => insert('priceOffer', data),
      update: async ({ where, data }) => {
        const row = rows.priceOffer.get(where.id);
        Object.assign(row, clone(data), { updatedAt: new Date() });
        return clone(row);
      },
      updateMany: async ({ where, data }) => {
        for (const row of selectMany('priceOffer', where)) Object.assign(row, clone(data));
        return { count: selectMany('priceOffer', where).length };
      },
    },
    booking: {
      findUnique: async ({ where }) => {
        const row = rows.booking.get(where.id) || null;
        if (!row) return null;
        return clone({
          ...row,
          deliveryRequest: enrichDelivery(rows.deliveryRequest.get(row.deliveryRequestId)),
          paymentTransaction: [...rows.paymentTransaction.values()]
            .find((payment) => payment.bookingId === row.id) || null,
        });
      },
      findFirst: async ({ where }) => selectMany('booking', where)[0] || null,
      create: async ({ data }) => insert('booking', data),
      update: async ({ where, data }) => {
        const row = rows.booking.get(where.id);
        Object.assign(row, clone(data), { updatedAt: new Date() });
        return clone(row);
      },
    },
    paymentTransaction: {
      create: async ({ data }) => insert('paymentTransaction', data),
      update: async ({ where, data }) => {
        const row = rows.paymentTransaction.get(where.id);
        Object.assign(row, clone(data), { updatedAt: new Date() });
        return clone(row);
      },
    },
    product: {
      findUnique: async ({ where }) => enrichProduct(rows.product.get(where.id)),
      findFirst: async ({ where }) => enrichProduct(selectMany('product', where)[0]),
      findMany: async ({ where }) => selectMany('product', where).map(enrichProduct),
      count: async ({ where }) => selectMany('product', where).length,
      create: async ({ data }) => enrichProduct(insert('product', data)),
      update: async ({ where, data }) => {
        const row = rows.product.get(where.id);
        if (!row) throw new Error(`fake prisma: product ${where.id} not found`);
        applyProductPatch(row, data);
        return enrichProduct(row);
      },
      updateMany: async ({ where, data }) => {
        const matching = selectMany('product', where);
        for (const row of matching) applyProductPatch(row, data);
        return { count: matching.length };
      },
    },
    orderItem: {
      create: async ({ data }) => enrichOrderItem(insert('orderItem', data)),
      findMany: async ({ where }) => selectMany('orderItem', where).map(enrichOrderItem),
    },
    negotiation: {
      findUnique: async ({ where }) => clone(negotiationLookup(where)) || null,
    },
  };

  return prisma;
}
