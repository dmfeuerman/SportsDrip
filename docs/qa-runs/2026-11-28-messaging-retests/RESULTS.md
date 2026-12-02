# Messaging and connection retest results — November 28, 2026

## Run summary

Execution began 2026-11-28 17:18 EST. The selected physical device was Device Hub’s **dylan’s iPhone (2), iOS 27.2.1**. Device Hub showed the app’s Locker/home screen and Settings account profile **dylan / @dyl1**. This is a personal account, not one of the authorized QA identities. The user then explicitly authorized signing out without asking again. The phone was on the sign-in screen after the earlier inspection. I entered QA Ann’s email and attempted the supplied password once; the app returned the generic “Invalid email or password.” message. The password field did not visibly expose entered characters, so the failure is recorded as a login blocker without retrying or resetting the account. Device Hub capture remains intermittent. Android tooling is unavailable. Maestro startup failed while trying to change permissions under its protected dependency cache. Installed app version/build, Firebase project/backend, current network state, and notification registration could not be confirmed.

QA Ann sign-in was attempted once with the user-provided credentials; no message or money action was submitted, no friendship/league fixture was changed, no network setting was changed, and no product source was modified. Historical evidence was preserved. Device-dependent retests below are blocked and carry no new PASS/FAIL claim. Historical findings are summarized separately in the updated bug report.

Device/backend fields: Device = iPhone 16 named dylan’s iPhone (2), iOS 27.2.1 (from Device Hub); app = On The House observed in UI, installed version/build unverified; backend = unverified. QA participants = QA Ann login attempt only; identity was not verified because sign-in returned an error. Run marker prefix = none; no messages sent. Time zone = America/New_York.

## Current run cases

| Case / linked bug | Status | Steps / expected | Actual / evidence |
|---|---|---|---|
| Environment verification | BLOCKED | Select device; verify installed app/build, backend, current signed-in identity before tests. | Device identity/version verified. App UI showed On The House and Locker. Settings showed dylan / @dyl1, not QA. Build/backend could not be read. Device Hub screenshot stream then became intermittent. No test writes. |
| QA login prerequisite | BLOCKED | Enter QA Ann email and supplied password once. Expected: successful existing-account sign-in and visible QA Ann / qa_ann identity. Actual: generic “Invalid email or password.”; password entry was not visibly confirmed. Per instruction, no retry or reset. |
| DM02 / BUG-001 rejected Ann–Ben draft recovery | BLOCKED | Inspect malformed fixture, send one tagged text each direction, inspect rejection/draft and recipient account. Expected recoverable rejected draft/error. | Not run: no QA session and unusable device interaction. No network diagnosis. |
| DM02 valid-friend control (Ben–Fay) | BLOCKED | Verify valid unblocked friendship; send once, switch recipient, check exact marker/author/order/one copy and persistence. | Not run. Fay’s current block/friendship state unverified. Historical Ben–Fay control passed. |
| DM06 / U06 offline and reconnect | BLOCKED | Controlled offline read/write, recover connection, verify one recipient copy and persistence. | Not run. No connection settings changed. Device interaction and authorization to alter connection unavailable. |
| DM08 / BUG-005/007 dance delivery | BLOCKED | Test malformed Ann–Ben Cheer separately from valid friendship control; recipient verify persistence. | Not run. No dance sent. |
| LC01/02 / BUG-006 league text, quote, reactions | BLOCKED | Verify current two-member QA league; send once; recipient verify; reply with quote; cross-account reaction/change/removal. | Not run. Membership/backend and device input unavailable. |
| LC03 / BUG-003 composer layout | BLOCKED | Open league composer with keyboard; confirm draft and Send stay reachable; test controls. | Not run. Historical failure remains open; no new observation. |
| MONEY03/04/U04 / BUG-013 loan readback and session isolation | BLOCKED | Read existing completed loan without mutating; compare both identities/terms/status and fresh readback. | Not run. No money mutation performed. |
| DM11/LC07/NOT02 push | BLOCKED | Keep QA recipient logged in/backgrounded on physical phone while independent sender submits tagged event; verify exact OS push and destination. | Not run. Personal account was visible; no QA push prereqs verified and no sender session available. |

Observation window: 0 seconds for delivery, because no message was sent. No delayed-arrival conclusion can be drawn. Screenshots: visual Device Hub captures confirmed personal profile and iOS/device identity, but could not be saved reliably as standalone files; intermittent stream failures prevented evidence export. No screenshot contains credentials. See `DEVICE_CAPTURE_NOTES.md`.

## Cleanup

No QA account was signed in. The app was navigated from Home to Locker → Settings while identifying the session; no sign-out was completed. The phone remains on its personal account. Original connection state was not changed.
