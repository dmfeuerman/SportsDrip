# Device QA execution ledger — 2026-11-25

Continuing device execution from 12:28 Eastern; latest evidence is in CONTINUATION.md. **The full suite is not complete.** Every named case is listed; NOT RUN includes partial cases without complete execution evidence. Backend results are separate. See BUGS.md for reproduction steps and timeline.

## Environment

Device Hub / iPhone 18 Pro / iOS 27.0; installed On The House v1.0.0. Build number not exposed. Local source commit 8557349fa7ef15003ee2b11cc77b19e6543af1f3 with existing dirty work. Local Firebase project housemoney-e9991; installed target not independently exposed. No deploy/reset/reseed.

## Backend check

Original baseline: 303 passed. Expanded suite: **689 passed, zero failed/skipped**, npm test exit 0. Evidence: backend-extended.log. Added QA league matrix tests; uses fake Firestore, not device or deployed-rule proof.

## Device cases

| Case | Status | Evidence / remaining work |
|---|---|---|
| ACC01 | NOT RUN | Existing sign-in: launch app  — full case not yet executed. |
| ACC02 | PASS | Wrong QA Ann password rejected with friendly error; corrected password signed in. |
| ACC03 | PASS | Empty credentials and malformed email rejected with friendly errors; corrected existing QA Ben login. See CONTINUATION.md. |
| ACC04 | NOT RUN | New signup, if required/approved: choose unique QA identity  — full case not yet executed. |
| ACC05 | NOT RUN | Tutorial: open fresh-account starter kit  — full case not yet executed. |
| ACC06 | NOT RUN | Tutorial gift: claim once  — full case not yet executed. |
| ACC07 | NOT RUN | Repeated Ann/Ben/Fay switches verified identities and differing balances/league lists; complete no-flash inventory/notification audit not completed. |
| ACC08 | NOT RUN | Referral: use a fresh eligible QA account and A's valid code  — full case not yet executed. |
| ACC09 | BLOCKED | No irreversible deletion approval; no disposable new account deleted. |
| ACC10 | BLOCKED | Apple and Google sign-in unavailable per user. |
| DM01 | PASS | Ben→Fay request created via app; Fay received/accepted; Ben then saw Fay in DM chips, challenge friend count 2→3, Squad Up trophy. Ann–Ben malformed fixture tracked separately in BUG-007. |
| DM02 | PASS | Valid Ben–Fay friendship: Fay sent exact FAY1 marker at 12:57; after sign-out/in Ben saw it once at 13:00. Ann–Ben fixture-specific failure remains BUG-001/007. Cold-process restart variant not executed. |
| DM03 | PASS | Ben received FAY1; replied with correct original quote; after account switch Fay saw exact BEN2 and quote. Both messages persisted through sign-out/in. Cold-process restart not executed. |
| DM04 | PASS | All six emojis replaced one selected reaction; tapping selected removed it. Ben account switch verified BEN2 final removal, original Ben reaction on FAY1 intact. |
| DM05 | PASS | Whitespace Send disabled; exact multiline + emoji and 500-character payload received once on Ben; extra typed character ignored at 500. CONTINUATION.md. |
| DM06 | NOT RUN | Retry/reconnect: offline during a marked send  — full case not yet executed. |
| DM07 | NOT RUN | Thread isolation: sign in C  — full case not yet executed. |
| DM08 | NOT RUN | Invalid Ann–Ben fixture failed (BUG-005/007). Valid Ben→Fay Cheer arrived; character rendered. Full animation-loop, unowned, retry-key and separate-send checks remain. |
| DM09 | FAIL | Incoming six reactions + Reply/Report; outgoing six reactions + Reply only. Report cancel and reply cancel preserve typed draft. Opening older trays jumps to latest messages (BUG-016); manual scroll recovers controls. |
| DM10 | NOT RUN | Block: using disposable friendship, A blocks B  — full case not yet executed. |
| DM11 | BLOCKED | No physical push-capable recipient device used. |
| FR01 | PASS | qa_fay returned QA Fay after loading; qa_nobody_20261125 returned stable empty state; clearing restored friend list. |
| FR02 | NOT RUN | Ben→Fay request arrived, accepted, friendship visible both accounts. Decline/re-request branch remains unexecuted. |
| FR03 | NOT RUN | Crossed requests A — full case not yet executed. |
| FR04 | NOT RUN | Attempt self-request and unknown target  — full case not yet executed. |
| FR05 | NOT RUN | Remove QA friend  — full case not yet executed. |
| FR06 | NOT RUN | Open friend, pending requester, league-only member, and stranger profiles  — full case not yet executed. |
| FR07 | NOT RUN | Friends pagination/list refresh  — full case not yet executed. |
| HOME01 | NOT RUN | Verify balance, handle, level, streak, and featured game match profile/levels; refresh and — full case not yet executed. |
| HOME02 | NOT RUN | Daily pick  — full case not yet executed. |
| HOME03 | NOT RUN | Flash pick  — full case not yet executed. |
| HOME04 | NOT RUN | Weekly quests  — full case not yet executed. |
| HOME05 | NOT RUN | Ann started all three timers at 12:48. Bronze is now mature and its claim remains to execute; Silver/Gold time branches still waiting. Early Gold claim disabled. |
| HOME06 | NOT RUN | Reward video / win-back  — full case not yet executed. |
| HOME07 | NOT RUN | Crew feed  — full case not yet executed. |
| HOME08 | NOT RUN | XP challenge, next-action, weekly recap, and streak cards  — full case not yet executed. |
| BET01 | NOT RUN | Games board: open each sport and date/filter; verify upcoming/live/final states, team iden — full case not yet executed. |
| BET02 | NOT RUN | Open game details/quick view  — full case not yet executed. |
| BET03 | PASS | Ben straight 100-credit LAR 1.72x bet; exactly 100 debited; one open ticket, 172 potential payout, persisted through navigation. |
| BET04 | NOT RUN | Zero-stake validation passed, minimum 10 credits. Other boundaries not executed on device. |
| BET05 | NOT RUN | Pre-kickoff cancellation refunded 100 once and emptied Open. Post-kickoff/duplicate branch device checks not executed. |
| BET06 | NOT RUN | Ann free GB selection locked; one open bet; balance unchanged. Duplicate-day/settled payout requires additional checks. |
| BET07 | NOT RUN | Slip parlay  — full case not yet executed. |
| BET08 | FAIL | Entered stake 0 created a 250-token group parlay, debiting Fay 54,695→54,445 (BUG-014). Shared rider/add-leg/lock branches continue. |
| BET09 | BLOCKED | No deterministic isolated emulator game fixtures; did not modify real events or force settlement. |
| BET10 | NOT RUN | Bets open/settled filters and breakdown  — full case not yet executed. |
| BET11 | NOT RUN | Streak wager  — full case not yet executed. |
| LG01 | FAIL | Created Bankroll DG7WRL, H2H WDS6YH, Pickem7E2ZSE, SurvivorLH78H2, BracketJYYR5W; Bracket allowed without tournament and cannot be played (BUG011). Persisted rules recorded in CONTINUATION.md. |
| LG02 | NOT RUN | Six local callable mode/cadence combinations persist correctly; device weekly/daily H2H modes created. Twice-weekly device picker and exact period boundary records still need checks. |
| LG03 | PASS | 375 callable combinations cover all 5 stacks × 5 buy-ins × 3 splits × 5 durations, persisted fields, create/join replay and pot conservation; invalid Full Season multi-sport rejected. Fake Firestore per allowed parameterized-case scope. Representative device creation verified separately; BUG-010/011 remain. |
| LG04 | NOT RUN | Ann joined Ben league DG7WRL through code; both members visible with 100k tokens; link/lock/rejoin branches not executed. |
| LG05 | BLOCKED | Nov 26 1 PM scheduled fixture exists; future cancellation/start transition cannot be observed yet. |
| LG06 | NOT RUN | New league standings/ranks and wallet values observed; full Matchups/Locks/cross-league live update check remains. |
| LG07 | NOT RUN | Place league bet  — full case not yet executed. |
| LG08 | NOT RUN | Pick'em: one valid pick/period, scoring and ties. Survivor: repeat team disallowed; loss/m — full case not yet executed. |
| LG09 | NOT RUN | Commissioner changes allowed rules before lock  — full case not yet executed. |
| LG10 | NOT RUN | Leave league  — full case not yet executed. |
| LG11 | NOT RUN | End vote  — full case not yet executed. |
| LG12 | NOT RUN | Side offer  — full case not yet executed. |
| LC01 | FAIL | New-league B1 absent on Ann; A1 absent on Ben; Ben global chat showed no messages. BUG-006. |
| LC02 | BLOCKED | Marked league texts did not arrive; reply/reaction round trip blocked. |
| LC03 | FAIL | Composer hidden by keyboard in both seeded/new league. BUG-003. Full input-boundary variants remain. |
| LC04 | NOT RUN | +  — full case not yet executed. |
| LC05 | NOT RUN | +  — full case not yet executed. |
| LC06 | NOT RUN | System/bet/pick messages  — full case not yet executed. |
| LC07 | BLOCKED | Requires physical recipient push validation. |
| MONEY01 | NOT RUN | Valid Ben→Fay 100 transfer: Ben 2147500→2147400; Fay 1000000→1000100; recipient card/note observed. Retry idempotency not device-tested. Ann–Ben fixture rejected correctly (BUG-007). |
| MONEY02 | NOT RUN | Reject self/nonfriend/blocked targets, invalid amount, insufficient funds, under-level/new — full case not yet executed. |
| MONEY03 | FAIL | Ben offered 100 at 5%; Fay accepted and repaid 53+52. Both regular balances conserved +5 lender interest. Fresh Ben login shows false original loan card (10%, reversed parties, open request): BUG-013. |
| MONEY04 | NOT RUN | Request friend loan  — full case not yet executed. |
| MONEY05 | NOT RUN | League bank loan enabled/disabled, rates 0.5–50%, intervals 1–168h, cooldown and borrowing — full case not yet executed. |
| MONEY06 | NOT RUN | Fay requested 2,000 at 10%; Ben saw/funded it, 53,000 wallet +2,200 asset. Fay received 2,000 and repaid 2,200; paid-off card and 54,695 wallet verified. Fresh Ben final receipt, counter and denial variants remain. |
| MONEY07 | NOT RUN | Fay proposal 1/2 did not pay; Ben second yes paid 5,000 each, both account balances verified, 7-day cooldown/no vote button. Undo/withdraw/request-disabled variations remain. |
| MONEY08 | NOT RUN | Gift owned/eligible item to QA friend  — full case not yet executed. |
| AV01 | NOT RUN | Blank Drip Shop / Moves preview blocks visual verification (BUG-004), but body/skin/hair form save/cancel metadata branches remain to execute. |
| AV02 | NOT RUN | Equip/unequip each supported slot  — full case not yet executed. |
| AV03 | NOT RUN | Catalog/prices and free starter cart (3 items, total 0) inspected; no completed checkout/paid item purchase. |
| AV04 | FAIL | Cheer/Fist Pump preview controls work but stage stays blank (BUG-004). Remove/add/reorder 2 owned moves persisted through cold restart. Four-move ownership/cap branches remain. |
| AV05 | NOT RUN | Background preview/buy/equip  — full case not yet executed. |
| AV06 | BLOCKED | Real purchase prohibited; no approved purchase sandbox used. |
| AV07 | FAIL | Shop preview remained white after loading; background/reopen changed route and draft cart was gone. BUG-004; crash cause unconfirmed. |
| PROG01 | NOT RUN | Ann Levels 50765 lifetime XP, level30, 235 remaining matched Home; action/reward idempotency not device-tested. |
| PROG02 | NOT RUN | Level challenge  — full case not yet executed. |
| PROG03 | BLOCKED | Season Pass route/empty state verified twice; No Season Running on Fay. Active tiers/claims require an enabled current season fixture. |
| PROG04 | NOT RUN | Squad Up trophy appeared after Ben gained third friend; shelf count 3→4. Ladder/featured/uneared denial branches not executed. |
| PROG05 | NOT RUN | Activity/feed/recap/wrapped  — full case not yet executed. |
| SET01 | NOT RUN | Odds format toggle  — full case not yet executed. |
| SET02 | PASS | Add/remove, search empty, five-team cap/sixth disabled; exact four saved teams persisted through account switch/cold restart and league row. Removed/saved/reopened empty; original preference restored. |
| SET03 | FAIL | 5/day persisted and blocked sixth ordinary pick without debit/ticket. New 10-token group parlay bypassed that cap (BUG-015). Restored No Limit. |
| SET04 | NOT RUN | Notification categories, quiet hours and sweat alerts  — full case not yet executed. |
| SET05 | NOT RUN | Privacy page opened/read/back worked. Terms/other links not all executed. |
| NOT01 | FAIL | Ben Activity contained exact gift, loan, reaction and friend notices; Home badge cleared on opening. Gift routes to My Bets, friend loan routes to Leagues: BUG-008. Remaining route/refresh variants open. |
| NOT02 | BLOCKED | No physical push device used. |
| NOT03 | BLOCKED | Live Activity exports disabled in current source pending Apple/APNs configuration. |
| SEC01 | PASS | Authentication contracts included in 303 passing backend tests; fake Firestore only. |
| SEC02 | BLOCKED | Isolated Auth/Firestore security-rule emulator not provisioned; admin/fake tests not substituted. |
| SEC03 | BLOCKED | Requires isolated real rules emulator for tampered writes; no live balances modified outside normal UI. |
| SEC04 | BLOCKED | True concurrent Firestore transaction fixture not provisioned; fake tests do not prove contention behavior. |
| SEC05 | NOT RUN | Deep links `join`, `ref`, game/league/message notifications  — full case not yet executed. |

## Universal checks

| Case | Status | Evidence / limitation |
|---|---|---|
| U01 | NOT RUN | Main tabs, game details, My Bets, league create/join/chat/table, shop, Levels, Settings and Privacy opened; full route inventory incomplete. |
| U02 | FAIL | League keyboard covers composer; BUG-003. Other layout observations in BUGS.md. |
| U03 | NOT RUN | Fay empty league list, empty chats, populated chats, search loading/empty/results and wrong-password recovery observed; every screen/state not covered. |
| U04 | NOT RUN | Multiple sign-out/in and background/reopen checks; not every screen/setting tested after cold restart. |
| U05 | NOT RUN | iPhone 18 Pro light appearance only; small phone, dark mode and dynamic type not tested. |
| U06 | NOT RUN | Controlled offline/reconnect run not executed. |
| U07 | NOT RUN | Accessibility names inspected; nested bet Cancel absent as independent AX control (O-004); full screen-reader/dynamic-text audit not performed. |

## Resume order

1. Retest new-league text writes on DG7WRL with visible composer/keyboard workaround; obtain deployed rules/runtime errors without changing deployment. Keep BUG-006 open until explained.
2. Fix seed pair ID separately, then repair only the malformed test friendship through an explicitly authorized fixture repair; do not broad-reset shared dev data.
3. Retest failed-draft recovery, keyboard layout and shop rendering after fixes.
4. Finish every NOT RUN branch. Prioritize true-friend loan/gift flows, all league modes/rules, settings persistence, parlay/challenge round trips, progression and avatar save/equip.
5. Provision isolated Firebase rule/contended-transaction fixtures and physical-device push/purchase sandbox prerequisites for BLOCKED cases.
6. Observe timer maturity/scheduled league start before closing those cases.

The earlier backend suite stays 303/303 passing. That is independent of the incomplete device ledger and does not certify these device paths.

## Current coverage counts

14 BLOCKED, 11 FAIL, 69 NOT RUN, 12 PASS. Total: 106 cases (99 named plus 7 universal). NOT RUN includes partial execution; it is not a pass.
