# Device QA findings — 2026-11-25 checkpoint


For the consolidated fix-ready report, use [BUG_REPORT.md](BUG_REPORT.md). This file preserves the chronological investigation.

## Read this first

This is a **partial device run**, not a completed 99-case certification. Sixteen tracked entries include related failure manifestations, not necessarily sixteen independent root causes. Additional observations need confirmation. No application fixes were made during this run.

| Finding | Priority | Current assessment |
|---|---|---|
| BUG-007: invalid seeded Ann–Ben friendship ID | High | Source-confirmed defect; explains UI/backend friendship disagreement and likely BUG-001/005 |
| BUG-001: failed DM loses draft | High | Reproduced with malformed fixture; failed-write recovery still loses user text |
| BUG-003: league composer hidden by keyboard | High | Reproduced in seeded and newly created league |
| BUG-006: new league text not recipient-visible | High | Both account directions observed absent; root cause unresolved |
| BUG-004: blank shop character preview | Medium | Reproduced visually; runtime cause/reload cause unconfirmed |
| BUG-002: 100 vs 1,000 free-bet copy | Medium | Confirmed guide/boot copy versus installed offer |
| BUG-005: Ann–Ben dance not recipient-visible | High | Invalid fixture manifestation; normal Ben–Fay dance subsequently arrived |
| BUG-008: gift and friend-loan Activity routes | Medium | Gift opens My Bets; friend loan opens Leagues |
| BUG-009: Start Now copy contradicts minimum roster | Medium | Solo league waits for a second member; joining remains possible |
| BUG-010: 2,500 buy-in selector displays 3K | Low | Review and debit use 2,500 |
| BUG-011: unusable Bracket league can be created | Medium | No tournament available/attached; list badge also says Survivor |
| BUG-012: numeric paste changes amount meaning | Medium | 1.5 becomes 15 and -10 becomes 10 in tested amount fields |
| BUG-013: friend loan card falls back to false terms | High | Paid 5% offer reopens as a reversed 10% request after account switch |
| BUG-014: zero parlay stake charges 250 | High | Zero was replaced with 250; wallet debit and rider verified |
| BUG-015: group parlay bypasses daily pick cap | Medium | New stake-bearing ticket accepted after normal placement hit the limit |
| BUG-016: older message actions jump to thread end | Medium | Tray resize moves selected message off screen; scrolling back recovers it |

**Normal messaging works:** created a Ben–Fay friendship through the UI. Fay's exact text arrived at Ben; Ben's quoted reply, reaction, 100-credit transfer and dance arrived at Fay. This controls for the broken Ann–Ben seed relationship. Do not describe this run as a general DM outage.

Evidence excerpts are in EVIDENCE.md. Earlier screenshots were inspected inline in the chat. The Maestro continuation saves standalone evidence in screenshots/. Complete local backend output is in backend-tests.log.

Device: Device Hub, iPhone 18 Pro simulator, iOS 27.0. App: On The House v1.0.0 (Settings); build number not exposed. Source commit 8557349fa7ef15003ee2b11cc77b19e6543af1f3 with substantial existing uncommitted changes. Source environment project: housemoney-e9991; installed backend project not independently exposed in UI. No deployment or reseeding performed.

## BUG-001 — Text DM fails and typed content is lost (high)

Cases DM02/DM06. Account A (QA Ann) → existing friend B (QA Ben).

1. Sign in as qa1; Home → Chat → QA Ben.
2. Enter `QA-20261125-1228-DM-A1 hello from Ann`.
3. Tap Send message once.
4. Observe composer empties, conversation returns to “Say hey to QA Ben or share a pick below.”
5. Navigate Back → Locker. Observe red “Your message wasn't sent.” banner.

Expected: one persistent recipient-visible message, or a failed outgoing row with recoverable text/retry.
Actual: composer text removed, no outgoing message retained, error appears globally on Locker. Recipient verification follows below; this is already a confirmed sender failure, not a passed send.
Evidence: native accessibility observations in this chat show exact composed text, disabled empty composer after send, empty thread and Locker error. Screenshot of Locker shows red error banner. Relevant source: ChatContext.tsx sendDirectMessage optimistically clears then removes rejected setDoc row and returns null before remote completion; MessagesScreen clears composer. Do not assert a rules or connectivity root cause without logs.

## BUG-002 — Guide understates daily free bet by tenfold (medium)

Case ACC05/HOME02. Sign in A → first-run guide, Picks & Credits 1/7. Text says “free 100-credit bet.” Current backend dailyPick.ts FREE_BET_STAKE is 1000. Guide source AppWalkthroughModal.tsx hardcodes 100. Screenshot/accessibility capture includes exact 100-credit copy. Installed free-bet amount still needs UI comparison; source discrepancy is confirmed.

## Observation O-001 — Locker header overlaps status area (needs reproduction)

U02/AV07. After Home → Chat → Back → Locker, screenshot at 12:29 showed Locker title over clock, balance over Wi-Fi/battery. Later starter overlay showed header below safe area. Recheck after transitions before classifying a persistent layout bug.

## Observation O-002 — Avatar stage remains loading (needs reproduction)

AV07. Home and Locker showed a centered spinner with empty stage across several interactions at 12:28–12:30. Later accessibility exposed movement/zoom controls. Rendering completion needs screenshot confirmation; do not assume permanent failure yet.

### BUG-001 recipient and reverse-direction evidence

At 12:33, signed in as qa2 (QA Ben), opened QA Ann thread: selected Ann, header “Open QA Ann's profile,” empty-state “Say hey to QA Ann or share a pick below.” A1 was absent. Typed `QA-20261125-1228-DM-B1 hello from Ben` and submitted; composer emptied and thread stayed empty. A red send-failure banner also persisted on Games. Round-trip reply/reaction checks are blocked by failed text delivery. League message composition was attempted separately; Send remained disabled while text was populated, so no league send is claimed.

### O-002 update

Ben's home avatar eventually rendered fully at 12:32. Persistent total avatar failure is NOT confirmed; long loading on Ann remains an observation. Several native accessibility snapshots were stale during transitions, so delayed response alone is not assigned as an application bug without visual confirmation.

## Observation O-003 — Placeholder ranks shown as #99

BET02/BET10. Game details and open ticket render `#99` for both NFL teams. Seen in GB/LAR game and ticket breakdown. Expected: real rank when meaningful, otherwise omit missing rank. Verify current sports data before deciding whether intentional fallback or product bug.

## Observation O-004 — Accessibility groups hide actionable nested controls

U07/BET05. My Bets card exposes one element “Moneyline: LAR to win, Open…” while screenshot shows an actionable “Cancel and get the stake back” button inside. Had to use coordinates to reach cancellation. Investigate accessibility grouping so screen-reader users can reach Cancel independently.

## BUG-003 — League chat composer is hidden behind the keyboard (high)

Cases LC03/U02. Reproduced in two separate leagues, QA Bankroll basic and newly created QA-20261125-1228 Bankroll (code DG7WRL).

1. Sign in QA Ben → Leagues → open league → Chat.
2. Tap composer and type a message.
3. Observe keyboard covers composer and in-app Send control completely. In the populated league, the last visible content is Ann's loan/dance rows above the keyboard. In the new empty league, composer also disappears from accessibility-visible content while typing.

Expected: composer, typed text and Send remain above keyboard.
Actual: neither composer nor Send is reachable on screen while keyboard is open. Keyboard Send can submit in the clean new league, but this is a workaround and provides no visibility into text/edit state.
Evidence: 12:38 screenshot in this chat, plus repeated accessibility observations at 12:39. New-league marker entered: `QA-20261125-1228-NEWLEAGUE-B1`; keyboard Send invoked, recipient verification pending.

### Executed non-bug checks

- Ben's straight 100-credit LAR bet at 1.72x: balance 2,147,500 → 2,147,400; one open bet; ticket correct 172 payout/72 profit.
- Zero stake refused: “The minimum is 10 credits.”
- Canceled before kickoff through confirmation: balance restored to 2,147,500; Open empty. No real money involved.
- Friend search qa_fay: loading → QA Fay; unknown qa_nobody_20261125: loading → “No one by that name.” No false empty state was observed in those snapshots.
- Created free scheduled QA league with 100,000 starting tokens, 10% flat bank loan setting, tomorrow 1 PM start, code DG7WRL. Main fixture data left intact.

## BUG-004 — Shop character preview becomes blank (medium)

Cases AV01/AV07. Ben → Locker → Drip Shop, at 12:40–12:42.

1. Open Drip Shop from the Locker stage.
2. Wait through initial preview spinner; browse Hats and add the free starter kit.
3. Observe spinner disappears but entire preview stays white; movement/zoom controls and “Drag to turn” appear without a character.

Expected: a visible avatar to preview the selected outfit.
Actual: white preview with no character across multiple observations; checkout/cart controls also did not visibly open during several attempts (do not yet assign the cause to GL deadlock). Native simulator Home worked. Background/reopen recovery attempted.
Evidence: two screenshots in this chat at 12:41, first loading, second blank with controls and cart badge 3. Cart contains only three FREE starter items, total 0; no completed checkout or charge claimed. This is distinct from Ben's Home avatar, which did render.

### Recovery / build note

Backgrounding from Drip Shop and reopening showed the app boot overlay and then a seeded H2H league screen rather than the shop. Cause (reload/crash/restored navigation) is unconfirmed without runtime logs. The draft starter cart was empty afterward. Ann and Ben remain valid login accounts. At 12:44, wrong password on Ann displayed “Invalid email or password.”; correcting it returned QA Ann with balance 2,147,500. Do not classify failed native AX-only taps as app hangs: some controls worked when retried at screenshot-grounded coordinates.

### BUG-001 final recipient verification (12:45)

Signed back into qa1, verified QA Ann identity, Home → Chat → QA Ben. Header was “Open QA Ben's profile”, QA Ben chip selected, empty-state “Say hey to QA Ben or share a pick below.” Neither A1 nor B1 existed. This confirms both tested text directions failed recipient observation. No success claim for DM delivery, replies, or reactions.

### Repeated tutorial observation

Ann was shown Starter Kit 1/7 again after signing back in despite using Skip tutorial earlier in the same run. It can be dismissed. Treat as ACC05 skip-persistence failure if intended behavior is permanent skip; source currently describes first-run starter prompting once per launch until kit is acquired, so confirm product expectation before filing as a separate defect.

### Additional progression / identity observations

- Ann's Levels screen: 50,765 XP lifetime; Level 30; 2,915 / 3,150 XP in level; 235 XP to level 31. Matches Home's level/remaining-XP values.
- Ann's valid session recovered after incorrect-password test. Her Home avatar eventually rendered.
- Ann sent an owned Cheer via DM picker at 12:45. Sender-side row “QA Ann hit the Cheer 💃” appeared; this is NOT yet recipient proof.
- Join code DG7WRL looked up the correct new league, showed “Free to join,” and began “Joining…” as Ann. Final membership verification follows.

### BUG-002 confirmed against installed UI (12:47)

Ann → Home → Prize Vault → Open Daily Free Bet: card explicitly displays “1,000 FREE,” GB 2.20x / +1,200 profit, LAR 1.69x / +690 profit. This confirms the guide's 100-credit promise disagrees with the installed offer, not only local source. Boot tips also still say “free 100-credit bet.” Selected GB and invoked Lock In Free Bet for virtual credits only; selected row changed to “your free bet.”

### League delivery / join evidence

Ann completed joining DG7WRL: #2/2, Ben #1, both 100,000 tokens; two members; pre-season betting disabled until Nov 26 at 1 PM. Ann's Chat showed only Ben-started and Ann-joined system rows; Ben's `NEWLEAGUE-B1` was absent. Ann entered `QA-20261125-1228-NEWLEAGUE-A1` and invoked keyboard Send; no text row appeared in visible accessibility state. League text delivery is failing independently of the successful membership operation. Root cause not yet established; do not attribute it solely to the keyboard layout issue.

### Prize/free-bet checks (12:48)

- Ann's free GB bet persisted as “1 open bets” / “Daily Free Bet locked in”; personal balance remained 2,147,500. Successful allowance use, not a regular balance debit.
- Started Bronze, Silver, and Gold timers. Observed 59m59s, 3h59m, 12h0m; Gold claim action disabled with 11h59m remaining. Mature/claim/double tests require actual timer maturity or isolated clock fixtures; not device-passed here.

## BUG-005 — DM dance message visible to sender but absent for recipient (high)

Case DM08. Ann → Chat → QA Ben → + → Send dance move → Cheer → Send Cheer at 12:45. Sender displayed “QA Ann hit the Cheer 💃, 12:45 PM.” Signed out Ann, signed into Ben, opened QA Ann thread at 12:52. Recipient thread was empty (“Say hey to QA Ann or share a pick below.”). Screenshot in this chat shows Ann chip selected, empty conversation. This does not establish whether write, read permission, listener, or deployment configuration failed; it establishes failure of recipient-visible delivery. The recipient may be unable to read a server-created message even if it exists.

## BUG-006 — League text absent on the other account (high)

Case LC01. Ben created QA-20261125-1228 Bankroll / DG7WRL. Typed `QA-20261125-1228-NEWLEAGUE-B1` and used keyboard Send at 12:39. Ann joined and saw only system rows, no B1; typed `QA-20261125-1228-NEWLEAGUE-A1` and used keyboard Send at 12:47. Signed into Ben at 12:52 → Messages → League Chats → new QA league selected. Exact empty state: “No messages in QA-20261125-1228 Bankroll yet. Drop the first message below!” Neither marker arrived. Membership changes did arrive through their separate path. Same underlying cause as BUG-001/005 is possible; kept separate for regression tracking.

## Observation O-005 — Ann's chat portrait resembles another player

Ben's Ann conversation header/chip at 12:52 displayed a pink-skinned, black-clothed portrait resembling dylan's adjacent portrait; Ann's Home showed a tan-skinned bare starter character. Investigate portrait cache/UID association. Do not claim confirmed cross-account data leakage without inspecting the source profile/portrait data.

## BUG-007 — QA seed creates Ann–Ben friendship under an invalid ID (high; fixture root cause)

Source: scripts/seed-qa.mjs:198 calls `pairId(ann, ben)` with account objects, whereas pairId sorts and joins its arguments as strings. Read-only reproduction produces `[object Object]_[object Object]`; correct expression uses `pairId(ann.uid, ben.uid)`.

The malformed document still has `users: [ann.uid, ben.uid]`, so listFriends queries find it. Backend friendPair and Firestore isFriend instead look up a canonical UID-pair document and do not find it. This explains the observed contradictory UI: Ann and Ben appear as friends, while Ben→Ann 100-credit transfer fails “You can only do this with friends.” Balance remains 2,147,500. It is also a strong explanation for BUG-001 and BUG-005. This is a source-confirmed fixture bug, not proof normal friendships cannot message. Runtime data was not read through an admin connection, so treat exact deployed-document state as inferred from UI and source.

Retest messaging with a friendship created via the app before generalizing failures to all DMs. Do not deploy/reseed/reset as part of this QA run. Correct the seed in a separate fix; keep this report's original failure history.

### Normal-friendship retest setup (12:54)

Ben → Leagues → Friends → search qa_fay → Send friend request. First tap dismissed the keyboard; second tap changed the result to “Sent.” This was a fresh request through the app, not a seed/admin mutation. Switching to qa6 (QA Fay) to validate incoming request and accept before retesting DMs.

### Friend-request recipient evidence (12:56)

Fay saw “QA Ben sent you a friend request” banner and Requests (1) in Friends. Accepted via Friends list → Your friends (1), QA Ben, Message QA Ben. This is a normal server-created friendship. Repeated first-login level/trophy overlays interrupted navigation; text attempt while a trophy modal appeared is NOT counted as a sent message.

### Valid friendship sender test (12:57)

After Fay accepted Ben normally, opened Message QA Ben, entered `QA-20261125-1228-DM-FAY1 valid friendship`, tapped Send once. Exact text row remained visible at 12:57, composer cleared. Unlike malformed Ann–Ben pair, no immediate rollback observed. Switching back into Ben to verify recipient, not yet calling it a pass.

### Normal friendship delivery verified (13:00)

Signed back into Ben, opened QA Fay thread. Exact incoming text `QA-20261125-1228-DM-FAY1 valid friendship` appeared once, timestamp 12:57 PM, attributed to QA Fay. Sender and recipient have now both observed this message across sign-out/sign-in. Thus normal text delivery works; Ann–Ben failure is fixture-specific, not a demonstrated app-wide outage.

Ben reacted 🔥: one “🔥 1, yours” pill. Used Reply to message, quote showed QA Fay and exact FAY1 text. Sent `QA-20261125-1228-DM-BEN2 reply received` at 1:01 PM; sender row contains correct quote. Submitted 100 virtual credits with note `QA-20261125-1228 valid transfer` to Fay; server-generated CREDITS 100 chat card appeared. Recipient-side reply/reaction/credit confirmation follows. No real money transferred.

## Observation O-006 — Outgoing dance caption has poor light-mode contrast

Ben→Fay Cheer at 13:02: screenshot shows white “QA Ben hit the Cheer” caption and white time/checks directly on the very pale chat wallpaper while avatar loads. Text nearly disappears without a bubble. The message row and timestamp are present in accessibility. Verify visual styling after final animation render; maintain readable foreground on bubble-free dance rows.

### Credit sender and achievement evidence

Ben Home/Locker balance after the valid Fay transfer: 2,147,400, exactly 100 below pre-transfer. Friendship challenge count increased 2→3 and Squad Up trophy appeared; Trophy shelf count 3→4. These persisted across app navigation. Normal friend acceptance updates progression.


## Final recipient evidence at 13:04–13:05

After signing into QA Fay, Home showed **1,000,100 credits** (was 1,000,000), and **Chat, 2 unread**. Ben's sender balance had decreased from 2,147,500 to 2,147,400.

Opened Ben conversation. Observed:

- Fay's original FAY1 text, timestamp 12:57 PM, once.
- Ben's 🔥 reaction count 1 on FAY1.
- Incoming `QA-20261125-1228-DM-BEN2 reply received`, timestamp 1:01 PM, with quote author QA Fay and exact original FAY1 text.
- Incoming CREDITS 100 card with note `QA-20261125-1228 valid transfer`, timestamp 1:01 PM.
- Incoming “QA Ben hit the cheer 💃,” timestamp 1:02 PM. Avatar progressed from loading to a visible character; a full uninterrupted animation-loop audit was not completed.

This is account-switched recipient proof for the valid friendship. Original invalid-fixture failures remain in history; no application or seed data fix was applied to Ann–Ben.

## Historical checkpoint state at 13:05 — superseded by CONTINUATION.md

- One new free scheduled league: QA-20261125-1228 Bankroll, code DG7WRL, created by Ben; Ann joined; starts Nov 26 at 1 PM Eastern.
- Ben–Fay normal friendship established, one marked text each direction, one reaction, one dance, one 100-credit virtual transfer. These tagged records are retained for retesting.
- Ben's 100-credit straight test bet was canceled and refunded; Ann's daily free GB bet remains open, with no personal-credit stake.
- Ann's Bronze/Silver/Gold timers running. No claim, double reward or reset performed.
- No deployed code changes, live event alterations, irreversible deletion, real-money purchase, or account reset.
- Device left signed in as QA Fay in Ben's DM thread; simulator Zoom to Fit selected after the window was resized.

## BUG-008 — Gift and friend-loan inbox notifications open unrelated pages

Severity: P2. Cases: NOT01, MONEY04, MONEY08, SEC05. Same installed build/device, QA Ben recipient. Independently observed two notification types in this continuation.

1. Fay gifts Ben Midnight Cap and sends friend-loan request 200/10%, as documented in CONTINUATION.md.
2. Sign in Ben → Home bell → Activity. Verify exact gift and loan notices.
3. Tap `QA Fay sent you a gift 🎁. Midnight Cap is in your wardrobe.`
4. Actual: **My Bets**, 0W/0L, No Open Bets. Expected: gifted item/wardrobe or Fay gift conversation.
5. Back → tap `QA Fay wants to borrow 200. 10% flat. Pay back 220.`
6. Actual: **Leagues** list (15 running). Expected: Fay DM/loan card where request can be acted on.

Evidence: native UI snapshots in current chat at ~13:24 Eastern, exact headings and account balance 2,147,400; no standalone image exported. Source corroboration: artifacts/mobile/app/activity.tsx:150 routes all unmatched loan types to leagues, :151 defaults unmatched types (including gift_received) to /bets. No source/deployment fix applied.

## BUG-009 — Start Now guidance contradicts two-player minimum

Severity P2; LG01/LG05/LG07. Same build/device, QA Ben.

1. New league → H2H → Start Now. Creation text: “Starts the moment you create it. Nobody can join once a league has started, so only pick this if you're playing solo — otherwise schedule it and share the code.”
2. Create WDS6YH as sole creator at13:26.
3. At13:28–13:29 footer remains disabled “Betting opens Wed, Nov25 at1:26PM”, header “Starts” same past time.
4. Enable stimulus → propose10%. Red error: “A league needs at least2 players. Invite a friend — it starts as soon as they join.”

Expected: creation copy and waiting screen explain the two-player requirement and allow inviting the second member. Actual: directs user to solo play that cannot start, then suggests waiting for a past date. Source constants/leagueTypes.ts:512 requires time AND2members; functions/src/callable/leagues.ts:129 returns correct backend error. No fix applied. Native snapshots in chat and CONTINUATION.md.

## BUG-010 — 2,500-credit buy-in selector is labeled 3K

Severity P3; LG03. Create League → buy-in “⚡3K” → summary shows pot2,500 and debit2,500. Created7E2ZSE Info confirms2,500. Expected label2.5K or2,500 so selected price agrees with summary. Exact amount appears before submission, so no hidden overcharge. Source reference: CreateLeagueModal.tsx buy-in compact formatting; native selector and summary captured inline~13:30. No fix applied.

## BUG-011 — Bracket league can be created without a tournament

Severity P2; LG01/LG08. Same build/device, QA Ben.

1. New league, enter QA-20261125-C2 Bracket, select Bracket.
2. Observe “No open tournaments right now.”
3. Create League remains enabled; tap it.
4. League JYYR5W is created; Info confirms Format Bracket, free100k, scheduledNov26.
5. Bets says “No tournament is attached to this league yet.” No attachment choice in current Info rules.

Expected: disable creation until a valid tournament is selected, or provide a clear supported attachment flow. Actual: creates an unusable Bracket league with empty tournament content. Evidence: native UI snapshots~13:34–13:35 Eastern and CONTINUATION.md. Bracket submission/lock/scoring branches blocked by unavailable tournament. No fix applied.

BUG-011 additional reproduction: Leagues card for QA-20261125-C2 Bracket JYYR5W displays purple skull SURVIVOR badge. Its Info format remains Bracket and Bets has no attached tournament. Expected Bracket badge. Native compact screenshot~13:42.

## BUG-012 — Decimal/negative amount input silently changes its meaning

SeverityP2; BET04/MONEY02. Samebuild/device, Fay validBenfriendship andH2Hwallet.

1. LoanSheetamountorBetSlipstakefield, paste`1.5`.
2. Actual fieldbecomes`15`, quoteupdates, send/placeenabled. Betfield`-10`becomes`10`, loanfield`-1`becomes`1`.
3. Expectedrejectunsupportednegative/fractionalinput, orretainitwithvalidation; donotconcatenatedigitsintoanotheramount.

Evidence:nativeAXinputandbuttonstates~13:16and13:55; CONTINUATION.md. Nosuchamountsubmitted. SourceonChangeTextdigit-onlyreplacementinGiftSheet/BetSheetNumericInput. Recheckmanualpastenativeinputafterfix.

Accessibilityobservation: betstake0/9/overbalancehasvisuallydisabledPlaceBetbutAXexposesplainbutton. This preventsaccuratedisabled-stateannouncement(U07).

### BUG-003 / BUG-006 Maestro retest, 14:08–14:09

New two-member WDS6YH league reproduced the hidden composer. See screenshots/c3_league_keyboard.png. Typing the exact C3 marker then pressing keyboard Enter cleared the draft. Loans→Chat showed no marker, while both bank-repayment system rows remained. See CONTINUATION.md for exact marker and recipient verification status.

## BUG-013 — Friend loan card reconstructs false terms/state after account switch (high)

Cases MONEY03/MONEY04/U04. Fresh Ben login at 14:17, valid Ben–Fay friendship.

1. Ben offers Fay 100 credits at 5%, note `QA-20261125-C2 offer100`.
2. Fay accepts. Principal transfers; UI reports 105 owed. Fay repays 53 and 52, clearing the loan. These actions occurred at 13:45.
3. Sign out Fay, sign in Ben. Ben's regular wallet is 2,141,405, including the five-credit loan return.
4. Open Home → Chat → QA Fay. Inspect the original offer alongside repayment receipts.

Expected: original card says paid off, Ben lent Fay 100 at 5%, 105 repaid, no proposal controls.
Actual: original card says `LOAN REQUEST`, `10% FLAT`, `QA Fay → QA Ben · pay back 110`, with Edit Terms and Withdraw. Its unchanged message caption still says `Offered to lend 100 at 5% (pay back 105)`. Later receipts correctly say accepted 100/105 and paid back 53 then 52 / loan cleared. Financial mutation was not observed to repeat; this finding concerns false shared card state and actionable stale controls.
Evidence: screenshots/c3_ben_dm_loan_repaid.png and fresh Maestro hierarchy at 14:17. Source `components/chat/FriendMoneyCard.tsx` useFriendLoan builds a fallback as requested, fixed 10%, recipient=lender/sender=borrower; its live listener silently ignores errors. That fallback exactly matches the incorrect card. The reason the installed client's live loan document did not replace it remains unconfirmed without runtime/rules evidence. Do not describe the fallback as verified authoritative debt.

## BUG-014 — Zero group-parlay stake silently charges 250 tokens (high)

Cases BET04/BET08. Fay in WDS6YH, 14:21–14:22.

1. Record league wallet 54,695.
2. Bets → Start parlay. Entry stake defaults to 250.
3. Erase the entry stake and type `0`. Save screenshot of zero.
4. Tap `1st leg: MISS ML` once.

Expected: reject zero with clear validation; wallet unchanged; no ticket/rider created.
Actual: one open MISS parlay was created with `1 rider (QA Fay · 250)` and wallet fell to 54,445. The selected stake was silently replaced with 250. This is a virtual-token QA action; no real money involved.
Evidence: screenshots/c3_group_parlay_zero.png, c3_group_parlay_zero_result.png and fresh hierarchy at 14:22. Source `app/league/[id].tsx` GroupParlays uses `Number.parseInt(stake, 10) || 250`, and the first-leg buttons do not disable invalid stakes. This explains zero/empty becoming a default. Other invalid boundaries still need separate execution. Leave the QA ticket open for recipient/add-leg testing; do not claim a refund yet.

### BUG-004 extends to Edit Moves

At 14:23–14:26, Fay Edit Moves stage stayed blank after load and Fist Pump → Play. Movement controls, move name and loadout controls worked; no character rendered. See screenshots/c3_fist_pump_preview.png. Loadout saves/restart persistence worked, so the visual preview failure does not block testing saved move metadata.

## BUG-015 — Daily pick limit can be bypassed through group parlays (medium)

Cases SET03/BET08. Fay in WDS6YH, 14:46–14:48.

1. Set Daily Pick Limit to 5/day. Reach five accepted picks (one league straight bet and four 10-credit regular bets).
2. Try another regular 10-credit bet. Observe explicit daily-limit rejection, regular wallet unchanged at 991,555, open count unchanged at five.
3. Keep the 5/day limit enabled. WDS6YH → Bets → Start parlay; enter 10 and select VFK as the first leg.

Expected: the player-set daily limit blocks another stake-bearing pick consistently.
Actual: a new VFK group ticket and 10-token rider were created. League wallet fell 54,445→54,435; Group Parlays count rose 1→2. Regular wallet did not change. This is distinct from BUG-014: here the entered 10-token amount was honored, but the active daily cap was bypassed.
Evidence: c3_cap_denied_persisted.png, c3_five_picks.png, c3_group_at_daily_cap.png. Source functions/src/callable/parlays.ts create/ride flows do not call checkPlayLimits, while straight bet and league straight-bet placement do. Daily limit was restored to original No Limit after this test; no cooling-off restriction exists for changing this cap in current setPlayLimits source.

## BUG-016 — Opening an older message's actions jumps to newest messages (medium)

Cases DM09/U02. Fay→Ben thread, 15:03–15:04.

1. Keep a typed unsent draft (`QA-C3-preserve-draft`). Dismiss keyboard by dragging the message list.
2. Scroll to incoming BEN2 reply at 1:01 PM, well above the newer gift/loan receipts. Before screenshot c3_draft_context_before.png shows this older message and closed action tray.
3. Long-press BEN2 to open its reaction/Reply/Report tray.
4. Observe viewport jumps down to newer 1:23/1:45/2:56 loan rows; the selected message and tray leave the viewport. Screenshot c3_context_after_open.png.
5. Scroll back upward: the open tray can be recovered and Report/Cancel works. Repeat on the outgoing FAY1 message: only Reply is offered, as expected; opening the tray again jumps away before scrolling back.

Expected: opening or closing an action tray preserves the selected message's screen position and keeps actions reachable beside it.
Actual: content resize scrolls the entire thread to its end. The draft survives; this is not draft loss. Reply and report controls work after manually finding the message again.
Source: app/messages.tsx FlatList onContentSizeChange and onLayout unconditionally call scrollToEnd, including when action-tray height changes. This source behavior matches the before/after device evidence. No product fix made.

### BUG-013 scope clarification

At 14:55–14:58 Fay showed both loans with correct authoritative states/terms, including the 15% counter and paid 5% offer. The false 10% request screenshot on Ben is confirmed, but its duration after loading is not measured. Treat it as an actionable fabricated fallback during missing/loading live state until the planned stable Ben readback establishes whether it persists. Do not claim every participant always sees wrong terms.

### Invalid-stake accessibility clarification

Later source/device checks showed that the regular slip intentionally keeps the grey invalid-stake action tappable so it can display validation. Zero, nine and over-balance stakes were rejected after keyboard dismissal. Its enabled accessibility state alone is not a confirmed separate defect. See BUG_REPORT.md for the consolidated findings and current scope.
