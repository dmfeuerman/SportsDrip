import { APP_NAME } from "@/constants/brand";
import type { Tour, TourCtx } from "./store";

/** The free basics every player buys first. Mirrors functions/src/lib/economy.ts STARTER_ITEMS. */
export const STARTER_ITEMS = ["tee_basic_white", "shorts_basic_navy", "shoes_basic_white"];

const ownsKit = (c: TourCtx) => STARTER_ITEMS.every((id) => c.owned.has(id));
const at = (...paths: string[]) => (c: TourCtx) => paths.includes(c.path);

export const STARTER_TOUR: Tour = {
  id: "starter",
  title: "Starter kit",
  description: "Buy your first fit: the free tee, shorts and trainers.",
  icon: "tshirt-crew-outline",
  hidden: true,
  steps: [
    { route: "/", scene: "cold", title: "BRRRRR", body: "You must be cold. Let's buy some clothes." },
    {
      target: "tab:avatar",
      press: true,
      title: "Open your Locker",
      body: "The Locker tab is home base for your character: outfit, moves and the Drip Shop.",
      doneWhen: at("/avatar", "/customize", "/checkout"),
      skipWhen: ownsKit,
    },
    {
      target: "locker.shop",
      press: true,
      title: "Head to the Drip Shop",
      body: "Clothes, dance moves and scenes all come from the Drip Shop. Press the Drip Shop button.",
      doneWhen: at("/customize", "/checkout"),
      skipWhen: ownsKit,
    },
    {
      target: "shop.starterKit",
      press: true,
      title: "Grab the starter kit",
      body: "A tee, shorts and trainers, all FREE. Press the button to put all three in your cart.",
      doneWhen: (c) => STARTER_ITEMS.every((id) => c.cart.has(id) || c.owned.has(id)),
      skipWhen: (c) => ownsKit(c) || c.path === "/checkout",
    },
    {
      target: "shop.cart",
      press: true,
      title: "Open your cart",
      body: "What you pick waits in your cart until you check out.",
      doneWhen: at("/checkout"),
      skipWhen: ownsKit,
    },
    {
      target: "checkout.pay",
      press: true,
      title: "Check out",
      body: "Press Checkout. The total is 0 credits, and your character puts the kit on straight away.",
      doneWhen: ownsKit,
    },
    {
      title: "Looking fresh!",
      body: "Warm at last. The ⋯ in your Locker has a tutorial for every screen.",
    },
  ],
};

/**
 * The first thing a new player does: a real pick with today's free bet. Runs before the
 * starter kit and takes under a minute. Every step gives way if there's no free bet to use.
 */
export const FIRST_PICK_TOUR: Tour = {
  id: "firstPick",
  title: "First pick",
  description: "Make your first pick with today's free bet.",
  icon: "ticket-confirmation-outline",
  hidden: true,
  steps: [
    {
      route: "/",
      target: "home.daily",
      press: true,
      optional: true,
      pressLabel: "Tap Use Now",
      title: "Your first pick is on us",
      body: "You get a free 2,500-credit bet every day. If it wins you keep the winnings; if it loses it costs nothing.",
      skipWhen: (c) => c.freeBetToday,
    },
    {
      target: "vault.freeBet",
      press: true,
      optional: true,
      pressLabel: "Tap a team",
      glow: ["vault.freeBet.away", "vault.freeBet.home"],
      title: "Who wins?",
      body: "Tap a team. The number is the odds: 2.00x doubles your bet.",
      advanceOn: "daily:pick",
      skipWhen: (c) => c.freeBetToday,
    },
    {
      target: "vault.freeBet.lock",
      press: true,
      optional: true,
      pressLabel: "Lock it in",
      title: "Lock it in",
      body: "You can change it until the game starts.",
      doneWhen: (c) => c.freeBetToday,
    },
    {
      route: "/",
      target: "home.compete",
      title: "You're already in a race",
      body: "Winning picks score points in the Global League, against players at your level. Join a clan and the same wins put your emblem on stadiums and attack a rival clan.",
    },
  ],
};

export const HOME_TOUR: Tour = {
  id: "home",
  title: "Home",
  description: "Your character, credits, bets, prizes and leagues.",
  icon: "home-variant-outline",
  steps: [
    { route: "/", title: "This is Home", body: "Everything about where you stand lives here. Let's take a quick lap." },
    { route: "/", target: "home.hero", title: "Your character", body: "That's you, live, in front of your scene. Tap your character to bust a move, or drag to spin it around." },
    { route: "/", target: "home.level", title: "Your level", body: "Winning, buying and inviting friends earns XP. Every level pays credits and unlocks gear. Tap the ring to see what's next." },
    { route: "/", target: "home.wallet", title: "Your credits", body: "Your bankroll for picks and drip — the same balance you see on every screen. Tap it (or your name) for your player card." },
    { route: "/", target: "home.chat", title: "Chat", body: "League chats and DMs. A dot means something's unread." },
    { route: "/", target: "home.activity", title: "Notifications", body: "Results, prizes, friend requests and challenges. A red dot means something new." },
    { route: "/", target: "home.next", optional: true, title: "Live now & up next", body: "Your bets that are live, games open for live Flash Picks, or the next big game. Tap it for the matchup." },
    { route: "/", target: "home.prizes", title: "Prize Vault", body: "Tap to open the vault. Press Start Timer on a Bronze, Silver or Gold box, come back when it's done and press Open Box for free credits. A daily streak adds a bonus." },
    { route: "/", target: "home.bets", title: "My Bets", body: "Your open bets and your record. Tap it for every ticket — open one to cancel it before kickoff. Results pop up the moment a game goes final." },
    { route: "/", target: "home.daily", optional: true, title: "Daily Free Bet", body: "Every day you open the app you get a free 2,500-credit bet. Tap Use Now, pick a side and lock it in. Keep the winnings, risk nothing. It's also in the Prize Vault under Free Bet." },
    { route: "/", target: "home.leagues", title: "Your leagues", body: "League Pulse: your best league and your rank in it. Not in one yet? Tap to join or start one." },
    { route: "/", target: "home.streak", title: "Daily streak", body: "Make a pick every day to grow your streak. A freeze covers a day you miss, and each streak day adds a bonus to your Prize Boxes and free bet. Tap it to open the vault." },
    { route: "/", target: "home.recap", title: "Weekly recap", body: "Your net credits and best hit this week. Tap it for your settled bets." },
    { route: "/", target: "home.bonus", title: "Bonus credits", body: "Watch a short video for free bonus credits, a few times a day." },
    { route: "/", title: "That's Home", body: "Try Betting & parlays next for a practice bet." },
  ],
};

/** Practice: the real board and bet slip, but nothing is staked (tourPractice()). */
export const GAMES_TOUR: Tour = {
  id: "games",
  title: "Betting & parlays",
  description: "A practice single bet and a practice parlay on real games. Nothing is staked.",
  icon: "scoreboard-outline",
  practice: true,
  steps: [
    { title: "Practice bets", body: "We'll walk through a single bet and then a parlay on real games. It's practice: nothing is staked and no bet is placed." },
    { target: "tab:games", press: true, title: "Open Games", body: "The board: every game you can bet on.", doneWhen: at("/games") },
    { route: "/games", target: "games.filters", title: "Pick a sport", body: "Filter by league — NFL, NBA, MLB, NHL, college and soccer. Live shows only games in progress." },
    { route: "/games", target: "games.balance", title: "Your credits", body: "Your bankroll. Bets only ever use credits or league tokens — never real money. Tap it for your player card." },
    { route: "/games", target: "games.featured", title: "Game of the Night", body: "The biggest game on the board, with each team's record, streak and last five. Tap the card for the full matchup: tale of the tape, injuries and who your league-mates are backing." },
    {
      route: "/games",
      target: "game.first.odds",
      press: true,
      pressLabel: "Tap a team",
      glow: ["game.first.odds.away"],
      title: "Make a pick",
      body: "Moneyline = who wins. Under each name: HOME or AWAY, the record, and a flame (winning run) or snowflake (losing run). The button is the odds: 2.00x means 1,000 credits returns 2,000. Spreads and totals sit below. Tap a team's odds — one tap opens the bet slip.",
      advanceOn: "slip:open",
    },
    { target: "slip.card", title: "Your bet slip", body: "This is the whole bet slip: your pick and its odds, how much to stake, what you could win and the Place Bet button. Add to Parlay Instead (at the bottom) starts a parlay — we'll do that next. Press Next and we'll go through it.", noDim: true },
    { target: "slip.team", title: "Your pick", body: "The team, its odds and the chance the market gives it." },
    { target: "slip.mode", optional: true, title: "Bet the book or a friend", body: "Bet the Book here, or switch to Challenge Friend to put a pot against a friend on the same game." },
    { target: "slip.edge", title: "Matchup edge", body: "Record, last five and scoring for the side you picked. Tap it to compare with the opponent." },
    { target: "slip.wallets", optional: true, title: "Pay with", body: "In a league? Pick its wallet to bet league tokens instead of credits." },
    { target: "slip.stake", press: true, pressLabel: "Enter a stake", title: "Choose a stake", body: "Type an amount or tap a quick chip. MAX bets everything in the wallet.", advanceOn: "slip:stake" },
    { target: "slip.summary", title: "What you could win", body: "Potential Payout if it lands, your profit, what you lose if it doesn't, and your balance after." },
    { target: "slip.place", press: true, pressLabel: "Place test bet", title: "Place it", body: "Press Place Test Bet. Nothing is sent. In a real bet this button reads Place Bet and locks your stake in.", advanceOn: "bet:placed" },
    { route: "/games", title: "Changed your mind?", body: "Until kickoff you can cancel any bet: tap My Bets on Home, find the bet and press Cancel — the stake comes straight back. Once the game starts the bet is locked." },


    {
      route: "/games",
      title: "Now: a parlay",
      body: "A parlay joins picks from different games into one ticket. Their odds multiply, so the payout jumps — but every leg has to win. You tap picks, they stack on one slip, and you set one stake for the lot.",
    },
    { route: "/games", target: "game.first.odds", glow: ["game.first.odds.away"], press: true, pressLabel: "Tap a team", title: "Leg 1 · Pick a side", body: "Tap a team (or a spread or total) on this game. The bet slip opens.", advanceOn: "slip:open" },
    { target: "slip.parlay", press: true, pressLabel: "Tap Add to Parlay", title: "Add it to the parlay", body: "Press Add to Parlay Instead. The pick goes on your parlay slip instead of being bet on its own.", advanceOn: "parlay:add" },
    { target: "parlay.pill", title: "Your parlay slip", body: "This button shows your leg count and combined odds while you build. A parlay needs at least 2 legs, from different games — and leaving the bet screens ends it." },
    { route: "/games", target: "game.second.odds", glow: ["game.second.odds.away"], press: true, pressLabel: "Tap a team", title: "Leg 2 · Another game", body: "Now pick a side on a different game. While a parlay is open, a tap highlights the pick instead of opening a slip. One pick per game.", advanceOn: "pick:selected" },
    { target: "game.second.parlay", press: true, pressLabel: "Tap Add to Parlay", title: "Add leg 2", body: "Once a parlay has started, picks can only go on it. Press Add to Parlay.", advanceOn: "parlay:add" },
    { target: "parlay.pill", press: true, pressLabel: "Open your parlay", title: "Open the slip", body: "Two legs — the button now shows the combined odds. Press it to see the whole ticket.", doneWhen: at("/parlay") },
    { route: "/parlay", target: "parlay.math", title: "The math", body: "The combined multiplier: each leg's odds multiplied together. That's the price your whole ticket pays at." },
    { route: "/parlay", target: "parlay.legs", title: "Every leg", body: "Each pick with its market, game, kickoff and odds. Tap ✕ to drop one, or add more (up to 10)." },
    { route: "/parlay", target: "parlay.stake", press: true, pressLabel: "Enter a stake", title: "One stake for the ticket", body: "Type an amount or tap a chip.", advanceOn: "parlay:stake" },
    { route: "/parlay", target: "parlay.summary", title: "Your receipt", body: "What it pays if every leg hits, your profit, what you lose if any leg misses, and your balance after." },
    { route: "/parlay", target: "parlay.how", title: "The rules", body: "Pick from different games, the prices multiply, every leg has to win. A push or canceled game just drops that leg." },
    { route: "/parlay", target: "parlay.place", press: true, pressLabel: "Place test parlay", title: "Place it", body: "Press Place test parlay. In practice nothing is sent.", advanceOn: "parlay:placed" },
    { route: "/", title: "You know betting", body: "Singles and parlays both show under My Bets on Home, and settle automatically when the games end." },
  ],
};

/** Practice: the real Create League form, then a pretend league. Nothing is created (tourPractice()). */
export const LEAGUES_TOUR: Tour = {
  id: "leagues",
  title: "Leagues",
  description: "Build a practice league and see how one works. Nothing is created.",
  icon: "trophy-outline",
  practice: true,
  steps: [
    { title: "Practice league", body: "We'll set up a pretend league so you can see every option. Nothing is created and nobody is invited." },
    { target: "tab:leagues", press: true, title: "Open Leagues", body: "Where your crew goes head to head.", doneWhen: at("/leagues") },
    { route: "/leagues", target: "leagues.join", title: "Join with a code", body: "Got a code or invite link from a friend? Join here." },
    { route: "/leagues", target: "leagues.new", press: true, pressLabel: "Tap New", title: "Start a league", body: "Press New to open the league builder.", advanceOn: "league:create:open" },
    { target: "league.templates", title: "Quick-start templates", body: "One tap sets everything up for a popular format. You can still change anything below." },
    { target: "league.name", title: "Name it", body: "We filled in “Practice League”. Friends see this name everywhere." },
    { target: "league.mode", title: "League mode", body: "Bankroll: best net worth wins. H2H League, Weekly Pick'em and Survivor Pool each score differently; the line under each one explains how." },
    { target: "league.tokens", title: "Starting tokens", body: "Everyone starts with the same stack of league tokens. They only exist inside this league." },
    { target: "league.buyin", title: "Buy-in", body: "Optional: each player puts credits in the prize pot to join." },
    { target: "league.prizes", title: "Prize split", body: "How the pot is paid out at the end — winner takes all, or top three." },
    { target: "league.sports", title: "Sports", body: "Which sports count toward this league. A Full Season league covers just one." },
    { target: "league.start", title: "Start date", body: "Longer leagues start at least a day out so friends can join. A 3-day or 1-week league starts as soon as a second player joins, and stays open to friends for its first day." },
    { target: "league.duration", title: "Length", body: "3 Days or 1 Week to start right now, 1 to 3 Months, or a Full Season that follows one sport to its final game." },
    { target: "league.bank", title: "The House", body: "Players can borrow tokens from The House at a flat rate: borrow 100 at 10%, pay back 110 — never more." },
    { target: "league.stimulus", title: "Stimulus votes", body: "If everyone's stacks run dry, any member can ask The House for a stimulus: 10–50% of the starting stack. If a majority votes yes, every member gets the same amount free — it's not a loan. At most once a week." },
    { target: "league.create", press: true, pressLabel: "Create (practice)", title: "Create it", body: "Press Create League. It's practice, so nothing is actually created.", advanceOn: "league:created" },
    { title: "Your league", body: "This is the real league screen, with your practice league in it. It's only on your phone and disappears when you leave." },
    { target: "leaguescreen.stats", title: "Where you stand", body: "Your rank, your score for this league's format, and your league tokens. League tokens are separate from your credits and only exist inside this league." },
    { target: "leaguescreen.tabs", title: "Chat, Table, Bets, Loans, Info", body: "Chat: trash talk and bet shares. Table: the standings. Bets: everyone's tickets. Loans: borrow from The House or a friend, at a set rate that never compounds. Info: the rules, the invite code, and stimulus votes." },
    { target: "leaguetab.feed", title: "Chat", body: "League chat. Trash talk, react to bets, and post your picks. When you lock in a pick you can offer a side bet: anyone here can take the other side for the credits you set, and the winner takes the pot." },
    { target: "leaguetab.standings", title: "Table", body: "The standings. Bankroll leagues rank by net worth: tokens plus open bets, minus what you owe. Other formats rank by record or points. Top of the table when the clock runs out takes the pot." },
    { target: "leaguetab.bets", title: "Bets", body: "Every league bet, yours and everyone else's. Tap one to tail it (bet the same side) or fade it (bet against it)." },
    { target: "leaguetab.bank", title: "Loans", body: "Short on tokens? Borrow from The House at the league's flat rate, or ask a league-mate for a loan at a rate you agree on. It never compounds. Stimulus votes show up here too." },
    { target: "leaguetab.info", title: "Info", body: "The league's rules: format, starting tokens, buy-in, prize split and end date, plus the invite code. The creator can change the rules here until the first bet." },
    { target: "leaguescreen.bet", optional: true, title: "Bet with league tokens", body: "Opens the board with this league's tokens selected under Pay with. Once the league starts, every bet you place here moves you up or down the table." },
    { route: "/leagues", title: "Ready when you are", body: "Press New to start a real one, or Join with a friend's code." },
  ],
};

export const FRIENDS_TOUR: Tour = {
  id: "friends",
  title: "Friends",
  description: "Find friends, chat and challenge them.",
  icon: "account-group-outline",
  steps: [
    { target: "tab:leagues", press: true, title: "Open Leagues", body: "Friends live next to your leagues.", doneWhen: at("/leagues") },
    { route: "/leagues", target: "leagues.seg", press: true, pressLabel: "Tap Friends", title: "Friends", body: "Switch to Friends. It's better with your crew.", advanceOn: "leagues:friends" },
    { route: "/leagues", target: "friends.chat", title: "Chat", body: "Message friends directly. Trash talk encouraged." },
    { route: "/leagues", target: "friends.challenges", title: "Challenges", body: "Bet a friend head to head on a game. The winner takes the pot." },
    { route: "/leagues", target: "friends.search", title: "Find people", body: "Search by username to add a friend. A flame next to a friend is your shared streak: pick on the same day to grow it." },
    { route: "/leagues", target: "friends.invite", title: "Invite friends", body: "Share your code. You both get bonus credits when they join." },
  ],
};

export const LOCKER_TOUR: Tour = {
  id: "locker",
  title: "Locker",
  description: "Your character, outfit, moves and shop.",
  icon: "hanger",
  steps: [
    { target: "tab:avatar", press: true, title: "Open your Locker", body: "Everything about your character.", doneWhen: at("/avatar") },
    { route: "/avatar", target: "locker.help", title: "Tutorials & settings", body: "The ⋯ menu replays any walkthrough and opens Settings: odds format, notifications, play limits and your account." },
    { route: "/avatar", target: "locker.stage", title: "Your stage", body: "Tap your character to dance. Pinch to zoom, drag to spin." },
    { route: "/avatar", target: "locker.cart", title: "Your cart", body: "Items you've picked but not bought yet." },
    { route: "/avatar", target: "locker.scene", title: "Scene", body: "Change what's behind your character on Home. Opens the Scenes tab of the Drip Shop." },
    { route: "/avatar", target: "locker.shop", title: "Drip Shop", body: "Buy clothes, moves and scenes with the credits you win." },
    { route: "/avatar", target: "locker.quick", title: "My Bets & Trophy Shelf", body: "Your betting record and every trophy you've earned." },
    { route: "/avatar", target: "locker.moves", title: "Style", body: "Your dance moves and favorite teams. Up to four dances on your dance button; buy more on the Moves tab of the Drip Shop." },
    { route: "/avatar", target: "locker.wearing", title: "What you're wearing", body: "Tap a slot to change it in the customizer." },
    { route: "/avatar", target: "locker.wardrobe", title: "Wardrobe", body: "Everything you own. Tap to wear, hold to customize." },
  ],
};

export const SHOP_TOUR: Tour = {
  id: "shop",
  title: "Drip Shop",
  description: "Browse, try on and buy.",
  icon: "shopping-outline",
  steps: [
    { route: "/customize", target: "shop.filters", title: "Browse", body: "Pick a tab: hats, tops, shoes, plus Moves and Scenes." },
    { route: "/customize", target: "shop.list", title: "Try it on", body: "Tap any item to try it on your character. Anything you don't own goes in your cart." },
    {
      route: "/customize",
      target: "shop.filters",
      press: true,
      pressLabel: "Swipe and tap Moves",
      title: "Dances",
      body: "Swipe the tabs over and tap Moves.",
      advanceOn: "shop:moves",
    },
    { route: "/customize", target: "shop.list", title: "Watch it first", body: "Tap any dance and your character does it on the stage, before you buy. Owned moves go on your dance button with Equip." },
    {
      route: "/customize",
      target: "shop.filters",
      press: true,
      pressLabel: "Tap Scenes",
      title: "Scenes",
      body: "Now tap Scenes, next to Moves.",
      advanceOn: "shop:scenes",
    },
    { route: "/customize", target: "shop.list", title: "See it behind you", body: "Tap any scene to see it behind your character. Buy it, then press Use to put it behind you on Home." },
    { route: "/customize", target: "shop.cart", title: "Check out", body: "Tap + to add what you're trying on to your cart, then tap the cart to buy everything at once. You wear it straight away." },
  ],
};

/** Offered in the ? menu. */
/** Pointer from the "Pick your teams" XP challenge / first-week item: opens Style in the Locker and points at Add. */
export const PICK_TEAMS_GUIDE: Tour = {
  id: "guide_teams",
  title: "Pick your teams",
  description: "Choose your favorite teams.",
  icon: "heart-outline",
  guide: true,
  steps: [
    {
      route: "/avatar",
      target: "locker.teams",
      press: true,
      pressLabel: "Tap here",
      title: "Pick your teams",
      body: "Tap here to choose up to 5 favorite teams. They show on your profile and in league standings.",
    },
  ],
};

export const TOURS: Tour[] = [HOME_TOUR, GAMES_TOUR, LEAGUES_TOUR, FRIENDS_TOUR, LOCKER_TOUR, SHOP_TOUR];
