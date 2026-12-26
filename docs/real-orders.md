# Real order launch checklist

1. Onboard a restaurant account, create its kitchen, set its location, hours, radius and fees, publish its menu and open the kitchen. Sample kitchen dishes remain test-only.
2. Onboard a rider and keep the rider workspace online with location access. Verify dispatch in the target service area.
3. In the Vercel project's Production environment, configure `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` from your Razorpay merchant account. Start with test keys. Keep secrets out of source control and chat.
4. Set `RAZORPAY_WEBHOOK_SECRET` to the secret configured for your Razorpay webhook. Point the webhook at `https://tomato-live-ten.vercel.app/api/razorpay-webhook` and subscribe to `payment_link.paid`. Redeploy after changing environment variables.
5. Place an order from an owned kitchen. Confirm the hosted payment, restaurant acceptance, preparation, rider pickup and delivery. Check the customer receipt and tracking. Test failed payments and cancellation too.
6. A paid cancellation creates an admin refund request. Review it in Operations → Refunds. If a provider request times out, check Razorpay before retrying and use the refund ID to verify its status.
7. Switch to live keys only after merchant activation and a successful test run. Verify production monitoring and a reliable continuously running dispatch worker before accepting real orders. Vercel's bounded background execution alone does not guarantee continuous dispatch.

Razorpay documentation: https://razorpay.com/docs/webhooks and https://razorpay.com/docs/api/payments/payment-links
