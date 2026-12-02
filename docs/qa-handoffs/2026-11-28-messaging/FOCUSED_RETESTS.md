# Focused connection and message-delivery reruns

All statuses below are historical. This package creates no new execution evidence. First follow START_HERE.md and confirm the QA identities, device/build/backend, valid friendship, and current league membership. Use a unique run prefix, timestamp every action, capture sender and recipient observations, and use a bounded observation window (for example 30 seconds) before classifying non-arrival. Record later arrivals separately. No sender-only PASS.

## R1 — Rejected DM and lost draft (BUG-001; DM02/DM06)

Historical: Ann–Ben text failed in both directions and the draft disappeared. DM02 later passed on valid Ben–Fay; offline DM06 remains unrun.

1. Inspect the original Ann–Ben QA fixture without repairing it. Confirm both UI friend rows, and record whether canonical friendship is known or only inferred.
2. Ann → Home → Chat → QA Ben. Type `QA-<run>-REJECT-A1 hello from Ann`; capture the draft.
3. Tap Send once. Record bubble/pending/error/draft behavior; navigate away and back, checking for the historical “Your message wasn't sent” banner.
4. Switch to Ben, verify Ben identity and Ann thread; check exact A1 once, absent, or duplicated. Capture evidence.
5. Reverse with `QA-<run>-REJECT-B1`; switch back to Ann and check.
6. Repeat ordinary successful sending on a verified valid unblocked friendship (Ben–Fay or new QA pair).

Expected: valid pair delivers once; a rejected write preserves the draft or a recoverable failed row and clear error. An intentionally invalid fixture may correctly reject sending; losing the text remains the recovery defect. Do not call a rules/fixture rejection a network outage. If the fixture has already been repaired, record the original rejection path as unavailable rather than inventing a failure.

## R2 — Missing DM dance (BUG-005/007; DM08)

1. On the original Ann–Ben fixture, Ann opens Ben → + → Send dance move → owned Cheer → Send once.
2. Record sender row, timestamp and any error. Leave/reopen.
3. Switch to Ben → Ann thread; verify sender, dance row, rendered inline animation and persistence after reopening.
4. Repeat on the valid unblocked control friendship; switch to the recipient and verify again.
5. On an authorized safe retry path, verify retry of one operation produces one row; distinguish a deliberate second send, which should create its own row. Verify an unowned move cannot be sent.

Expected: persisted recipient-visible dance, or explicit recoverable failure. Historical control Cheer arrived, so do not generalize the malformed-fixture result. Animation, unowned and retry branches were not fully completed.

## R3 — League text, reply and reaction delivery (BUG-006; LC01/LC02)

1. Use a current QA league with two confirmed members and valid accessible chat. Historical fixtures: DG7WRL (Ben/Ann) and WDS6YH (Ben/Fay). Record membership and league status; create a fresh QA league through UI only if needed and authorized.
2. Member A opens league Chat, types `QA-<run>-LEAGUE-A1`, captures draft, submits once. Use visible in-app Send if available; document keyboard Enter workaround separately.
3. Record pending/error/sent state; change tabs, reopen chat and check persistence.
4. Switch to B; confirm B identity and same league ID. Check exact A1 once, author, time, order and unread/preview. Compare direct league Chat and global League Chats if both exist.
5. B replies to A1 with `QA-<run>-LEAGUE-B1`; switch A and verify exact reply and original quote. If A1 never arrives, mark reply branch BLOCKED, not passed.
6. B reacts to A1; A observes one reaction. B changes/removes it; A verifies convergence after account switch/reopen. If there is no delivered text to react to, mark LC02 BLOCKED.
7. Separately compare existing membership/bet/loan system cards with free text. Arrival of system rows does not pass text delivery.
8. If available, collect redacted runtime write acknowledgments/listener errors, permissions and network state. Never infer backend acceptance from local optimistic rendering.

Expected: both markers persist once for both members, correct quote and reaction state. Original A1/B1 were absent across accounts; WDS6YH Fay text cleared and was absent on reopen and Ben. Exact backend/root cause was not established.

## R4 — League composer and input boundaries (BUG-003; LC03/U02)

1. In the same league tap composer; type a unique marker and screenshot with keyboard open.
2. Verify typed text, latest row and Send stay visible/reachable above keyboard. Exercise dismissal and reopening.
3. Check whitespace-only send is disabled/no row. Send multiline + emoji; verify exact content on B after account switch.
4. Inspect current source's maximum length; test boundary and over-limit input. Verify safe bounded input and exact intended recipient content.
5. Record in-app Send and keyboard-submit behavior separately; do not equate cleared input with committed delivery.

Expected: usable keyboard layout and correct once-only delivery. Historical keyboard failure is independent of network; full input variants remain incomplete if delivery fails.

## R5 — Controlled offline/reconnect, reads, retry and duplication (DM06/U06)

Historical: NOT RUN. No offline network bug has yet been established.

1. Use a valid unblocked QA friendship. Establish online control delivery with a unique marker; verify on recipient.
2. Record device network conditions and use an authorized reversible connection-control method. On a user's live phone, obtain any required setting-change authorization; do not disable their network silently. If unavailable, mark BLOCKED with the exact reason.
3. While actually offline, reopen a known thread/read; record cached versus loading/error state. Compose `QA-<run>-OFFLINE-A1` and tap Send once.
4. Capture pending/error state and retained draft/failed row. Leave/reopen without resending.
5. Restore the original connection state. Observe whether the queued write commits automatically or an explicit retry is required. Check the other account before retrying any unknown-status send.
6. Use retry only when safely indicated. Switch recipient; verify exactly one A1 with correct text/sender; reopen/restart through allowed controls and verify persistence.
7. Separately test a rapid double-tap on a new tagged message; record how many distinct submissions the UI accepted and whether unintended duplicates appeared.
8. Repeat the read/write recovery check in league chat with a different marker if membership and text delivery work. Do not repeat credit/loan mutations to manufacture a retry.
9. Restore original connection settings and record cleanup.

Expected: honest recoverable pending/error state; no lost draft or unintended duplicate; eventual recipient-visible delivery after recovery. Track DM and league outcomes separately. Never mark a connection change successful without observing its actual effect.

## R6 — Incorrect friend-loan readback / listener fallback (BUG-013; MONEY03/MONEY04/U04)

1. Read the existing tagged fully repaid Ben→Fay 100-credit 5% offer if still identifiable; record authoritative card/caption/receipts and balances on Fay. Do not accept, withdraw or repay a completed loan again.
2. Switch to Ben → Fay DM. Capture the original card immediately after opening and again after a bounded live-data wait, recording elapsed time and loading/error indicators.
3. Compare 5%/105 repayment, lender Ben, borrower Fay, paid status, and available actions with the unchanged caption and repayment receipts.
4. Reopen the thread/restart through allowed controls. Repeat readback on Fay. Record listener/network errors if available without exposing secrets.
5. If old fixture is inaccessible, use a new tagged virtual-credit offer through normal UI only, with both QA identities verified. Record balances, accept once, partially then fully repay; verify both accounts and fresh-login readback. Do not replay old mutation scripts.
6. Related MONEY04 regression: tagged request → other QA account counteroffers → borrower sees/accepts exact new terms once → both cards and balances agree; denial/cancel transfers nothing. Record remaining branches separately.

Expected: authoritative terms and paid state, or honest loading/error UI. Historical Ben fallback showed 10%, reversed parties and proposal controls despite correct repayments. Connection cause and persistence duration were not measured; do not label a fabricated fallback as actual debt.

## R7 — Physical DM/league push and notification delivery (DM11/LC07/NOT02)

Historical: BLOCKED because a physical push-capable recipient was not tested. Connected phone now makes investigation possible but does not prove push configuration.

1. Confirm physical recipient device, QA identity, notification permission, push registration/environment and actual backend; record device/build. Use an independent authorized sender session/device so B remains logged in and backgrounded. If only one physical login is available, document the limitation; signing B out cannot verify a B push.
2. With B backgrounded, A sends unique DM marker. Capture one notification with exact sender/preview; tap and verify the correct QA thread and marker.
3. Repeat separately for league text: correct league, sender, preview and tap destination. Verify active-thread suppression and unread clearing when foregrounded.
4. NOT02: test friend request, acceptance, reaction, credit received, loan and settled-bet notifications separately using safe tagged QA fixtures/eligible actions; verify no duplicates and exact destination. Do not force live game results or use real-money actions.
5. Separate in-app Activity inbox updates from actual OS push delivery. Record suppressed notifications/settings and missing prerequisites as BLOCKED, not network failure.

Expected: one relevant push per eligible event, correct identity/content/destination, intended foreground suppression. All variants need their own evidence; physical device presence alone is not PASS.

## R8 — Normal control, dependencies and authorization diagnostics

Run DM01 then DM02/03/04/05/08 on an unblocked UI-created friendship. Historical Ben–Fay passed text/reply/reaction/input delivery and one Cheer; rerun after fixes to distinguish normal paths from invalid fixtures. See RELATED_SUITE_CASES.md for full original steps.

- DM10: historical Fay blocked Ben; complete denied sends/requests in both directions then unblock/re-friend only within authorized QA setup. Expected denial while blocked is not network failure.
- ACC07/DM07: switch to third QA C; private A–B content must not leak. Record thread isolation separately from blank network-loaded states.
- LC04/05/06: league dance, shared loan card and system row delivery are independent controls. Historical system and loan cards arrived; do not mark these failed only because text did not.
- SEC02: if permissions are suspected, run actual Auth/Firestore client-rule tests in isolated emulators with A/B/C participants and outsider. Fake/admin tests are insufficient. Historical isolated-rule setup was BLOCKED, not a confirmed deployed outage. Do not modify deployed rules to obtain a pass.

Keep the full-suite historical status ledger unchanged; create a new dated result per subtest. Record PASS/FAIL/BLOCKED/NOT RUN, exact steps and observations, old bug link, source lead versus proved runtime cause, device/build/backend, QA participants, network state, timing, screenshots, and cleanup. Continue independent tests when one is blocked.
