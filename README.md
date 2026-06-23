# AgriSpark Backend (Express + PostgreSQL)

This backend provides an API layer between the Next.js frontend and the Supabase-hosted PostgreSQL database.

## 1. Install dependencies

```bash
cd backend
npm install
```

## 2. Configure environment

Create a `.env` file in `backend` using `.env.example` as a template:

```env
PORT=5000
DATABASE_URL=postgresql://[your-supabase-db-connection-string]
JWT_SECRET=[your-supabase-jwt-secret]
SUPABASE_URL=[your-supabase-url]
SUPABASE_SERVICE_KEY=[your-supabase-service-key]
FRONTEND_URL=http://localhost:3000
```

## 3. Run locally

```bash
cd backend
node src/index.js
```

Health endpoint:

- `GET /health`

## 4. API endpoints

### Products

- `GET /api/products` - public - list products with optional `search`, `category`, `location`, `mine`
- `GET /api/products/:id` - public - get product by id
- `POST /api/products` - auth (farmer) - create product
- `PUT /api/products/:id` - auth (farmer owner) - update product
- `DELETE /api/products/:id` - auth (farmer owner) - hard delete product

### Orders

- `GET /api/orders` - auth - buyer gets own orders, farmer gets own product orders
- `POST /api/orders` - auth (buyer) - create order
- `PUT /api/orders/:id` - auth (farmer owner) - update order status (`confirmed`, `cancelled`, `delivered`)
- `DELETE /api/orders/:id` - auth (buyer owner) - delete pending/cancelled order

### Users

- `GET /api/users/profile` - auth - current user profile
- `PUT /api/users/profile` - auth - update `full_name`, `phone_number`, `location`, `farm_name`, `avatar_url`, `cover_url`

### Farmers

- `GET /api/farmers/:id` - public - farmer profile + public products + rating summary

### Disputes

- `GET /api/disputes` - auth - buyer: own disputes, admin: all disputes with details
- `POST /api/disputes` - auth (buyer) - create dispute (`status=open`)
- `PUT /api/disputes/:id` - auth (admin) - set `status` to `resolved` or `dismissed`, optional `resolution_note`

### Ratings

- `GET /api/ratings/farmer/:id` - public - farmer ratings + average + count
- `POST /api/ratings` - auth (buyer) - create rating for an eligible order

### Messages

- `GET /api/messages?order_id=:id` - auth - list order messages (participants/admin)
- `POST /api/messages` - auth - send message for order

### Admin

- `GET /api/admin/users` - auth (admin) - list users (supports `search`, `role`, `status`)
- `PUT /api/admin/users/:id` - auth (admin) - toggle `is_active`
- `GET /api/admin/products` - auth (admin) - list all products (including deleted/under-review)
- `PUT /api/admin/products/:id` - auth (admin) - update `is_deleted` / `is_under_review`
- `GET /api/admin/orders` - auth (admin) - list all orders with names (supports `status`)
- `GET /api/admin/disputes` - auth (admin) - list all disputes with order/user details
- `GET /api/admin/logs` - auth (admin) - list admin logs newest first

## Notes

- All protected routes require `Authorization: Bearer <supabase_access_token>`.
- The backend verifies JWT tokens using `JWT_SECRET` and resolves full user records from `users`.
- Errors are normalized and internal server details are not exposed to clients.
