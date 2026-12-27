# Tomato Live

Food ordering and delivery application built with React, Express, PostgreSQL, Redis and BullMQ.

## Local development

Run from the repository root with Node.js 20 or newer and Docker Desktop.

```powershell
npm install
Copy-Item .env.example .env
Copy-Item .env.example backend/.env
docker compose up -d postgres redis
npm run dev
```

Only copy environment files if they do not already exist. The API reads `backend/.env`. A fresh PostgreSQL volume initializes from `backend/schema.sql`. For an existing database, apply `backend/migrations/001_dispatch.sql` before starting the dispatch worker.

Open http://localhost:5173. The API health endpoint is http://localhost:4000/health. The development command starts the web app, API and dispatch worker together.

## Try the delivery workflow

1. Create a restaurant account and open Restaurant. Create a kitchen with its coordinates, add a menu item and open the kitchen.
2. Create a rider account in a separate browser session. Open Rider and go online with location access. In development, fixed coordinates can be used for local testing.
3. Create a customer account in another browser session. Add a dish, set the delivery coordinates and place an order.
4. In Restaurant, accept the paid order, start preparing it and mark it ready. The worker offers it to a nearby online rider with available capacity.
5. In Rider, accept or reject the offer. After accepting, confirm pickup and delivery. The customer dashboard shows the latest order status and available rider location.

Use `LOCAL_DEMO_PAYMENTS=true` in the local backend environment to simulate payment confirmation at checkout. No money is charged. Simulation is disabled when `NODE_ENV=production` or Razorpay is configured. Without simulation, order acceptance requires a confirmed payment.

Rider location updates every five seconds while the rider page is open. Riders become unavailable after 60 seconds without an update. Offers expire after 30 seconds and are retried with another eligible rider. The default dispatch radius is 5 km and can be changed with `DISPATCH_RADIUS_METERS`. Location history is retained for 24 hours.

## Steps 2–5

- Restaurant management includes menu editing, availability, delivered sales, dish performance and demand forecasts. Rider dashboards include workload, delivery history, maps, offer acceptance and recorded earnings. Operations includes orders, riders, restaurants, customers and platform metrics. An existing administrator account is required for Operations. Recorded earnings do not transfer funds.
- Set `AI_PROVIDER=openai`, `AI_API_KEY` and `AI_MODEL` for the OpenAI adapter. Alternatively use `AI_PROVIDER=openai-compatible` with `AI_BASE_URL` pointing to a compatible API base, including its version path. The key is optional for providers that do not require one. Without a provider, catalog ranking and recorded-data order support remain available. Provider-backed answers require a configured provider.
- Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` to enable hosted payment links. The API creates the link using the stored order amount. The API and worker check payment status with Razorpay before recording payment confirmation. Real payments require a configured Razorpay account. See the [Payment Links API](https://razorpay.com/docs/api/payments/payment-links). The local integration test uses a mock provider.
- Customer tracking uses SSE and Leaflet with OpenStreetMap tiles. Maps require network access to the tile service. Location is shown only when recent.

## Existing database upgrades

Apply the SQL files in `backend/migrations` in numeric order to an existing database. Fresh databases initialize from `backend/schema.sql`. The local database used for development has been migrated.

## Model training

Export operational records and train from the repository root.

```powershell
node --env-file=backend/.env scripts/export-training.mjs
python ml/train_stdlib.py
```

For the scikit-learn implementation, install `ml/requirements.txt` in a Python environment and run `python ml/train.py`. The standard-library implementation is available when native scientific libraries cannot run. Both use chronological holdouts and export coefficients to `ml/artifacts/current.json`. The API reloads the file when it changes. Set `ML_MODEL_PATH` to use another location. Training requires enough completed orders and hourly history. Until then, predictions use labelled baselines. Delay probabilities are available only with a trained classifier. Training metrics from synthetic tests are not evidence of real-world accuracy.

```powershell
python -m unittest discover -s ml -p test_training.py
```

The synthetic test exercises the pipeline only. Operations displays held-out model metrics and separately measured errors from completed orders with stored prediction snapshots.

## Verification

```powershell
npm run build
node --env-file=backend/.env --import tsx backend/tests/dispatch.integration.ts
node --env-file=backend/.env --import tsx backend/tests/delivery.e2e.ts
```

The checks use temporary PostgreSQL schemas and a separate Redis queue, and remove their own fixtures afterward.

## Deployment

`vercel.json` builds the static frontend. The API and dispatch worker need a long-running Node host with PostgreSQL and Redis. Configure the frontend API origin with `VITE_API_URL`. No deployment is performed by the local development command.

## Customer discovery and engagement

Connected kitchens appear in Restaurant Explorer with menus and verified reviews. Customers can save restaurants, reorder available dishes, review delivered orders, and submit support requests. Operations can manage coupons and resolve support tickets. Apply migration 008_customer_engagement.sql to existing databases.

## AI gateway

The Neon adapter can use the existing NEON_AI_GATEWAY_BASE_URL and NEON_AI_GATEWAY_TOKEN with NEON_AI_ENABLED=true and optional AI_MODEL (default gpt-oss-20b). Enable it only after the Neon account is eligible and billing is configured. The production test returned HTTP 403 because the current plan does not enable inference. Alternatively configure AI_PROVIDER, AI_MODEL and AI_API_KEY for a supported provider. Model evaluation uses recorded operational history; insufficient history is reported as such. Keep credentials server-side.
