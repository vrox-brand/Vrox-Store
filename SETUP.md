# VROX setup checklist

## Frontend configuration

The storefront loads `config.js`. Add the Supabase project's **anon/public** key to `SUPABASE_ANON_KEY` in that file. This is a browser-visible key; never put a Supabase `service_role` key in `config.js` or any frontend file.

Enable email/password authentication in the Supabase project. The project URL is already set in `config.js`.

## Render API environment

The Render service needs these environment variables:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` (server-side secret only)
- `FRONTEND_ORIGIN` (exact deployed Netlify site origin, without a trailing slash)
- `BACKEND_PUBLIC_URL` (the Render service URL)
- `CASHFREE_ENV=sandbox`
- `CASHFREE_APP_ID` (Cashfree sandbox credentials)
- `CASHFREE_SECRET_KEY` (Cashfree sandbox credentials)
- `QIKINK_ENABLED=false`

A parent/guardian should own and configure merchant/payment-provider accounts and credentials. Keep Cashfree in sandbox while testing. Do not set `CASHFREE_ENV=production` for this setup.

## Qikink fulfilment

Qikink submission is intentionally disabled. The catalogue has two Classic Crew designs sharing the same base variant SKU, so the product/design mapping must be confirmed against the actual Qikink My Products records before enabling fulfilment. Do not set `QIKINK_ENABLED=true` until every product, colour, size, design and SKU mapping has been verified and test-ordered with adult oversight.

## Deployment

Netlify should publish the repository root. Render should use the `backend` directory and run `npm start`. After GitHub commits deploy, check:

- `https://vrox-backhend.onrender.com/health` returns `{"ok":true,"service":"vrox-api"}`.
- The storefront sign-up/sign-in uses Supabase (not browser-only demo accounts).
- Sandbox checkout creates an order and redirects to Cashfree sandbox.
- A sandbox payment return shows the order status. No Qikink order is sent while fulfilment is disabled.

The storefront is not production-ready until the adult-managed payment setup, policies, fulfilment mappings, and end-to-end tests are completed.
