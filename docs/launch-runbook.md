# Tomato Live launch runbook

## Platform setup
1. Apply migrations 009 and 010 to the production database with scripts/migrate-launch-security.mjs. Back up first.
2. Create an administrator with scripts/create-admin.mjs using DATABASE_URL, ADMIN_EMAIL and ADMIN_PASSWORD supplied securely to the process. The script refuses duplicate emails. Never commit credentials.
3. Configure a verified sending domain with Resend. Set RESEND_API_KEY, AUTH_EMAIL_FROM and APP_ORIGIN (the exact HTTPS site origin) in Vercel Production. Test verification and recovery links with a real inbox.
4. Set AUTH_REQUIRE_EMAIL_VERIFICATION=true only after delivery works and existing users can verify. Redeploy. Existing accounts can request verification from sign-in.
5. Configure Razorpay test keys and the signed payment_link.paid webhook as described in real-orders.md. Complete merchant verification before switching to live keys.
6. Run npm run start:worker -w backend on a continuously available Node host with the same DATABASE_URL and REDIS_URL. Confirm the heartbeat in Operations → Overview. Vercel background windows alone are insufficient.
7. Verify partner documents through a secure business process, then approve accounts in Operations → Partners. Approved restaurants can publish menus. Riders go online from their workspace.
8. Complete a test delivery and verify payment, refund, tracking and support. Test rejection, outages and recovery before opening a small pilot.

## Business and operations
- Have a qualified adviser review applicable food, privacy, tax and marketplace obligations. Prepare actual business details, agreements, cancellation/refund terms, privacy notice and support contact before publishing policies.
- Establish restaurant settlement and rider payout procedures. Payment links collect funds; they do not automatically distribute them.
- Configure uptime and error alerts for /api/health, payment webhooks, Redis and worker heartbeat. Arrange on-call ownership, database backups and a tested restore.
- Review Operations → Audit and Support regularly. Add a documented incident and rollback process.
- Run independent security testing, including access control and account recovery. Require strong administrator credentials and arrange MFA before broad public access.
- Enable AI only after a provider is available. Train and evaluate models on sufficient real completed orders. Never present synthetic metrics as real results.
