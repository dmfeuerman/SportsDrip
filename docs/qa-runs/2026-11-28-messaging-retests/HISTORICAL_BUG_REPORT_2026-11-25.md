# App QA bug report — November 25, 2026

This report contains **all 16 tracked findings from the paused QA run**, with reproduction steps and expected results. Related failures are kept under stable IDs; they are not necessarily 16 independent root causes. Additional observations requiring confirmation are listed at the end.

Testing is incomplete. No product fixes, deployment, reseeding, account deletion, or real-money purchases were performed.

## Environment and retest setup

- App: On The House, version 1.0.0 as displayed in Settings; installed build number not exposed.
- Device: iPhone 18 Pro simulator, iOS 27.0; Device Hub and local Maestro.
- Source baseline: `8557349fa7ef15003ee2b11cc77b19e6543af1f3`, with pre-existing uncommitted changes. Source references below describe the inspected workspace; the installed backend deployment was not independently identified.
- QA accounts: Ann `qa1@sportdrip.test`, Ben `qa2@sportdrip.test`, Fay `qa6@sportdrip.test`.
- Ben–Fay friendship was created and accepted through the app and successfully delivered messages. **At pause, Fay had blocked Ben for the next test. Unblock and re-friend them before reproducing ordinary friendship flows.**
- Ann–Ben seeded friendship is malformed: BUG-007. Keep its fixture-specific failures separate from ordinary messaging.
- QA leagues: Bankroll `DG7WRL`; active H2H `WDS6YH`; Pick'em `7E2ZSE`; Survivor `LH78H2`; Bracket `JYYR5W`.
- Games and timers have advanced. For fresh reproductions, use new tagged QA records and an eligible future priced game. Recorded game names, times, and balances below identify the original evidence.
- Full historical notes: [BUGS.md](BUGS.md), [CONTINUATION.md](CONTINUATION.md), [EVIDENCE.md](EVIDENCE.md). Coverage: [RESULTS.md](RESULTS.md). Reusable test steps: [AI_QA_SUITE.md](../../AI_QA_SUITE.md).

## Finding index

| ID | Priority | Finding |
|---|---|---|
| BUG-001 | High | Rejected direct message loses the user's draft |
| BUG-002 | Medium | Guide and boot tips advertise 100 instead of 1,000 free-bet credits |
| BUG-003 | High | League keyboard covers the composer and Send |
| BUG-004 | Medium | Shop and Edit Moves character previews stay blank |
| BUG-005 | High; fixture-specific | Seeded Ann–Ben dance is absent for the recipient |
| BUG-006 | High | League text does not arrive on the other account |
| BUG-007 | High; QA fixture | Seed creates the friendship using objects instead of UIDs |
| BUG-008 | Medium | Gift and friend-loan notifications open unrelated screens |
| BUG-009 | Medium | Start Now guidance contradicts the two-player requirement |
| BUG-010 | Low | A 2,500-credit buy-in is labelled 3K |
| BUG-011 | Medium | Bracket league can be created without a tournament; wrong list badge |
| BUG-012 | Medium | Fractional/negative amount input becomes a different positive amount |
| BUG-013 | High; duration unmeasured | Friend-loan fallback displays false terms, parties, and state |
| BUG-014 | High | Zero group-parlay stake silently charges 250 tokens |
| BUG-015 | Medium | Group parlays bypass the daily pick limit |
| BUG-016 | Medium | Older message actions make the conversation jump to its end |

Fix BUG-007 before judging the seeded Ann–Ben delivery cases. BUG-001 still needs failed-write recovery even when a fixture or permission error causes rejection.

## BUG-001 — Rejected DM loses the typed draft

**Cases:** DM02, DM06. **Observed:** Ann–Ben malformed seeded friendship, both directions.

1. Sign in Ann → Home → Chat → QA Ben.
2. Enter a unique marker, such as `QA-retest-DM-A1 hello from Ann`.
3. Tap Send message once.
4. Leave/reopen the thread, then switch to Ben and inspect Ann's conversation.

**Actual:** The composer clears, the outgoing row disappears, and the recipient sees no message. A later global banner says “Your message wasn't sent.” The text is no longer recoverable in the thread. Reproduced in reverse as Ben→Ann.

**Expected:** On rejection, retain the text or a failed outgoing row with a retry option. Do not silently discard the user's content.

**Source lead:** `artifacts/mobile/context/ChatContext.tsx` optimistic send/rollback and `artifacts/mobile/app/messages.tsx` composer clearing. BUG-007 explains the fixture's friendship disagreement; a broader connectivity/rules cause was not proved. Normal Ben–Fay text and quoted replies did arrive.

**Evidence:** Account-switched observations in [EVIDENCE.md](EVIDENCE.md) and BUG-001 history in [BUGS.md](BUGS.md). Earlier screenshots were inspected in the chat, not saved as standalone files.

## BUG-002 — Free-bet copy is wrong by a factor of ten

**Cases:** ACC05, HOME02, BET06.

1. Open the first-run guide's Picks & Credits step. Read the daily free-bet description.
2. Read the rotating boot tips.
3. Home → Prize Vault → Open Daily Free Bet; compare the offered amount.

**Actual:** Guide/boot copy says “free 100-credit bet.” The installed offer shows **1,000 FREE**, matching the backend's 1,000-credit allowance. Ann used the free bet without a regular-credit debit.

**Expected:** Guide, boot tips, offer, and backend use the same amount.

**Source leads:** `artifacts/mobile/components/AppWalkthroughModal.tsx`, `artifacts/mobile/components/BootScreen.tsx`, and `functions/src/callable/dailyPick.ts`.

**Evidence:** Guide capture and installed offer comparison at 12:47 Eastern, recorded in [BUGS.md](BUGS.md).

## BUG-003 — League keyboard hides the composer and Send

**Cases:** LC03, U02. Reproduced in seeded and newly created leagues.

1. As Ben or Fay, open a QA league → Chat.
2. Tap the composer and type a message.
3. Inspect the composer, latest message, and in-app Send button while the keyboard is open.

**Actual:** The keyboard covers the typed text and Send control. The user cannot see or edit the draft normally. Keyboard Send/Enter is a workaround, but it does not establish successful delivery; BUG-006 is separate.

**Expected:** Composer, draft, and Send remain above the keyboard and usable.

**Evidence:** [Keyboard covering WDS6YH chat](screenshots/c3_league_keyboard.png). Also reproduced in QA Bankroll basic and DG7WRL.

**Source lead:** League chat layout in `artifacts/mobile/app/league/[id].tsx`.

## BUG-004 — Character preview stays blank in Shop and Edit Moves

**Cases:** AV01, AV04, AV07.

1. As Ben, Locker → Drip Shop.
2. Wait beyond the initial spinner; browse Hats and add the free starter kit to the cart.
3. Inspect the character stage after loading finishes.
4. Independently, as Fay, open Edit Moves → Fist Pump → Play; wait and inspect the preview.

**Actual:** The stage stays white with no character, despite the controls and selected move being present. In Edit Moves, loadout changes still saved and survived restart. Ben's Home avatar did render, so this is not a demonstrated total avatar outage.

**Expected:** The selected character/outfit and dance are visible on the preview stage.

**Evidence:** [Blank Fist Pump preview after Play](screenshots/c3_fist_pump_preview.png); original Shop observations at 12:40–12:42 in [BUGS.md](BUGS.md).

**Scope:** Background/reopen once returned to a different route and lost the draft cart. A crash or GL deadlock was not verified. Inspect the Shop/Moves stage lifecycle and shared avatar renderer; do not assume a root cause from the blank image alone.

## BUG-005 — Seeded Ann→Ben dance does not reach Ben

**Case:** DM08. **Fixture-specific manifestation related to BUG-007.**

1. With the original seeded Ann–Ben relationship, sign in Ann → Chat → QA Ben.
2. + → Send dance move → Cheer → Send Cheer.
3. Confirm the sender row appears.
4. Sign out; sign in Ben → Chat → QA Ann.

**Actual:** Ann saw “QA Ann hit the Cheer” at 12:45; Ben's Ann thread was empty at 12:52.

**Expected:** The recipient sees the persisted dance, or the sender gets an explicit recoverable failure.

**Scope:** A Cheer sent through the valid Ben–Fay friendship subsequently arrived and rendered. Do not treat this as a general dance-delivery outage or an additional proved root cause independent of BUG-007. Recheck this fixture after repairing its canonical friendship.

**Evidence:** Recipient and normal-friendship control observations in [BUGS.md](BUGS.md).

## BUG-006 — League text fails account-switched delivery

**Cases:** LC01, LC02, LC03. Reproduced in two new QA leagues.

1. Ben creates a QA league; Ann or Fay joins through the app.
2. Ben opens Chat, types a unique league marker, and submits using keyboard Send because of BUG-003.
3. Switch to the other member and open the same league chat.
4. Send a different marker back; switch to Ben and inspect again.
5. Reopen Chat after changing tabs to rule out a sender-only temporary row.

**Actual:** DG7WRL's B1/A1 markers were absent on the other account. In active two-member WDS6YH, Fay's `QA-20261125-C3 LEAGUE-FAY1 emoji` cleared from the composer after Enter and was absent after reopening and on Ben. Membership, loan, bet, and repayment system cards did arrive.

**Expected:** Each marker persists once with the correct sender and arrives on the other member's account; rejected writes preserve a recoverable draft/error.

**Evidence:** [Sender after reopening](screenshots/c3_league_after_enter.png), [Ben's recipient view](screenshots/c3_ben_league_chat.png).

**Source lead:** `LeagueContext.tsx` sends the Firestore write without awaiting completion and returns success immediately; inspect deployed league-message rules/listener errors as well. The actual rejection/root cause was not established. This reproduces outside the malformed Ann–Ben DM fixture.

## BUG-007 — QA seed uses an invalid friendship document ID

**Type:** Source-confirmed fixture defect, with runtime symptoms consistent with it.

1. Inspect `scripts/seed-qa.mjs`, around line 198.
2. The Ann–Ben friendship calls `pairId(ann, ben)`, passing account objects.
3. Evaluate that helper with the same object arguments: the resulting ID is `[object Object]_[object Object]`.
4. Compare with the canonical UID-pair lookup used by backend `friendPair` and Firestore `isFriend`.
5. In the installed fixture, observe Ann and Ben listed as friends, then attempt a QA credit transfer between them.

**Actual:** List queries can find the document's `users` array, while canonical friendship checks do not find the expected UID-keyed document. Ben→Ann transfer was rejected with “You can only do this with friends,” without changing the balance.

**Expected:** Seed friendships under `pairId(ann.uid, ben.uid)` so listing, rules, and callables agree.

**Scope:** Exact deployed document contents were not independently read through an admin connection. The source error is confirmed; its deployed-state explanation is an inference supported by the UI. Repair only the affected QA fixture deliberately; no blanket reset was performed.

## BUG-008 — Gift and friend-loan notifications navigate incorrectly

**Cases:** NOT01, MONEY04, MONEY08, SEC05.

1. With a valid friendship, Fay gifts Ben an eligible item and requests a 200-credit loan at 10%.
2. Sign in Ben → Home bell → Activity.
3. Tap the notice saying Fay sent a gift and Midnight Cap is in the wardrobe.
4. Return to Activity and tap the notice saying Fay wants to borrow 200 and repay 220.

**Actual:** Gift notice opens **My Bets**. Friend-loan notice opens the **Leagues** list.

**Expected:** Gift notice opens the received item/wardrobe or relevant gift conversation. Friend-loan notice opens Fay's actionable loan card/conversation.

**Source lead:** `artifacts/mobile/app/activity.tsx` unmatched loan routing falls back to leagues; unmatched gift routing falls back to bets.

**Evidence:** Exact notification text and destination headings recorded at approximately 13:24 in [CONTINUATION.md](CONTINUATION.md). No standalone screenshot was saved for these two taps.

## BUG-009 — Start Now directs users toward an impossible solo game

**Cases:** LG01, LG05, LG07.

1. New league → H2H → Start Now.
2. Read the guidance: it says the league starts immediately, nobody can join after starting, and this option is for playing solo.
3. Create the league as its sole member.
4. Wait beyond its displayed start time; attempt a stimulus request or betting action.

**Actual:** WDS6YH remained waiting with a past start time displayed. Backend correctly refused activity: “A league needs at least 2 players. Invite a friend — it starts as soon as they join.” Fay subsequently could join, and the league activated.

**Expected:** Creation guidance and waiting UI explain that Start Now waits for a second player, remains joinable until then, and does not support solo play.

**Source leads:** `CreateLeagueModal.tsx` guidance; `constants/leagueTypes.ts` and `functions/src/callable/leagues.ts` two-player start rule.

**Evidence:** Creation, waiting state, rejection, and later activation in [CONTINUATION.md](CONTINUATION.md).

## BUG-010 — 2,500-credit buy-in picker says 3K

**Case:** LG03.

1. Open New League → buy-in options.
2. Select the option labelled `3K`.
3. Compare the review summary and the resulting league's Info.

**Actual:** Selected option says 3K, but summary, persisted buy-in, and debit are **2,500**. Seen in Pick'em league 7E2ZSE.

**Expected:** Display 2.5K or 2,500 consistently. No hidden overcharge was observed; the precise amount appears before submission.

**Source lead:** `artifacts/mobile/components/CreateLeagueModal.tsx` uses `(b / 1000).toFixed(0)` for the compact buy-in label.

## BUG-011 — Empty Bracket league creation and incorrect mode badge

**Cases:** LG01, LG08.

**A. Unusable league:**

1. New League → enter a QA name → choose Bracket.
2. Observe “No open tournaments right now.”
3. Tap the still-enabled Create League button.
4. Open the created league's Bets and Info screens.

**Actual:** JYYR5W was created as Bracket, but Bets says “No tournament is attached to this league yet.” No attachment control was found in its current Info rules.

**Expected:** Require an eligible tournament before creation, or provide a clear working attachment flow.

**B. Wrong badge:**

1. Return to Leagues and find JYYR5W's card.
2. Compare its mode badge with Info → Format.

**Actual:** Card shows a skull/SURVIVOR badge while Info says Bracket.

**Expected:** A Bracket badge consistent with the saved format.

**Evidence:** Creation, empty Bets, Info, and list observations at 13:34–13:42 in [CONTINUATION.md](CONTINUATION.md). Bracket submission/scoring was blocked by missing tournament content.

## BUG-012 — Amount sanitization changes the value's meaning

**Cases:** BET04, MONEY02.

1. Open a friend-loan principal field or a bet-slip stake field.
2. Paste `1.5` into the field and inspect the resulting amount/quote.
3. Replace it with `-10` in the bet field, or `-1` in the loan field.
4. Do not submit these unintended amounts.

**Actual:** `1.5` becomes `15`; `-10` becomes `10`; `-1` becomes `1`. The quote/action eligibility updates using the altered number.

**Expected:** Reject unsupported fractional/negative amounts with clear validation instead of concatenating digits into another positive amount.

**Source leads:** Digit-only replacement in `components/BetModal.tsx` and `components/chat/FriendMoneyCard.tsx` amount handlers.

**Evidence:** Input values and quote/action states recorded around 13:16 and 13:55 in [CONTINUATION.md](CONTINUATION.md). No malformed amount was submitted. Recheck with normal native paste after fixing.

**Clarification:** The regular slip's grey invalid-stake action intentionally remains tappable to show an error. Its accessibility-enabled state alone is not a separate confirmed bug; zero, nine, and over-balance attempts did show validation once the keyboard was dismissed.

## BUG-013 — Friend-loan fallback invents incorrect actionable terms

**Cases:** MONEY03, MONEY04, U04. **Observed incorrect display confirmed; duration after loading not measured.**

1. Ben offers Fay 100 credits at 5%, with a unique QA note.
2. Fay accepts and repays 53, then 52, clearing the 105 total.
3. Sign out Fay, sign in Ben, and open Fay's DM thread.
4. Compare the original offer card with its unchanged caption and later repayment receipts.

**Actual:** Ben's original card displayed LOAN REQUEST, **10%**, **Fay→Ben**, repayment **110**, and Edit Terms/Withdraw. Its caption still said Ben offered 100 at 5%, repayment 105. Receipts correctly recorded acceptance and repayment; balances also matched a fully repaid 5% loan.

**Expected:** Show the authoritative paid-off 5% offer with correct parties, or an honest loading/error state without fabricated terms or proposal controls.

**Evidence:** [False card alongside repayment receipts](screenshots/c3_ben_dm_loan_repaid.png).

**Source lead:** `useFriendLoan` in `components/chat/FriendMoneyCard.tsx` constructs a fixed-10%, requested-state fallback with sender/recipient borrower/lender assumptions and silently ignores listener errors.

**Scope:** Fay later showed both loans correctly, including this paid 5% offer. A stable Ben readback after waiting for live data remains pending. Do not call this universal or permanently incorrect debt, or claim money was transferred twice.

## BUG-014 — Zero group-parlay stake creates a 250-token stake

**Cases:** BET04, BET08.

1. In an active QA league with sufficient tokens, Bets → Start parlay.
2. Record the wallet. Original Fay wallet: **54,695**.
3. Erase the default 250 and enter **0**.
4. Choose the first leg once. Original choice: MISS ML.
5. Inspect the created ticket, rider stake, and refreshed wallet.

**Actual:** One ticket was created with Fay staking **250**, and the wallet became **54,445**. The chosen zero was silently replaced by a default.

**Expected:** Reject zero/empty stake with no ticket, rider, or debit.

**Evidence:** [Entered zero](screenshots/c3_group_parlay_zero.png), [created ticket and debit](screenshots/c3_group_parlay_zero_result.png).

**Source lead:** `GroupParlays` in `app/league/[id].tsx` submits `Number.parseInt(stake, 10) || 250`; first-leg controls do not disable invalid stakes.

## BUG-015 — Group parlay bypasses an active daily pick cap

**Cases:** SET03, BET08.

1. Settings → Daily Pick Limit → 5/day.
2. Make five accepted picks. Original run: one league straight bet plus four 10-credit regular bets.
3. Attempt another regular bet and confirm the daily-limit rejection with no extra debit/ticket.
4. Keep 5/day enabled. Open an active league → Bets → Start parlay.
5. Enter **10** and select an eligible first leg. Original choice: VFK.

**Actual:** Ordinary betting was rejected with “You've hit your daily limit of 5 picks.” The new group ticket still succeeded: Group Parlays rose 1→2 and Fay's league wallet fell **54,445→54,435**, with a 10-token rider.

**Expected:** Enforce the player-set cap consistently for another stake-bearing pick.

**Evidence:** [Daily-cap rejection](screenshots/c3_cap_denied_persisted.png), [new ticket accepted at the cap](screenshots/c3_group_at_daily_cap.png).

**Source lead:** `functions/src/callable/parlays.ts` creation/riding does not call `checkPlayLimits`, unlike ordinary and league straight-bet placement. The 5/day preference was restored to No Limit afterward.

## BUG-016 — Older message actions jump to the newest messages

**Cases:** DM09, U02.

1. In a populated Ben–Fay thread, type an unsent QA draft and dismiss the keyboard by dragging the list.
2. Scroll to an older incoming message, with several newer large messages/loan cards below it.
3. Long-press the older message to open its reaction/Reply/Report tray.
4. Observe the viewport. Scroll back up to recover the tray.
5. Repeat on an older outgoing message.

**Actual:** Opening the tray changes content height and jumps the viewport to newer messages. The selected message/actions leave the screen. Scrolling back recovers them. The draft survives, and incoming Report/outgoing Reply availability is otherwise correct.

**Expected:** Keep the selected message and its action tray in view without changing the reading position.

**Evidence:** [Older message before opening](screenshots/c3_draft_context_before.png), [jump after opening](screenshots/c3_context_after_open.png), [recovered outgoing tray](screenshots/c3_outgoing_actions_draft.png).

**Source lead:** `app/messages.tsx` unconditionally calls `scrollToEnd` from FlatList `onContentSizeChange` and `onLayout`, including action-tray height changes.

## Additional observations — investigate before treating as confirmed bugs

| Observation | Reproduction/check | Evidence limit |
|---|---|---|
| Header/status-area overlap | Home → Chat → Back → Locker; inspect title, clock, balance and battery alignment. | Seen once at 12:29; later layouts differed. Native snapshots were sometimes stale. |
| Slow avatar initialization | Open Home/Locker after login and wait through loading. | Ben's Home eventually rendered. Distinguish this from confirmed blank Shop/Moves previews. |
| Both NFL teams display #99 | Open GB/LAR game details and ticket breakdown; inspect Rank. | Seen repeatedly; decide whether absent NFL ranking data should be omitted. Real ranks were not independently verified. |
| Nested controls absent as separate accessibility elements | Open an open bet ticket and inspect Cancel; also inspect nested loan/move controls. | Native hierarchy grouped some controls under a whole card; coordinate taps worked. Full VoiceOver testing remains pending. |
| Portrait/outfit inconsistency | Compare Ann/Ben/Fay chat thumbnails with Home/player-card appearance and equipped-item list. | Several thumbnails showed the same pink Santa-hat outfit; Ben's card said NOTHING EQUIPPED YET. Profile data/cache cause not verified. |
| Low-contrast outgoing dance caption | Send a QA Cheer, inspect white caption/time on pale wallpaper while its avatar loads, then after render. | Loading-state contrast observed; final animation-state audit incomplete. |
| Bet-slip keyboard Done overlaps footer | Focus stake input on iOS 27 and inspect the floating Done pill against Place Bet. | Saved [keyboard screenshot](screenshots/c3_keyboard_stuck.png); some automation taps hit the toolbar. Dismissal worked with a fresh coordinate tap. |
| Starter tutorial returns after Skip | Skip, sign out/in or restart without acquiring the starter kit. | Repeated, but current source intentionally prompts once per launch until the kit is owned. Product expectation must be confirmed before filing a skip-persistence defect. |

Apple/Google login, physical push, real security-rule/concurrency fixtures, and purchase-sandbox prerequisites were unavailable or excluded. Those are coverage blockers, not newly discovered product bugs.

The local backend suite passed **689/689** checks after adding league configuration coverage. This does not override any device finding or certify unexecuted device paths.
