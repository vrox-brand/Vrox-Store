VROX TEST-ONLY PAYMENT BACKEND

IMPORTANT
- This is a simulation only. It does not charge a card, receive money, create a real paid order, or contact Qikink.
- Do not use this as a production payment system.
- The admin test code is a server-side secret; never put it in index.html or GitHub.

DEPLOY
1. Deploy this entire folder as a Netlify site (not just index.html).
2. Netlify will install package.json dependencies and deploy netlify/functions/test-payment.mjs.
3. In Netlify: Site configuration > Environment variables, add:
   VROX_TEST_ADMIN_CODE = a long random secret (at least 16 characters).
4. Redeploy the site after adding the variable.
5. Open checkout, complete delivery details, click "Admin test payment (no real money)", and enter the secret.
6. The first correct use returns TEST_SIMULATED_SUCCESS. The same code is then rejected as already used. Netlify Blobs stores the used marker.

CURRENT LIMITATIONS
- The existing storefront still uses browser localStorage for cart/account/address data. This does not create a durable order record in Supabase.
- Test success is explicitly labelled TEST ONLY and must never trigger fulfilment.
- The one-time marker is designed for manual testing, not concurrent financial transactions. Real payments require a payment provider, verified webhooks, durable order storage, and server-side price calculation.
- Qikink integration is deliberately not included or triggered.
