# SportDrip QA checklist

Run top to bottom on a Release build on a real iPhone. Tick `[x]`, and note the build + date at the top of each run.

**Build:** ______  **Date:** ______  **Tester:** ______

## 0. Setup

- [ ] Server deployed: `cd functions && npm run deploy`
- [ ] Server tests green: `cd functions && npm test` (209 passing)
- [ ] Seed data: `GOOGLE_APPLICATION_CREDENTIALS=./service-account.json node scripts/seed-qa.mjs --cash`
- [ ] App built: `pnpm exec expo run:ios --device --configuration Release`
- [ ] Automated flows: `cd artifacts/mobile && maestro test .maestro` (all green)
- [ ] Second phone or simulator signed in as `qa1@sportdrip.test` / `<SUPPLY_EXISTING_QA_PASSWORD_LOCALLY>` for two-sided tests

Seeded cast: **Ann, Ben, Cat** = your friends · **Dev** = pending request to you · **Eve** = league-mate, not a friend · **Fay** = stranger.

For every screen also check: dark + light mode, small phone (SE) layout, nothing hidden behind the keyboard or home indicator, pull-to-refresh, airplane-mode error state, back/close returns to the right place.

## 1. Account

- [ ] Sign up with email: under-18 age refused, terms required, username taken → clear error
- [ ] Sign in with email, wrong password → friendly error
- [ ] Sign in with Apple
- [ ] Sign in with Google
- [ ] Onboarding / tutorial (`onboarding`, `tutorial-league`) completes, tutorial gift claimed once
- [ ] Referral link `sportdrip://ref/CODE` credits both players once
- [ ] Sign out, sign back in: data intact
- [ ] Delete account (Settings): account gone, can't sign in

## 2. Home

- [ ] Balance, streak, level shown and match Settings/Levels
- [ ] Daily pick / flash pick: make one, can't make twice, settles
- [ ] Quests (weekly): progress updates, claim pays once
- [ ] Prize boxes: open, double, reset; rewards land in balance/locker
- [ ] Win-back box / ad reward (`admobReward`): reward once per ad
- [ ] Chat button shows unread badge; opens Messages
- [ ] Sponsored cards: render, no AdMob validator warnings (video ads full width)

## 3. Games and betting

- [ ] Games board loads all sports, live games marked live, scroll keeps position when ads load
- [ ] Game detail (`game/[id]`): odds, insights, quick view
- [ ] Place a straight bet: balance drops by stake, bet appears in Bets
- [ ] Free bet: uses free credit, not balance
- [ ] Parlay: add legs, odds multiply, place; cancel before lock
- [ ] Group parlay: create, friend rides it, lock
- [ ] Cancel a bet before start; can't cancel after start
- [ ] Bet settles win / loss / push correctly (check payout math)
- [ ] Streak wager
- [ ] Bets screen: open / settled tabs, breakdown modal, comments on a bet (moderation blocks slurs)

## 4. Leagues — create (every combination the seed covers, plus by hand)

- [ ] Create each mode: Bankroll, H2H matchups, Pick'em, Survivor, Bracket
- [ ] Matchup cadence: weekly, twice-weekly, daily
- [ ] Bankroll with matchups turned on
- [ ] Each duration: 1 Month, 6 Weeks, 2 Months, 3 Months, Full Season (one sport only enforced)
- [ ] Token start: 10k / 50k / 100k / 250k / 500k
- [ ] Buy-in: 0 / 1k / 2.5k / 5k / 10k — credits deducted on create and on join; pot grows
- [ ] Prize split: winner-all, top-2, top-3
- [ ] Bank loans on/off, rate 0.5%–50%, interval 1h–168h
- [ ] Stimulus on
- [ ] Scheduled start (≥1 day out): cancelled if nobody joins
- [ ] Join by code and by link `sportdrip://join/CODE`; started league refuses joiners ("Roster locked")
- [ ] Can't rejoin a league you left

## 5. League screen (open `QA Bankroll basic`)

Header and tabs
- [ ] Rank, H2H record, tokens correct; switching leagues via chips
- [ ] Table → Standings / Matchups / Locks; thumbnails show each member's **current** character (change Ann's outfit on the second phone → updates live)
- [ ] Tap a member: profile sheet; Eve shows **Add friend**, Dev shows **Accept friend request**, Ann shows Friend + gift/credits/loan
- [ ] Bets tab: place league bet, void, side offers post/take/cancel
- [ ] Loans tab: bank loan take/repay with interest ticking; peer loan request/fund/counter/repay
- [ ] Info tab: settings editable by creator only; rules locked after first bet; vote to end season; end league
- [ ] Recap and Wrapped screens after the league ends

Chat
- [ ] Send text; composer stays above keyboard; long multi-line message
- [ ] Reply to a message, react with each emoji, report a message
- [ ] **+** → Send dance move: picker preview loops; character appears in chat dancing on a loop, no tap needed, no bubble
- [ ] Ann's seeded dance move plays; a third older one shows a still with ▶︎ and opens looping
- [ ] **+** → Request loan: card posts; another member funds it from the card
- [ ] Bet / pick / system messages readable; hidden pick reveals at kickoff
- [ ] Push notification arrives on the other phone for a league message

## 6. Messages and friends

- [ ] Friends list, search `qa_fay` (no "No one by that name" flash while searching), unknown name shows it after search
- [ ] Add by friend code; accept / decline requests; remove friend
- [ ] DM a friend: text, reply, react; push arrives
- [ ] **+** → Send dance move in DM (Ben); Ben's seeded dance move plays inline
- [ ] **+** → Send gift, credits or loan: send clothes, send credits (daily cap, 7-day/level gate on new accounts), offer and request a friend loan, accept, repay
- [ ] Block a player: messages gone, can't message you; unblock in Settings
- [ ] Challenges: create, accept, decline, cancel, settle; H2H record updates

## 7. Locker, shop, character

- [ ] Customize character (body, skin, hair); saves and shows everywhere (home, league table, chat)
- [ ] Equip / unequip items; buy item, move, background (balance drops once)
- [ ] Moves screen: loadout order, preview, buy
- [ ] Gift an item to a friend
- [ ] Checkout / purchases (sandbox account)

## 8. Progression

- [ ] Levels: XP from bets, friendships, league bets; level challenges claim
- [ ] Season pass tiers claim once
- [ ] Ladder, trophies, featured trophy on profile
- [ ] Activity feed and Feed screens load and paginate

## 9. Settings and limits

- [ ] Play limits (daily stake etc.) enforced on bet
- [ ] Sweat alerts, quiet hours toggles change pushes
- [ ] Odds format switch updates everywhere
- [ ] Legal pages open
- [ ] Favorite teams save

## 10. Notifications and live activities

- [ ] Push permission prompt, token registered
- [ ] Pushes: friend request, credits received, loan, bet settled, league message, DM, DM reaction, lock reminder
- [ ] Live Activity for a followed game starts, updates, ends

## 11. Wrap-up

- [ ] Reset seed: `node scripts/seed-qa.mjs --reset`
- [ ] File bugs with screenshot + steps + build
