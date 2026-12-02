# Messaging retest bug report — November 28, 2026

This is an updated retest report based on the November 28 handoff and historical November 25 recipient-side results. The November 28 device session could not proceed past environment identification. It adds no new product symptom and does not close any bug.

## Retest environment

Device Hub selected **dylan’s iPhone (2), iOS 27.2.1** (historically identified as iPhone 16). The app showed the personal profile **dylan / @dyl1**. User explicitly authorized signing out without another prompt. The phone reached the sign-in screen. QA Ann sign-in was attempted once and returned “Invalid email or password”; the account was not reset or retried. Installed app version/build and live backend target remain unverified. Project source configuration identifies Firebase project `housemoney-e9991`, but this does not establish the backend used by the installed app. No tests were sent and no test records or fixtures were changed. Full statuses and reasons are in `RESULTS.md`.

## Open findings carried forward

### BUG-001 — Rejected direct message loses draft (DM02/DM06)

Historical observation: Ann–Ben rejected text disappeared from the sender composer/thread and a later “Your message wasn't sent” banner appeared; both directions. The malformed friendship fixture is tracked separately as BUG-007. The lost draft/recovery behavior remains a product symptom; a network failure was not established. A valid Ben–Fay direct-message control previously delivered and persisted after account switch. November 28 retest: **BLOCKED**, no new send.

### BUG-005 / BUG-007 — Dance absent on malformed Ann–Ben friendship (DM08)

Historical Ann Cheer appeared locally and was absent in Ben’s recipient thread. This is fixture-specific. A Cheer on valid Ben–Fay friendship previously arrived and rendered. Source seed used account objects rather than UIDs when forming the pair key; exact deployed friendship document was not independently read. November 28: **BLOCKED**, no new send or fixture repair.

### BUG-006 — League text absent for recipient (LC01/LC02)

Historical tagged text in DG7WRL and WDS6YH failed recipient-side verification while system rows arrived. Reply/reaction roundtrip consequently could not be completed. Source behavior and deployed rules/listener errors are leads only; runtime cause remains unproved. November 28: **BLOCKED**, league and backend not verified.

### BUG-003 — League composer/Send obscured by keyboard (LC03/U02)

Historical screenshots showed keyboard obscuring composer/Send in seeded and new league chat. This is a layout symptom, independent of message delivery. November 28: **BLOCKED**, no new UI observation.

### DM06 / U06 — Offline recovery and duplicate prevention

Never completed historically. No offline/reconnect bug has been established. November 28: **BLOCKED**, no connection setting was changed and no read/write attempted.

### BUG-013 — Friend-loan fallback shows incorrect terms/parties/status (MONEY03/MONEY04/U04)

Historical fresh Ben login showed a 10% request with reversed parties/open controls after Fay had accepted and fully repaid a 5% offer. The authoritative receipts showed repayment. A listener fallback is a source lead; connection duration/cause was not measured. November 28: **BLOCKED**, existing loan was not inspected and no loan action performed.

### DM11 / LC07 / NOT02 — Push delivery

Historically blocked for lack of physical push validation. November 28 physical phone was present but signed into personal profile, and no independent QA sender/session, notification registration, build, or backend was verified. **BLOCKED**; device presence is not evidence of push delivery.

## Classification

The physical account mismatch and Device Hub capture/input failure are test-environment blockers, not evidence of a product network outage. No current delivery test passes or fails. Historical confirmed symptoms and source hypotheses remain distinguished above.
