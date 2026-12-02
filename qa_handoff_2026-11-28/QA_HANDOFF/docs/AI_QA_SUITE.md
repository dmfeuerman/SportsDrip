# SportDrip — executable AI QA handoff

Version: 1.0 · Prepared: 2026-11-25 · Owner: Dylan

## Instructions to the AI running this file

The user wants comprehensive regression QA of SportDrip using its source code and the iPhone simulator in Device Hub. Execute the steps below; do not merely review this document. Read current source before running each area because labels and behavior may change after fixes. This file is a reusable specification, not a claim that every case has passed.

1. Read this whole file and repository instructions. Preserve unrelated edits; the workspace already has substantial work in progress. Do not reset, clean, deploy, migrate, or reseed existing accounts as a routine setup step.
2. Record the commit, dirty working-tree status, app version/build, backend environment, device/OS, date and timezone. Confirm which backend the installed app uses. Never print private keys, tokens, or service-account contents.
3. Run the automated tests and save complete output. Distinguish local fake-Firestore tests from actual emulator/security-rule tests and installed-app tests.
4. Use computer-control tools to operate Device Hub. Take a fresh UI observation after each action group. Do not infer delivery from an optimistic bubble or a successful API call.
5. Execute each case below. Record PASS, FAIL, BLOCKED, NOT RUN, or NOT APPLICABLE with evidence. Do not treat an absent error as proof a screen loaded. Verify named content and resulting state.
6. On failure, record steps, input, expected/actual behavior, account, screenshot/evidence, and relevant source. Continue independent cases. Do not silently mark blocked or skipped cases as passes.
7. This is QA, not an automatic bug-fixing assignment. Preserve failures in the report; change application behavior only if the user also requests fixes. Add regression tests when appropriate.
8. After fixes, rerun every previously failed case, its related cases, and the full backend suite. Keep old evidence and add new results. A claim of comprehensive success requires every applicable case to have current evidence.
9. If a prerequisite cannot be supplied, report the precise blocker. Never simulate an external purchase, push, settlement, or recipient observation and call it a live-device pass.

## User authorization and known exclusions

- The user explicitly permits signing out, signing back in, creating fictional test accounts, and messaging between QA accounts. Email and phone verification are currently absent; fictional QA addresses/details may be used.
- Prefer the existing QA accounts below. Use only QA recipients for messages, requests, loans, gifts, reactions, and invitations. Do not contact real players.
- Apple and Google login are known unavailable, per the user. Mark them BLOCKED — provider integration unavailable; do not spend time trying to repair them during this run.
- Honor action-specific computer-control confirmation requirements. In particular, accepting legal terms, irreversible account deletion, and real purchases require the appropriate user action/confirmation. Existing test accounts avoid unnecessary signup barriers.
- The sign-in screen explicitly says credits have no cash value and there are no cash prizes. Verify the environment remains test-only before exercising credit operations. Never make a real-money purchase.
- Do not use `scripts/seed-qa.mjs --reset`: it deletes QA records and dev-tagged shared data. Do not use `--cash` on the user's real account.

## Test cast and fixtures

Existing seeded logins: `qa1@sportdrip.test` through `qa6@sportdrip.test`; test-only password: `<SUPPLY_EXISTING_QA_PASSWORD_LOCALLY>`.

| Alias | Account | Handle | Intended role |
|---|---|---|---|
| A | qa1@sportdrip.test | qa_ann | Sender / primary QA player |
| B | qa2@sportdrip.test | qa_ben | Recipient / response player |
| C | qa3@sportdrip.test | qa_cat | Third participant / isolation check |
| D | qa4@sportdrip.test | qa_dev | Pending request fixture |
| E | qa5@sportdrip.test | qa_eve | League member, initially nonfriend |
| F | qa6@sportdrip.test | qa_fay | Stranger / search fixture |

Verify actual friendship/membership state first: earlier QA may have changed it. Do not assume the seed is pristine. Use a unique run marker `QA-YYYYMMDD-HHMM` in every message and created league. If new accounts are necessary, use unique `qa_<run>_a` / `_b` handles and `qa-<run>-a@sportdrip.test` addresses. Keep test credentials out of screenshots and reports. Obtain any required terms approval before completing new signup.

Known fixture league: **QA Bankroll basic**. Find other seeded leagues by name and mode; record their IDs. Existing fixtures may be locked or ended. Create a run-specific QA league through the normal UI when an editable, unstarted fixture is needed. Do not bypass roster locks by editing backend data during a device test.

## Commands and source map

From repository root:

```sh
cd functions
npm test
```

This compiles the test sources and runs Node's test runner serially against an in-memory Firestore replacement. It does NOT prove deployed Firestore rules, authentication-provider integration, real delivery, concurrency/retry behavior under actual Firestore, or push delivery.

Existing device flows: `artifacts/mobile/.maestro/`. These cover login, tab navigation, league text, dance moves, loan requests, friend search, player profile, and DM dance moves. They are supplementary: the current text flow only checks sender-side visibility. For an automated-device run use the repository's installed Maestro and an authorized simulator, capturing its report; never claim these flows ran merely because the files exist.

Primary source: `artifacts/mobile/app/`, `components/`, `context/`, `hooks/`, `lib/`; backend: `functions/src/callable/`, `scheduled/`, `triggers/`, `lib/`; authorization: `firestore.rules`. Cross-check `functions/src/index.ts` to distinguish deployed actions from legacy/on-device replacements.

Existing tests: `functions/test/*.test.ts`. Added during this work: `authContracts.test.ts` and `friendLifecycle.test.ts`. The referral regression expectation in `progression.test.ts` now uses configured `STARTING_BALANCE`; the application currently intentionally uses a temporary QA balance of 10,000,000. Do not replace that product configuration just to satisfy an old 10,000-credit test.

## Universal checks — apply to each applicable screen

U01. Open the screen by its normal entry point; verify title, data, loading completion, and back/close destination.
U02. Scroll to the bottom; verify controls remain reachable, text is legible, and the home indicator/notch/keyboard do not cover content.
U03. Check empty, populated, and error states when fixtures allow. Verify recovery works, not just error display.
U04. Reopen the screen and restart the app; verify persisted state rather than stale local optimistic state.
U05. Repeat on a small supported phone and light/dark appearances when available. Mark untested configurations NOT RUN.
U06. In a controlled offline test, try a read and a write; verify clear pending/error behavior and no duplicate after reconnect. Record whether the action was committed.
U07. Check accessible names, selected state, disabled controls, keyboard dismissal, multiline input, and dynamic text where supported.

## Account and onboarding

ACC01 — Existing sign-in: launch app → sign in as A with email/password → verify QA Ann identity, handle, and balance. Restart app → verify session persists.
ACC02 — Invalid credentials: sign out → enter a wrong password for A → submit → verify friendly error and no authenticated content → correct password → verify recovery.
ACC03 — Validation: enter empty/malformed email and empty password → submit → verify rejection without crash. Never repeatedly attempt random real addresses.
ACC04 — New signup, if required/approved: choose unique QA identity → try mismatched passwords, under-18 age, duplicate handle, missing required fields → verify each is rejected → complete valid signup → verify exactly one profile, starter inventory, correct configured initial balance, and no duplicated welcome rewards after restart.
ACC05 — Tutorial: open fresh-account starter kit → advance every step, verify destination/highlight → finish → reopen/restart → verify completion persists. In a separate fixture, skip → verify no overlay traps or blocked navigation.
ACC06 — Tutorial gift: claim once → record balance change → retry/reopen → verify no duplicate grant. Use local backend tests for retry/edge cases if fixture is already claimed.
ACC07 — Session isolation: A → sign out → B → verify B profile, balances, inventory, messages, notifications, and league list; no A-only content flashes or remains → sign back into A → verify A data restored.
ACC08 — Referral: use a fresh eligible QA account and A's valid code → verify both rewards and friendship once; reject invalid/self codes; retry does not pay twice. Requires approved signup or local backend test.
ACC09 — Account deletion: validate blockers and deletion semantics in isolated backend/emulator tests. Device deletion is BLOCKED until irreversible action approval and a disposable named account are available.
ACC10 — Apple/Google: BLOCKED by known unavailable integration; rerun only after user reports it fixed.

## Two-account direct messaging — mandatory end-to-end protocol

DM01 — Friendship prerequisite
1. Sign in as A; open Messages/Friends; verify B is a friend. If not, send a request to B.
2. Sign out; sign in as B; verify the exact incoming request and sender; accept.
3. Sign back into A; verify acceptance and B appears. Verify no duplicate request/friend row.
Expected: symmetric friendship visible under both accounts.

DM02 — Actual delivery and persistence
1. Sign in as A; open Home → Chat/Messages → QA Ben. Record thread identity and current last message.
2. Enter `QA-<run>-DM-A1 hello from Ann` in `iMessage…`; tap **Send message** once.
3. Verify exact text appears once, composer clears, keyboard does not hide the latest message. This is sender-only evidence so far.
4. Leave the thread; sign out using Locker → Settings → Sign Out → confirm. Sign in as B.
5. Open Messages. Record unread badge and thread preview before opening A's thread.
6. Open QA Ann; verify exact A1 text, Ann identity, sensible time/order, and exactly one copy. Scroll if necessary.
7. Leave/reopen; restart the app if possible. Verify A1 still exists.
Expected: recipient-observed delivery and persistence; no pass based on step 3 alone.

DM03 — Reply round trip
1. As B, open A1's message actions → Reply. Verify the composer quotes A1.
2. Send `QA-<run>-DM-B1 reply from Ben`; verify quote points to A1 and composer clears.
3. Sign out B → sign in A → open B thread → verify B1 and exact quote, correct author, and one copy.
4. Restart/reopen → verify both messages persist in chronological order.
Expected: both participants see the same conversation and reply relationship.

DM04 — Reactions
1. As A react 🔥 to B1; verify one reaction and selected state.
2. Switch to B; verify A's reaction on B1.
3. Switch to A; change to 😂; verify old reaction removed, new count is one; tap again to remove.
4. Switch to B; verify final removal. Repeat with other supported emojis when practical.
Expected: each player has at most one active reaction per message; shared state converges.

DM05 — Input boundaries: send whitespace-only text → verify disabled/no message; test multiline text and emoji → verify exact content on B; test 500-character limit and over-limit typing → verify bounded input, no truncation surprise/crash. Record actual boundary behavior against current source.
DM06 — Retry/reconnect: offline during a marked send → record pending/error state → reconnect → verify one persisted message at B; rapid double tap → verify no unintended duplicate. Do not resend blindly while status is unknown.
DM07 — Thread isolation: sign in C → verify A↔B private messages are absent and cannot be accessed via a copied thread link. Local authorization tests must separately verify read/write denial under real Firestore rules.
DM08 — Dance move: A → B → + → owned/free move → send → B observes correct sender and inline looping avatar animation → reopen → persists. Unowned move cannot be sent. Retry same operation creates one row; a deliberate second send creates a separate row.
DM09 — Context controls: tap and long-press incoming/outgoing messages → verify Reply/React and appropriate Report availability; cancel each sheet → returns to same thread without losing typed draft. Submit reports only on tagged QA content.
DM10 — Block: using disposable friendship, A blocks B → verify friend removal, hidden messages, and denied sends/requests both directions → unblock via Settings → verify re-friending works. Verify whether old history reappears according to current design.
DM11 — Push: with B on a real push-capable device and app backgrounded, A sends a unique message → verify one push, correct sender/preview, tap opens correct thread. Simulator-only observation cannot pass physical-device push.

## Friends and player profiles

FR01 — Search known `qa_fay` → loading state then correct result, no premature “No one by that name”; search a unique nonexistent handle → stable empty state; clear search → restores list.
FR02 — Send request → recipient sees one request; resend → no duplicate; recipient declines → no friendship; sender can request again.
FR03 — Crossed requests A→B then B→A → exactly one friendship, no double-pending dead end.
FR04 — Attempt self-request and unknown target → rejected with no stray request. Third account cannot accept another recipient's request.
FR05 — Remove QA friend → both lists update; re-add → one shared friendship, no stale request state.
FR06 — Open friend, pending requester, league-only member, and stranger profiles → correct identity/avatar and appropriate Friend/Accept/Add controls. Current outfit changes appear after refresh/account switch.
FR07 — Friends pagination/list refresh → no duplicates, missing rows, or real-player notifications from QA actions.

## Home and engagement

HOME01 — Verify balance, handle, level, streak, and featured game match profile/levels; refresh and restart retain correct state.
HOME02 — Daily pick → choose eligible game/side → verify saved selection; duplicate prevented; resolve deterministic win/loss fixtures locally and verify streak/reward logic.
HOME03 — Flash pick → verify open/closed window, countdown, duplicate prevention, settlement, and no invented odds for unpriced games.
HOME04 — Weekly quests → verify progress before/after qualifying action; claim completed reward → one payment; incomplete/duplicate claim rejected.
HOME05 — Prize vault → start each tier → verify waiting state; early claim rejected; ready claim pays documented reward once; reset/double supported path verified with controlled fixtures. Record balances before/after.
HOME06 — Reward video / win-back → verify eligibility, cooldown/cap, cancel/failure grants nothing, valid completion grants once; callback retry cannot double-pay. Real ad completion requires the configured test-ad environment.
HOME07 — Crew feed → open QA activity → correct destination; react/reply → correct item; paginate/refresh → no duplicates.
HOME08 — XP challenge, next-action, weekly recap, and streak cards → correct copy/counts/destinations, including complete and empty states.

## Games, bets, and settlement

BET01 — Games board: open each sport and date/filter; verify upcoming/live/final states, team identity, score, and odds; ads loading does not jump scroll position.
BET02 — Open game details/quick view → verify same game, kickoff, markets, insights, and back destination. Missing/stale odds show unavailable state, not fabricated prices.
BET03 — In test-credit environment, record balance → straight bet on future game → verify one debit, one open bet, correct odds/stake/potential payout; restart confirms persistence.
BET04 — Validation: zero, negative, decimal where disallowed, excessive/over-balance stake, missing side, locked game, stale odds → clear rejection, no balance or bet mutation.
BET05 — Cancel before kickoff → one refund, canceled state; cancel again → no duplicate refund; after kickoff → rejected.
BET06 — Free bet → fixed eligible stake uses free allowance, preserves regular balance correctly, duplicate/day gate enforced; verify winning payout behavior from source/tests.
BET07 — Slip parlay → 2+ distinct valid legs → combined price/cap correct → one debit; remove/add leg updates quote; invalid/duplicate/locked legs rejected; early cancellation refunds once.
BET08 — Group parlay → A creates → B adds/rides → verify shared participants and debits; owner locks; outsider/late action denied; settlement points out losing leg and pays exactly once.
BET09 — Deterministic local/emulator win/loss/push/cancel/postpone fixtures → correct payout, stats, ledger, notification, and retry idempotency; repeat settlement is a no-op. Never alter a real sporting event to force this.
BET10 — Bets open/settled filters and breakdown → accurate totals/status and wallet; comments/replies persist; moderation rejects prohibited text without displaying it to others.
BET11 — Streak wager → eligible placement, target success, missed-day loss, same-day repair, duplicate prevention; use clock-controlled tests for time cases.

## League lifecycle and modes

LG01 — Create a tagged league for each mode: Bankroll, H2H, Pick'em, Survivor, Bracket. Verify saved rules, correct controls, invite code, and creator membership. Use supported modes from current source.
LG02 — Exercise cadence weekly/twice-weekly/daily and Bankroll-with-matchups; verify period boundaries and records using clock-controlled backend tests.
LG03 — Exercise durations 1 Month, 6 Weeks, 2 Months, 3 Months, Full Season; full-season single-sport enforcement. Starting tokens 10k/50k/100k/250k/500k; buy-ins 0/1k/2.5k/5k/10k; prize splits winner/top2/top3. Verify persisted values and pot conservation, using parameterized backend tests for combinations rather than silently skipping them.
LG04 — A shares code → B joins through code → C joins through `sportdrip://join/CODE` → verify shared membership and one buy-in debit each; invalid code, locked roster, duplicate join, and rejoin after leaving are rejected appropriately.
LG05 — Scheduled start ≥1 day out → verify countdown, pre-start join and cancellation if nobody else joins; clock-controlled test needed for future transition.
LG06 — Standings/Matchups/Locks → verify rank, net worth, W/L/T, token balance, member avatar and current-period data. League-switch chips change all related content together.
LG07 — Place league bet → verify league-wallet debit only, chat card and standings updates; lock/hidden selection reveal at kickoff; invalid/late/repeated operations rejected.
LG08 — Pick'em: one valid pick/period, scoring and ties. Survivor: repeat team disallowed; loss/missed week eliminates. Bracket: valid submission, lock cutoff, points and settlement. Use deterministic game fixtures for outcomes.
LG09 — Commissioner changes allowed rules before lock → B sees change; B cannot edit; rules lock after first bet; audit trail identifies actor/action.
LG10 — Leave league → verify balances/buy-in policy and removal; rejoin lock enforced. Test creator/last-member restrictions from source before committing.
LG11 — End vote → one vote/member, majority required, creator alone cannot cash out; ending awards correct split/rounding, handles ties, creates recap/wrapped and no duplicate payout.
LG12 — Side offer → A posts → B sees and accepts → verify both wallets and chat; cancel unaccepted offer refunds once; third-party cancel and late/double acceptance rejected; expire by controlled clock.

## League chat — recipient verification required

LC01 — A enters QA league chat → sends `QA-<run>-LEAGUE-A1` → switch B → same league chat → verify exact text/sender/order once → B replies → switch A → verify quote and reply persisted.
LC02 — B reacts to A1 → A sees count → B switches/removes → A sees updated state. Third account outside league cannot read/write/react.
LC03 — Multiline, emoji, whitespace and maximum length → correct recipient content and safe input; keyboard never covers composer/send.
LC04 — + → send dance move → B sees correct looping avatar; older rows fall back sensibly; close preview returns to same scroll location.
LC05 — + → loan request → B sees card with correct borrower/terms; action updates shared card and wallets once; outsider cannot fund/action.
LC06 — System/bet/pick messages → readable and link to correct record; hidden picks remain hidden until designated time.
LC07 — Background push to physical B device → correct league/sender and tap destination; active-thread suppression and unread clearing behave correctly.

## Credit transfers, gifts, and loans

MONEY01 — A sends eligible QA B 100 credits → record both balances → B observes transfer card/notification → switch A confirms persisted debit; repeat operation key cannot pay twice.
MONEY02 — Reject self/nonfriend/blocked targets, invalid amount, insufficient funds, under-level/new account, per-send limit and daily cap; verify neither wallet changes on rejection.
MONEY03 — Offer friend loan → B accepts → correct principal transfer and fixed interest owed; retry acceptance no duplicate → repay partially/full → both balances, remaining debt and card converge.
MONEY04 — Request friend loan → B counteroffers → A accepts terms → correct shared state; decline/cancel and unauthorized actions do not transfer funds.
MONEY05 — League bank loan enabled/disabled, rates 0.5–50%, intervals 1–168h, cooldown and borrowing cap → verify actual current flat-fee policy; elapsed time alone must not compound debt if source remains flat-fee.
MONEY06 — League peer loan request/fund/counter/repay → verify terms, debit/credit, liability/asset net worth, idempotency, and unauthorized actors denied.
MONEY07 — Stimulus/reset → eligibility and voting/cooldown rules enforced; one grant; no repeated balance farming.
MONEY08 — Gift owned/eligible item to QA friend → B sees correct inventory and notification; sender charged exactly once; invalid recipient/item, age/level gates and duplicate operation handled.

## Locker, character, store

AV01 — Customize body/skin/hair → save → home, locker, player card, chat and league row show same appearance; restart persists; cancel edit preserves prior appearance.
AV02 — Equip/unequip each supported slot → correct visual attachment and ownership; conflicts/locked punishment items handled; avatar never disappears or crashes when reopening rapidly.
AV03 — Shop catalog, categories, prices, availability and rotation → correct empty/loading states; item preview → purchase with test credits → one debit and owned item; owned/unaffordable/retired/unlisted items cannot charge.
AV04 — Moves: preview each owned/free dance; save 1–4 unique loadout moves in order → home dance uses selected moves; locked/unowned/duplicate/excess loadout denied.
AV05 — Background preview/buy/equip → correct level/ownership gate; one debit; persisted across surfaces/restart.
AV06 — Checkout screen → product/price/cancel/error states; sandbox purchase/restore only with approved sandbox setup. No real charges; unavailable purchase integration is BLOCKED.
AV07 — 3D stability: navigate Home↔Locker↔Customize↔Messages repeatedly, open/close dance preview, background/foreground → no black stage, missing assets, freeze, or crash. Record visual evidence.

## Progression, settings, notifications

PROG01 — Levels/XP → compare before/after qualifying action, level thresholds, rewards and profile; duplicate event does not grant twice.
PROG02 — Level challenge → completed action increments once → claim/auto-claim → correct XP, no repeated reward; count distinct social items rather than reaction toggles.
PROG03 — Season pass → current season/tier state, locked tier/premium gate, valid claim once and duplicate denial; reset at season boundary via controlled clock.
PROG04 — Ladder/trophies → correct standings, earned list, featured selection → player profile and restart match; cannot feature unearned trophy.
PROG05 — Activity/feed/recap/wrapped → correct account/league, pagination and empty state, best/worst/rival/team stats match source records.
SET01 — Odds format toggle → compare same game on board/detail/bet confirmation/history; persists after relaunch; restore prior preference at end.
SET02 — Favorite teams → add/remove/max five, save → home/profile/settings match; no duplicate team entries.
SET03 — Play limits → set QA limit → below-boundary allowed, above-boundary rejected with wallet unchanged; verify any cooling-off policy before changing again.
SET04 — Notification categories, quiet hours and sweat alerts → persist, match backend suppression rules; test time boundaries locally and actual pushes separately.
SET05 — Legal pages and links → correct page title/content, scroll/back works; viewing does not accidentally accept new terms.
NOT01 — Notification inbox → correct unread counts, mark read, route by type, no duplicates after refresh/restart; A-only notifications absent on B.
NOT02 — With real test device, verify friend request, accepted request, DM, reaction, league chat, credit received, loan and bet-settled pushes separately; record app foreground/background state.
NOT03 — Live Activity → verify current deployment export/config first. Source currently comments out Live Activity exports pending Apple/APNs setup. If still disabled, BLOCKED; do not report simulator UI as working push updates.

## Security and integration follow-up

SEC01 — Run authentication contracts against every callable handler; public username availability is intentionally excluded. Verify current deployed exports and new actions are included.
SEC02 — In isolated Firebase Auth/Firestore emulators, use A/B/C client identities to test DM participant-only reads/writes, own reaction keys, sender spoofing, blocked pairs, league membership and hidden picks. Admin SDK/fake database tests cannot pass this case.
SEC03 — Client attempts to change balance, inventory ownership, XP, bets, rewards or another player's profile → denied by actual rules; allowed own settings remain writable.
SEC04 — Actual Firestore transaction contention: simultaneous accepts/purchases/settlements → one commit/effect, correct totals and no read-after-write error. The in-memory fake is insufficient evidence.
SEC05 — Deep links `join`, `ref`, game/league/message notifications → correct auth gate and destination; malformed/unknown/deleted IDs show safe errors, no data leakage.

## Results and bug-report format

Create `docs/qa-runs/<run-id>/RESULTS.md`; save logs/screenshots beside it when supported. Do not overwrite previous runs.

| Case | Status | Environment/accounts | Expected | Actual | Evidence | Bug/fix reference |
|---|---|---|---|---|---|---|
| DM02 | NOT RUN | A → B | Recipient sees A1 once after login | — | — | — |

For each bug include: stable ID, case ID, severity, build/environment, prerequisites, numbered exact reproduction steps, expected/actual result, screenshot/log reference, affected account aliases, and whether independently reproducible. After fixes add the new build, rerun steps, result and fresh evidence. Never change historical FAIL to PASS without preserving the original failure record.

Finish each run with counts by status, automated-test totals, recipient-observed messaging results, known exclusions, and remaining blockers. If any case is unexecuted, say that explicitly; do not say “every feature tested.”

## Preparation evidence from this chat

- Initial backend baseline: 209 tests, 208 passed, 1 failed. Failure was the referral test expecting the old starting balance, while configured QA starting balance is 10,000,000.
- Added authentication contracts and eight friendship lifecycle tests; final rerun result is recorded in `AI_QA_BASELINE.md` after completion.
- Device Hub was observed on iPhone 18 Pro / iOS 27.0; the most recent observation was the sign-in screen.
- No recipient-side live-message delivery, complete feature pass, Apple/Google login, real push, real purchase, or comprehensive device run has been verified in this chat.
- Existing `docs/QA_CHECKLIST.md` and Maestro flows predated this work. They are references, not fresh execution evidence.
