# Continued emulator execution — 2026-11-25 Eastern

This log supplements the first checkpoint. Cases remain open until their recipient/persistence branches are verified. No product code, deployed data, or shared fixtures were reset.

## Direct messages and loan validation (Fay → Ben, ~13:14–13:17)

- Fay reacted to Ben’s BEN2 quote: 🔥 then 💀, 😂, 🧊, 🫡, 🤡, 🔥. After every change native UI showed exactly one selected reaction (`1, yours`), replacing the previous choice. Tapping the selected 🔥 removed it. Ben-side final state still pending.
- Emulator Capture Keyboard was off. Toggling it on plus a physical initial key exposed the empty composer as settable; initial typing/paste failures were test-control behavior, not logged as application bugs.
- Three spaces: Send message disabled.
- Sent exact quoted multiline message `QA-20261125-C2 multiline\nsecond line 😀`; outgoing native row preserves newline and emoji. Ben recipient verification pending.
- 500-character input: `QA-20261125-C2-LIMIT500 ` plus 476 x characters. Additional typed z was ignored; observed input remained exactly 500. Sent at 13:17. AX setValue itself can bypass native maxLength; this was not treated as normal typing behavior.
- Friend Loan amount boundaries: 0 and 9 disabled, 5001 disabled, 5000 enabled. Input `-1` normalized to `1` (disabled); `1.5` normalized to `15` (enabled). This silent punctuation removal needs explicit UX review but no incorrect amount submitted.
- Fay requested 200 at 10% flat, total owed 220, note `QA-20261125-C2 request200`. Busy button disabled during submission; one outgoing Loan Request card, Edit Terms/Withdraw, toast confirmed pending Ben acceptance. Neither wallet moves until acceptance.

## Settings / gift / account validation (~13:18–13:20)

- Fay gift: selected Midnight Cap, full price 7,500, Buy & Send. One outgoing GIFT/Midnight Cap row; Home balance 992,600 (1,000,100 − 7,500). Ben inventory check pending.
- Fay Settings: Decimal → American selected. Friends banners on → muted, Sweat Alerts 1 → 0, Quiet Hours 1 → 0, No Limit → 5/day. Left intact for persistence test, restore after verification.
- Favorite teams: first five NFL teams selected; sixth Chicago Bears disabled with 5/5 unchanged. Removed Arizona via row → 4/5. Search qa_none showed No teams match, retained four chips. Saved Atlanta/Baltimore/Buffalo/Carolina. Reopen/profile check pending; original list empty.
- Terms title, November 6 revision, sections 1–10, contact footer and back observed. Privacy title/revision/content and back observed. These are view-only tests.
- Sign out confirmation → login; empty submit displays Please fill in your email and password. Malformed bad-email with QA password displays Please enter a valid email address. No authenticated content. Corrected to existing QA Ben for recipient checks; declined OS Save Password. ACC03 validation branches passed.

## Recipient verification (~13:21–13:22)

- Ben Home identity @qa_ben, balance 2,147,400, Chat 1 unread, own seeded league pulse and challenge state observed.
- Opened Fay chip (not default real-player thread). Exact multiline text and emoji received once; programmatically measured native accessibility row LIMIT500 payload = 500 characters. Both retain timestamp 13:16/13:17.
- BEN2 has no reaction after Fay removed it; Ben’s original 🔥 remains on FAY1. All six change/remove sender checks plus cross-account final convergence verified.
- Recipient GIFT card Midnight Cap says In your wardrobe now. Loan Request 200/10%/220 with exact note received, Fund/Counter/Decline/Negotiate/Reply controls visible.
- Counter expands inline quick-rate options 0/5/10/15/20. Selected 15; shared update awaiting observation.
- Nested card actions are flattened into one accessibility button; visible coordinate tap used. A 200–250ms press is more reliable than instantaneous synthetic taps; no unresponsiveness bug attributed solely to default-tap failures.

## League configuration continuation (~13:26–13:33)

- Created QA-20261125-C2 H2H (WDS6YH), Ben only. Info persisted H2H League, 50,000 tokens, buy-in/pot 1,000 credits, 70/30 split (700/300), six weeks ends Jan 6 2027 13:26, daily matchups, all seven sports, 10% bank, stimulus Off. Ben wallet subsequently 2,146,400 confirms one 1,000 debit.
- Bank rate 51 removes valid Save option / disallows submit; changed 0.5, dismissed numeric keyboard, scrolled with touch drag and saved. Info shows 0.5% flat, Saved, Commissioner Audit Log QA Ben: settings. Enabled stimulus; Loans shows 10%/25%/50% proposals, max principal 50k and 0.5% flat. A 10% proposal returned red explicit minimum-two-player error without token grant; single-member start prerequisite expected from source. Header/footer misleadingly continue to show past start time. Fay can join WDS6YH to activate and exercise full flows; no timed wait required.
- Created QA-20261125-C2 Pickem (7E2ZSE), scheduled Nov26 14:00, 250k tokens, 2,500 buy-in/pot, Top3 split 1500/750/250, all sports, one month ending Dec24 14:00, weekly H2H enabled, bank10%. Native Points header 0pts. Note create selector calls 2,500 buy-in “3K”; summary and actual charge show exact2500. Existing Ben 2,146,400 before, expected2,143,900 after.
- Pickem Table currently describes ranks by net worth despite Points header and Pickem format. Needs populated point standings verification before classifying ranking logic; copy inconsistency observed.
- Device Hub AX exposes many offscreen items; buttons often cannotClickOffscreenElement. Fallback coordinate taps and touch drags used. Scroll wheel calls often leave device content unchanged; no app bug inferred from these tool limitations.

- Survivor quick-start template selected; created QA-20261125-C2 Survivor LH78H2. Info confirms 100k tokens, buy-in/pot2,500, winner-takes-all, three months ending Feb25 2027, all sports, matchupsOff, HouseClosed, stimulusOff; STATUS Alive. Attempts to change500k/5k failed in computer control and were NOT credited as executed.
- Bracket created despite “No open tournaments right now.” QA-20261125-C2 Bracket JYYR5W, free100k, one month, Info Bracket. Bets says “No tournament is attached to this league yet.” No tournament selection/attachment available in Info. BUG011.

## Computer-control recovery / gift inventory (~13:35–13:42)

Device Hub window temporarily unavailable (noWindowsAvailable/cgWindowNotFound); Xcode UI recovery unsuccessful. Reopened installed DeviceHub via Finder; maximized then switched to compact window. Coordinate touch control restored. App remained in Bracket league, no app crash inferred. AX button frames still often report offscreen; current compact coordinates used.

Ben Locker after account switching: balance2,141,400 (1000H2H+2500Pickem+2500Survivor buy-ins debited once from2,147,400); Wardrobe6 includes Midnight Cap after gift (was5). Recipient notification/card/inventory verified.

Bracket list card JYYR5W visibly shows SURVIVOR badge although Info shows Bracket; related mode-label defect added toBUG011. The rejected stimulus error banner persists onto unrelated Locker; not claimed as wallet failure.

## Friend lending acceptance and repayment (~13:45–13:47)

Fay received both Ben counter200/15%/230 and separate offer100/5%/105. Accepted offer100. Shared card became LOAN ACTIVE, 0repaid/105left; one system accepted100 row. Pay53 → 53repaid/52left, one Paid back53 row. PayAll52 → PAIDOFF, no further pay controls, system Paid back52 Loan cleared.

Ben’s player profile viewed from Fay after repayment shows2,141,405, exactly initial2,141,400 minus100 principal plus105 repayments. This is lender-account data observed in another participant’s profile, not yet a full new Ben login. Fay’s expected balance992,595; Home balance check pending. Counter200 remains pending; no acceptance credited yet.

Computer control uses compact window. Chat swipe inertia can move cards after capture; require stable visual position before touching nested actions. A swipe/tap opened QA Ben profile incidentally; no unintended money action occurred.

## Two-player league activation (~13:49)

Fay Home after paid-off friend loan:992,595, exactly992,600+100−53−52. Ben profile2,141,405 corroborates lender+5 interest. Principal/fee conserved and one card/system row per action.

Fay Join codeXXXXXX → No league uses that code. EnterWDS6YH → previews exactQA-20261125-C2 H2H and1000virtual-credit buy-in. Pay1000&Join → Joining screen. Result pending; expected Fay991,595, pot2000, roster2 thenstarts.

## Active league borrowing / betting (~13:50–13:56)

- WDS6YH joined Fay as second member. Start moved toNov25 13:49; after normal clock refresh headerRosterLocked,42daysleft and Bet enabled. Roster2, each50k; potshare1,400/600 totals2,000. Fay regular balance991,595 confirmsone1000buy-in. CreatorBen remainsmember.
- Join/newleague challenge auto reward+714XP; Level30 progress2,864/3,150, Nice dismiss. No second grant observed so far.
- Fay proposed10%stimulus5,000/member. 1/2YES, needs2of2; undo/withdraw controls. No payout withonevote; Ben vote pending.
- Borrowed1000fromHouse at0.5%flat. Wallet50k→51k; debt1,005; networth49,995; rankfell2/2. Detailed principal1000, fee5, feePaid0, repaid0/1005. Early optimistic finance briefly showed0owed untilloanlistenercaughtup; converged correctly.
- Peer request formfilled2000/10% noteQA-20261125-C2peer2000, payoff2200; NOTsubmitted yet.25001max input tested but submission gate not fully observed.
- LeagueBet button opensGames; regular991,595balance preserved. NFLfiltershowedNFLgames. QuickviewGB@LARToday20:00SoFi, marketGB2.20/+120,LAR1.69/−145, spreadLAR−2.5,total43.5, formandkeyplayersloaded.
- Stakezero/9visuallydisabled;51,001over51,000 showsredfieldand“That’s more than[league]holds”,disabledPlace. NativeAXincorrectlyreportsbuttonwithoutdisabledstate.
- Pasted−10→10 and1.5→15, bothbecomeenabledvalidamounts. BUG012 numericinput silently reinterprets invalid values. No such amount submitted.
- Prepared100LARleaguewallet, quoted169payout/+69, regularwallet991,595. Place tapped13:56; resultingticket/debitpendingobservation.

### Maestro continuation, 14:05–14:08 Eastern

User explicitly authorized Maestro in the emulator. All commands are local; no cloud run, app reset, reseed, or deployment.

- Fay's 2,000-token / 10% league peer request was submitted. Fresh Maestro hierarchy showed `Your request · 2,000` in WDS6YH. Recipient funding is still pending.
- Cold app restart retained Fay identity and regular balance of 991,595. Home and league list loaded. The starter tutorial appeared late after Home and intercepted the first navigation attempt; the harness now dismisses it after Home loads. Initial failed assertion was a harness/navigation failure, not evidence of a wallet failure.
- House loan: original principal 1,000 at 0.5%, total debt 1,005. `Fee Only` preview correctly allocated 5 to interest and 0 to principal. Submitting `Repay 5` once produced 1,000 remaining debt and a saved screenshot. Full principal repayment is the next operation; not yet certified here.

### Bank repayment and league-chat retest, 14:08–14:10

- Full principal repayment preview allocated 0 interest / 1,000 principal. Submit once showed `Paid Off`, with no Repay button. League chat gained exactly one system row for each payment (5 and 1,000); second row says paid off. Screenshots: c2_bank_fee_paid.png and c2_bank_paid_off.png.
- WDS6YH Chat displayed correct peer request, House loan, stimulus, join and bet system cards. The league bet card shows LAR 1.70x / -143 (current refreshed quote); this differs from the earlier quick-view 1.69x before placement. Exact ticket inspection still needed before judging stale-odds handling.
- Typed `QA-20261125-C3 LEAGUE-FAY1 emoji`. Screenshot c3_league_keyboard.png confirms keyboard covers composer/Send (BUG-003). Maestro hideKeyboard could not dismiss it. Pressing Enter cleared the composer. After Loans→Chat navigation the marker was absent; all server-generated rows remained. Screenshot c3_league_after_enter.png. Recipient verification pending; BUG-006 remains open. No repeated blind send.

### Recipient verification on Ben, 14:13

Ben signed in successfully after dismissing the iOS Save Password prompt. Identity explicitly asserted before navigating. WDS6YH Chat showed Fay's exact 2,000-token request with correct 10% / 2,200 repayment terms and Lend/Counter/Pass controls, plus both House repayment system rows. The C3 text marker was absent. Screenshot c3_ben_league_chat.png confirms recipient-side BUG-006 retest. A harness failure after this screenshot was only the selector `Loans` becoming `Loans, 2 new`; no product failure inferred from that selector mismatch.

### Stimulus and peer funding on Ben, 14:14

- Ben's second yes vote completed the 2-of-2 stimulus. UI now says `Paid out so far: 5,000 tokens per member.` and `The last stimulus paid out recently. You can ask again in 7 days.` No request/vote button remained. Screenshot c3_stimulus_before_ben_vote.png captures pre-vote state.
- Ben funded Fay's exact request with one `Lend 2,000` action. Fresh hierarchy: wallet 53,000, owed 0, net worth 55,200; `QA Fay → You` 2,200 and `QA Fay owes you`, 10% flat / 2,200 total. Matches 50,000 + 5,000 stimulus - 2,000 principal, plus 2,200 asset. Screenshot c3_peer_funded_ben.png. Fay-side credit/debt and repayment still pending.

### End vote / friend loan persistence, 14:15–14:17

- Ben alone voted to end WDS6YH. UI showed 1/2 VOTES and league remained active; audit log named QA Ben: end_vote. A fresh coordinate tap withdrew it; `Vote to end season now` returned, screenshot c3_end_vote_withdrawn.png. First immediate text tap did not change state; no bug inferred from a missed automation tap.
- Ben Home regular balance 2,141,405 confirms the completed friend-loan repayment including 5 interest after fresh login.
- Ben–Fay DM: read badge 3 cleared on opening; exact partial/full repayment receipts persisted. Original 100/5% loan card instead rebuilt as an unpaid 100/10% request with reversed parties and Edit Terms/Withdraw controls. BUG-013 filed; MONEY03 is FAIL despite correct observed money movement. Screenshot c3_ben_dm_loan_repaid.png.

### Fay recipient and repayment, 14:20–14:21

Fresh Fay login, WDS6YH Loans: wallet 56,895 and debt 2,200, confirming Ben's funded principal and the 5,000 stimulus landed. Pay It Off preview allocated 200 fee / 2,000 principal. Single Repay 2,200 action left wallet 54,695; fresh hierarchy showed From QA Ben, PAID OFF, 2,200/2,200 repaid, principal left 0, fee paid 200. House card separately retained 1,005/1,005 repaid. Screenshots c3_fay_peer_received.png and c3_fay_peer_paid_off.png. Ben's final loan receipt/balance still needs fresh check.

Fay Bets shows exactly one open LAR league bet, stake 100, price -143, payout 170; recipient Ben saw the same -143 and Tail/Fade actions in c3_ben_league_bets.png. The accepted ticket uses 1.70x; earlier quick-view 1.69x was a prior quote. No unsupported allegation of payout mismatch.

### Moves and optional progression routes, 14:26–14:29

Maestro inline transport hit its terminal line-size limit before executing the long moves flow. Cleared that incomplete input; now all longer flows are saved YAML files and invoked by path. This was a harness fault, not an app freeze. Evidence screenshots now use absolute workspace paths; five earlier relative-path screenshots were copied into the run's screenshots folder.

- Moves: two free owned moves, Cheer and Fist Pump. Previewed Fist Pump; the stage remained white after loading and Play, confirming BUG-004 also affects Edit Moves. Removed Cheer from slot 1: count 2→1. Added it again: count 1→2, Fist Pump slot 1 / Cheer slot 2. Left route and reopened: that order was present. Full cold-restart check continues; first immediate assertion raced page load, fresh inspection showed correct order.
- Season Pass showed No Season Running. Ladder showed Ladder Opens Monday / play this week to get placed. Current populated-season tier/claim and cohort ranking branches cannot be exercised on these accounts without provisioning; empty-state routes work. Stable screenshots and back navigation checks continue.
- Crew feed showed Ben's end vote/withdrawal, lending and settings activities. Reacted on the tagged league activity, then Reply in league chat opened global Messages with the correct WDS6YH selected. That screen showed the peer loan PAID OFF at correct 10% / 2,200 and correct Ben→Fay parties. No quoted composer was shown for activity replies; source currently implements this control as navigation only. Reaction persistence still needs recipient/readback evidence.

### Cold restart and progression, 14:29–14:30

Saved flow c3_56_progression.yaml completed all 27 commands. Fay session survived stop/launch; Fist Pump slot 1 and Cheer slot 2 remained after the cold restart. Stable Season Pass and Ladder empty states were asserted and screenshotted. Levels/challenge screen captured; Trophy Case showed 3/13 achievements (Level 5, Level 10, Level 25), no league trophies and named locked achievements. Pin/locked denial checks follow separately.

### Saved settings and restoration, 14:33–14:35

- Cold-restarted Settings retained American selected and Friends banners muted. Six banner types were each toggled and restored; all now on. Odds preference restored to original Decimal.
- Favorite Teams reopened with exactly Atlanta Falcons, Baltimore Ravens, Buffalo Bills, Carolina Panthers as selected removable chips. These survived cold restart and account switching, and were reflected by Fay's earlier league-row team chips. Removed all four, saved, reopened: none of the four Remove controls remained. Original empty favorite-team preference restored. Earlier five-team cap/sixth disabled and remove/search checks are in prior continuation sections.
- Daily cap remained 5/day selected after cold restart. Live Sweat Alerts and Quiet Hours both remained 0, matching Fay changes and distinct from Ben's untouched 1 values. Restored both to original on; screenshot c3_alerts_restored.png. Daily cap stays 5 temporarily for boundary testing, then must restore No Limit.
- Regular Games header 991,595 confirms regular wallet did not change from league repayment/stimulus/parlay actions. Decimal setting is now active for quote comparison.

### Stake boundaries and minimum accepted bet, 14:36–14:40

Fay regular-credit GB slip at current quote 2.19x. Invalid 0 and 9 stakes showed minimum-10 validation; 991,596 against 991,595 available showed over-balance validation. No debit/ticket before valid submission. Screenshots c3_stake_zero.png, c3_stake_nine.png, c3_stake_over_balance.png. The numeric keyboard's Done toolbar overlaps the slip footer; initial tap hit the toolbar rather than Place Bet. Dismissing with Done makes validation reachable; c3_betslip_keyboard.png saved. Do not misreport the first missed tap as backend accepting/rejecting a stake.

Valid 10-credit GB bet: regular balance 991,595→991,585; Games open count 1→2 (one prior league ticket plus the new regular ticket). Accepted ticket's persistence/detail still to check. The 5/day cap remains active: a saved flow is now placing three additional minimum bets, then trying the next placement to verify rejection. Do not blindly rerun that fixture-specific flow.

Maestro start-device created and launched a separate iPhone-17e/iOS27 simulator, UUID 791b37ed-c29e-4d8b-a17e-30df9a4bd933. App installation/launch there has not been verified. The main 18 Pro remains the explicit target of all money actions.

### Daily cap reached and rejected, 14:42–14:46

Three further 10-credit GB straight bets eventually committed, regular balance 991,585→991,575→991,565→991,555. Two intermediate flow failures were missed keyboard Done taps: fresh wallet readback determined exactly how many bets committed before resuming. No entire mutation flow was blindly replayed.

At 991,555, the next 10-credit attempt was rejected with `You've hit your daily limit of 5 picks. It resets at midnight ET.` Fresh hierarchy retained 991,555 and 5 open bets (four regular GB tickets plus one league LAR ticket). This confirms ordinary/league picks share the cap, and the failed attempt did not add a persisted ticket or debit. c3_five_picks.png and c3_cap_denied_persisted.png record the boundary. Group-parlay enforcement is now under test with a separate 10-token attempt; do not assume it is blocked or successful before readback.

The numeric keyboard's floating Done pill can intercept the right side of Place Bet. Fresh screenshot-grounded coordinate taps dismissed it; keyboard-free primary actions worked. See c3_keyboard_stuck.png. A passing tap command alone is not a completed betting action; read balances and tickets.

### Group cap bypass and restored settings, 14:48–14:49

A 10-token VFK first leg created a second group ticket despite the confirmed 5/day cap. Screenshot shows two tickets: new VFK 6.00x with Fay stake 10; original MISS 2.89x with Fay stake 250. League wallet 54,435 confirms the additional debit. BUG-015 filed. Candidate game changed naturally from MISS to VFK as time advanced; the initial missing-MISS selector was a harness issue, not a failed submission. The original MISS ticket is now past its first leg kickoff, useful for late-action denial checks.

Restored Daily Pick Limit to No Limit and asserted selected state, screenshot c3_limit_restored.png. Fay is now signed out; existing Ben sign-in is running for group rider/loan final recipient checks. A read-only attempt to resolve QA UIDs with default Firebase credentials failed before obtaining credentials; no remote reads/writes were performed and temporary helper was removed. Device checks remain the evidence source.

### Ben recipient repayment and group contribution, 14:51–14:52

Ben WDS6YH Loans now showed wallet 55,200 and the Fay peer card PAID OFF, 2,200/2,200 repaid. This is the fresh lender-side receipt of Fay's full repayment; both account balances/cards converge for this league loan. Screenshot c3_ben_peer_repaid.png.

Ben then rode the new VFK ticket for 10: wallet 55,200→55,190; two riders visible (Ben stake 10, Fay). Added BRU as a separate leg, correctly attributed QA Ben; Fay retained credit for VFK. Combined price caps at 20.00x even though 6.00×3.39 exceeds 20. Ben had no Lock Ticket control because Fay is creator. Screenshots c3_ben_riding.png and c3_ben_added_leg.png. Original MISS ticket still shows Ride 250 although its first leg has started; one late-ride attempt is now running, and must be judged by readback/error rather than tap completion.

### Late group action rejected, 14:52

Ben tapped Ride 250 on the old MISS ticket after kickoff. Screenshot c3_late_ride_attempt.png shows `A leg on this parlay has already kicked off.`, wallet still 55,190, original ticket still one rider (Fay). Correct backend rejection and no extra debit. Ben's new two-leg VFK/BRU ticket remained open with both riders. Fay signed in successfully at 14:54 and creator-lock verification is now running.

### Creator lock and friend counter readback, 14:54–14:55

Fay saw Ben's shared contribution and successfully locked the new VFK/BRU ticket. LOCKED appeared; Lock Ticket disappeared. Screenshot c3_fay_ticket_locked.png. Fresh Fay DM readback shows the 100-at-5% friend loan correctly PAID OFF and original 200 request correctly COUNTER OFFER at 15%, 230 owed, with Accept 200/Counter/Decline. This narrows BUG-013: incorrect fallback was observed on Ben earlier, but it is not universal/permanent on every account. Recheck Ben after allowing live data to settle before asserting persistence duration. The false fallback screenshot remains valid evidence; its root/live-read failure is still unconfirmed.

### Friend counter acceptance/repayment and expanded local checks, 14:56–15:01

- Accepted Fay's 200-credit request countered by Ben at 15%. Two rapid taps (80 ms apart) produced one `Loan accepted: 200 sent, 230 to pay back` receipt, one +200 wallet increase (991,555→991,755), and active card 15% / 230 owed. No unintended duplicate principal transfer observed. This UI burst is not proof of true concurrent Firestore transaction contention.
- Pay All 230 produced one cleared receipt; regular wallet 991,755→991,525. Original counter card now PAID OFF at correct terms. Ben's fresh final regular balance/readback still needs checking (expected 2,141,435).
- Incoming original BEN2 message long-press exposed six reaction controls plus Reply to message and Report message. Opening the tray caused the list to jump toward newer messages; scrolling back recovered the tray. Source messages.tsx unconditionally scrolls to end on content size/layout changes, a candidate scroll-position bug needing a closed-tray before/after retest. Do not yet count it as an independent confirmed bug.
- Added functions/test/qaLeagueMatrix.test.ts: 375 supported stack/buy-in/prize/duration combinations, four bank rate/interval extremes, six mode/cadence settings and one invalid-boundary group. Actual callable create/join replay and pot/wallet conservation checked in fake Firestore. Full local suite now 689 passed, 0 failed/skipped, exit 0; backend-extended.log. These do not substitute for deployed rules or real contention tests.

### Context controls, preserved draft, and lender balance, 15:03–15:06

Incoming message tray showed all six reactions, Reply to message and Report message. Report sheet showed six categories and Cancel; cancel preserved the typed QA draft. Outgoing FAY1 long-press showed reactions and Reply only, with no Report; reply quote and cancelling the reply also preserved the exact draft. The draft was erased without sending. Opening older trays jumped to newer messages in both directions (BUG-016); scrolling back recovered them. Saved c3_draft_context_before.png, c3_context_after_open.png, c3_outgoing_actions_draft.png, c3_reply_draft.png and c3_report_sheet.png.

Opened Ben's player card as Fay: FRIEND, @qa_ben, Level 30, one-day streak and regular balance 2,141,435. That is +30 relative to Ben's pre-counter balance, confirming the full 230 repayment to lender. No remaining friend debt in either of the two tested loans. Ben profile also said NOTHING EQUIPPED YET while chat thumbnails show the same pink Santa-hat portrait seen for several accounts; treat portrait/outfit mismatch as an observation until avatar metadata/visual cross-check resolves it.

### Paused at user's request

Latest ledger: 12 PASS, 11 FAIL, 14 BLOCKED, 69 NOT RUN/partial (106 total). Finalized-case pass rate is 12/23 = 52.2%; overall confirmed passes 12/106 = 11.3%. Local backend suite remains 689/689 passing.

Fay blocked Ben through the profile: cancel confirmation first, then confirmed Block. Settings showed QA Ben with Unblock, and restored alert switches remained on. Do not forget to complete reverse-account denial checks, unblock and re-friend to restore the valid test friendship. Both friend loans were already fully repaid. Latest Fay regular balance 991,525; Ben regular 2,141,435; league wallets Fay 54,435 and Ben 55,190. VFK/BRU group ticket locked by Fay; old MISS single-leg ticket remains open. All prior preference restorations complete except dance order (Fist Pump/Cheer) and pinned Level 25 trophy, which still need profile/restart validation and restoration.

Flow c3_121_blocked.yaml partially executed and failed locating the H2H league card after cold restart/opening Messages. Do not replay money flows. Current UI needs fresh inspection on resume; last known account Fay with Ben blocked. Maestro MCP runner was stopped with Ctrl-C after the user paused. No app reset, reseed or product fixes. Continue every unblocked remaining branch; do not treat the partial ledger as full QA completion.
