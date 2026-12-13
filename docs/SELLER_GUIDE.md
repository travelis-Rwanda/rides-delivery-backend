# Seller Marketplace Guide

Sellers are users with the `seller` role. A seller can be a restaurant, a shop,
or an individual. Sellers publish products; customers attach those products to
a normal delivery order, so driver negotiation and tracking work unchanged.

## 1. Register a seller

`POST /api/auth/register`

```json
{
  "username": "kigali_fresh",
  "email": "sales@kigalifresh.rw",
  "phoneNumber": "+250788123456",
  "password": "SecurePass123",
  "role": "seller",
  "sellerType": "shop",
  "businessName": "Kigali Fresh Foods",
  "businessDescription": "Groceries and fresh produce",
  "address": "Kimironko, Kigali"
}
```

`role=seller` requires `sellerType` (`restaurant`, `shop`, `individual` or
`other`) and `businessName`. The response includes a JWT like any other login.

Seller business fields can be changed later with `PATCH /api/auth/profile`.

## 2. Manage products

| Method | Endpoint | Who |
| --- | --- | --- |
| `POST` | `/api/products` | seller |
| `GET` | `/api/products/my` | seller |
| `PATCH` | `/api/products/:id` | owning seller / admin |
| `DELETE` | `/api/products/:id` | owning seller / admin |

Create example:

```json
{
  "name": "Chicken brochette",
  "description": "Grilled chicken skewer",
  "category": "Restaurant",
  "priceRWF": 3500,
  "stock": 25,
  "imageUrl": "https://cdn.example.com/brochette.jpg"
}
```

`priceRWF` is a positive whole number. `stock` defaults to `0`. Deleting a
product is a soft delete (`isAvailable=false`) so historical order items keep
working.

## 3. Browse sellers and products (customers)

- `GET /api/sellers` – seller directory (`sellerType`, `search`, pagination)
- `GET /api/sellers/:id` – storefront with available products
- `GET /api/products` – catalogue (`sellerId`, `category`, `search`, `available`)
- `GET /api/products/:id` – product detail

## 4. Buy from a seller

`POST /api/deliveries` with the usual delivery fields plus `items`:

```json
{
  "pickupLatitude": -1.9441,
  "pickupLongitude": 30.0619,
  "destinationLatitude": -1.9506,
  "destinationLongitude": 30.0588,
  "items": [
    { "productId": "product-uuid", "quantity": 2 }
  ]
}
```

The server validates that:

- all products exist and are available;
- stock is sufficient;
- all products belong to the same seller and share one category;
- the seller account is active.

It then creates the delivery request, stores `sellerId` and
`sellerSubtotalRWF`, creates the order items and decrements product stock in a
single transaction. `category` and `itemDescription` can be omitted for product
orders; they are derived from the products.

A seller can also be targeted for a custom order by sending `sellerId` without
`items`.

## 5. Fulfil orders

Sellers see their orders with:

- `GET /api/sellers/me/orders`
- `GET /api/deliveries/my-orders`
- `GET /api/deliveries` (automatically filtered to `sellerId`)

After a driver is confirmed, the seller advances the order:

```
POST /api/deliveries/:id/status  { "status": "preparing" }
POST /api/deliveries/:id/status  { "status": "ready_for_pickup" }
```

Sellers cannot set driver-only statuses (`out_for_delivery`, `delivered`,
`failed`). A seller may cancel an order while it is `confirmed`, `preparing` or
`ready_for_pickup`; cancellation restores the reserved stock.

## 6. Status and statistics

`GET /api/deliveries/:id/status` and `GET /api/deliveries/statistics` are
available to the order's seller, customer, assigned driver and admins.
