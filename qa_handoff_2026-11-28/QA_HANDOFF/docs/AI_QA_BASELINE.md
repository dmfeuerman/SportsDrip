# QA preparation baseline — 2026-11-25

Automated backend suite: **303 passed, 0 failed, 0 skipped**, exit code 0. Command: `cd functions && npm test`. Duration reported by Node: 7.31 seconds. Full output: `qa-runs/2026-11-25-preparation/backend-tests.log`.

Original baseline: 209 tests; 208 passed, one referral expectation failed. Updated its expected starting balance to use the existing configured `STARTING_BALANCE`, without changing application configuration. Added 86 unauthenticated-callable contract checks and eight friendship lifecycle cases. A legacy public username-availability lookup is intentionally exempt from authentication contracts; it is no longer a deployed callable.

These tests use a fake Firestore database. They do not establish live app delivery, real Firestore rule enforcement, true transaction contention, or device behavior.

Device test status: NOT RUN beyond preliminary observations. Device Hub displayed the iPhone 18 Pro simulator on iOS 27.0; latest observed state was the login screen. No message has been recipient-verified during this preparation.

Apple/Google sign-in: BLOCKED by known unavailable provider integration, per user. Live Activities: exports currently disabled pending Apple/APNs configuration. Purchases and physical-device pushes require their own environment.

Use `AI_QA_SUITE.md` as the reusable instructions after fixes. Record each case independently and preserve failure history. A full feature-level QA result is still outstanding.
