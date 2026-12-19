VROX BACKEND — RENDER WEB SERVICE

Files:
- server.js: Node/Express API for authenticated checkout, Cashfree payment-order creation,
  Cashfree webhook verification, Supabase order persistence, and guarded Qikink fulfilment.
- package.json: Node dependencies and Render start command.
- .env.example: names of server-side environment variables (no real secrets).

Render settings:
- Runtime: Node
- Root Directory: backend
- Build Command: npm install
- Start Command: npm start
- Node: 20 or newer

IMPORTANT SETUP NOTES:
1. This is the real backend application source, not a test-payment backend.
2. Supabase database schema must be applied separately, and the real project URL and
   service-role key must be configured privately in Render.
3. Cashfree checkout remains unavailable until the merchant account is properly onboarded
   and real production credentials are added by the responsible adult account holder.
4. QIKINK_ENABLED must remain false until Qikink API access and every product/design/variant
   mapping has been confirmed. In particular, two VROX Classic Crew designs currently share
   the same base variant SKU, so do not enable automatic Qikink submission until Qikink's
   product-specific mapping is confirmed.
5. Never put service-role keys, Cashfree secrets, Qikink credentials, OTPs, PAN or bank
   details in GitHub or in chat. Keep secrets in Render environment variables.
6. No live payment, Supabase write, or Qikink order is run merely by uploading these files.

The matching storefront integration must use the same product IDs, prices and variant data
as the CATALOG in server.js. The production storefront file in the earlier production ZIP
contains the /api/checkout/create call. The current GitHub root index.html must be checked
and aligned before accepting orders.
