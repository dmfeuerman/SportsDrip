"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.updateLeagueSettings = exports.leaveLeague = exports.joinLeague = exports.createLeague = exports.doublePrizeBox = exports.claimAdReward = exports.admobReward = exports.resetPrizeBox = exports.claimPrizeBox = exports.openPrizeBox = exports.syncProgression = exports.checkReferralCode = exports.getReferralCode = exports.purchaseTattoo = exports.purchaseBackground = exports.purchaseMove = exports.streakWager = exports.makeFlashPick = exports.claimTutorialGift = exports.claimWinBackBox = exports.sendCredits = exports.respondFriendLoan = exports.requestFriendLoan = exports.repayFriendLoan = exports.offerFriendLoan = exports.giftItem = exports.equipItem = exports.purchaseItem = exports.cancelSideOffer = exports.takeSideOffer = exports.postSideOffer = exports.cancelChallenge = exports.respondChallenge = exports.createChallenge = exports.checkMyPendingBets = exports.cancelBet = exports.placeBet = exports.removeFriend = exports.respondFriendRequest = exports.sendFriendRequest = exports.reportContent = exports.blockUser = exports.deleteAccount = exports.registerPushToken = exports.getGameInsights = exports.getPlayerProfile = exports.saveAppearance = exports.searchUsers = exports.updateAvatar = exports.createProfile = void 0;
exports.submitBracket = exports.claimSeasonTier = exports.sendTaunt = exports.devTools = exports.bundleBackgrounds = exports.bundleMoves = exports.bundleCatalog = exports.friendStreakOnPick = exports.xpOnFriendship = exports.xpOnLeagueBet = exports.xpOnLedger = exports.moderateBetComment = exports.notifyOnDmReaction = exports.pushOnLeagueMessage = exports.pushOnDirectMessage = exports.pushOnNotification = exports.dailyMaintenance = exports.lockReminders = exports.leagueSweep = exports.settleBetsSweep = exports.syncGames = exports.cancelParlay = exports.placeParlay = exports.rideParlay = exports.lockParlay = exports.addParlayLeg = exports.createGroupParlay = exports.recordChallengeAction = exports.claimLevelChallenge = exports.getLevelChallenges = exports.claimQuest = exports.getWeeklyQuests = exports.placeFreeBet = exports.makeDailyPick = exports.makePick = exports.reactToItem = exports.leagueStimulus = exports.voidLeagueBet = exports.reportResult = exports.voteEndLeague = exports.peerLoanAction = exports.requestReset = exports.requestPeerLoan = exports.repayLoan = exports.takeBankLoan = exports.placeLeagueBet = exports.endLeague = exports.inviteToLeague = void 0;
const v2_1 = require("firebase-functions/v2");
(0, v2_1.setGlobalOptions)({ region: "us-central1", maxInstances: 20 });
// Profile / identity
// Moved on-device (direct Firestore + firestore.rules):
//   checkUsername, setFeaturedTrophy, updateFavoriteTeams, setPlayLimits,
//   setAlertPrefs, unblockUser, acceptTerms, setMoveLoadout, setBackground,
//   listFriends
var profile_1 = require("./callable/profile");
Object.defineProperty(exports, "createProfile", { enumerable: true, get: function () { return profile_1.createProfile; } });
Object.defineProperty(exports, "updateAvatar", { enumerable: true, get: function () { return profile_1.updateAvatar; } });
Object.defineProperty(exports, "searchUsers", { enumerable: true, get: function () { return profile_1.searchUsers; } });
var avatar_1 = require("./callable/avatar");
Object.defineProperty(exports, "saveAppearance", { enumerable: true, get: function () { return avatar_1.saveAppearance; } });
var players_1 = require("./callable/players");
Object.defineProperty(exports, "getPlayerProfile", { enumerable: true, get: function () { return players_1.getPlayerProfile; } });
var insights_1 = require("./callable/insights");
Object.defineProperty(exports, "getGameInsights", { enumerable: true, get: function () { return insights_1.getGameInsights; } });
var push_1 = require("./callable/push");
Object.defineProperty(exports, "registerPushToken", { enumerable: true, get: function () { return push_1.registerPushToken; } });
var account_1 = require("./callable/account");
Object.defineProperty(exports, "deleteAccount", { enumerable: true, get: function () { return account_1.deleteAccount; } });
Object.defineProperty(exports, "blockUser", { enumerable: true, get: function () { return account_1.blockUser; } });
Object.defineProperty(exports, "reportContent", { enumerable: true, get: function () { return account_1.reportContent; } });
// Social graph
var friends_1 = require("./callable/friends");
Object.defineProperty(exports, "sendFriendRequest", { enumerable: true, get: function () { return friends_1.sendFriendRequest; } });
Object.defineProperty(exports, "respondFriendRequest", { enumerable: true, get: function () { return friends_1.respondFriendRequest; } });
Object.defineProperty(exports, "removeFriend", { enumerable: true, get: function () { return friends_1.removeFriend; } });
// Economy
var bets_1 = require("./callable/bets");
Object.defineProperty(exports, "placeBet", { enumerable: true, get: function () { return bets_1.placeBet; } });
Object.defineProperty(exports, "cancelBet", { enumerable: true, get: function () { return bets_1.cancelBet; } });
Object.defineProperty(exports, "checkMyPendingBets", { enumerable: true, get: function () { return bets_1.checkMyPendingBets; } });
var challenges_1 = require("./callable/challenges");
Object.defineProperty(exports, "createChallenge", { enumerable: true, get: function () { return challenges_1.createChallenge; } });
Object.defineProperty(exports, "respondChallenge", { enumerable: true, get: function () { return challenges_1.respondChallenge; } });
Object.defineProperty(exports, "cancelChallenge", { enumerable: true, get: function () { return challenges_1.cancelChallenge; } });
var sideOffers_1 = require("./callable/sideOffers");
Object.defineProperty(exports, "postSideOffer", { enumerable: true, get: function () { return sideOffers_1.postSideOffer; } });
Object.defineProperty(exports, "takeSideOffer", { enumerable: true, get: function () { return sideOffers_1.takeSideOffer; } });
Object.defineProperty(exports, "cancelSideOffer", { enumerable: true, get: function () { return sideOffers_1.cancelSideOffer; } });
var shop_1 = require("./callable/shop");
Object.defineProperty(exports, "purchaseItem", { enumerable: true, get: function () { return shop_1.purchaseItem; } });
Object.defineProperty(exports, "equipItem", { enumerable: true, get: function () { return shop_1.equipItem; } });
var gifts_1 = require("./callable/gifts");
Object.defineProperty(exports, "giftItem", { enumerable: true, get: function () { return gifts_1.giftItem; } });
var friendMoney_1 = require("./callable/friendMoney");
Object.defineProperty(exports, "offerFriendLoan", { enumerable: true, get: function () { return friendMoney_1.offerFriendLoan; } });
Object.defineProperty(exports, "repayFriendLoan", { enumerable: true, get: function () { return friendMoney_1.repayFriendLoan; } });
Object.defineProperty(exports, "requestFriendLoan", { enumerable: true, get: function () { return friendMoney_1.requestFriendLoan; } });
Object.defineProperty(exports, "respondFriendLoan", { enumerable: true, get: function () { return friendMoney_1.respondFriendLoan; } });
Object.defineProperty(exports, "sendCredits", { enumerable: true, get: function () { return friendMoney_1.sendCredits; } });
var winBack_1 = require("./callable/winBack");
Object.defineProperty(exports, "claimWinBackBox", { enumerable: true, get: function () { return winBack_1.claimWinBackBox; } });
var tutorial_1 = require("./callable/tutorial");
Object.defineProperty(exports, "claimTutorialGift", { enumerable: true, get: function () { return tutorial_1.claimTutorialGift; } });
var flash_1 = require("./callable/flash");
Object.defineProperty(exports, "makeFlashPick", { enumerable: true, get: function () { return flash_1.makeFlashPick; } });
var streakWager_1 = require("./callable/streakWager");
Object.defineProperty(exports, "streakWager", { enumerable: true, get: function () { return streakWager_1.streakWager; } });
var moves_1 = require("./callable/moves");
Object.defineProperty(exports, "purchaseMove", { enumerable: true, get: function () { return moves_1.purchaseMove; } });
var backgrounds_1 = require("./callable/backgrounds");
Object.defineProperty(exports, "purchaseBackground", { enumerable: true, get: function () { return backgrounds_1.purchaseBackground; } });
var tattoos_1 = require("./callable/tattoos");
Object.defineProperty(exports, "purchaseTattoo", { enumerable: true, get: function () { return tattoos_1.purchaseTattoo; } });
var referrals_1 = require("./callable/referrals");
Object.defineProperty(exports, "getReferralCode", { enumerable: true, get: function () { return referrals_1.getReferralCode; } });
Object.defineProperty(exports, "checkReferralCode", { enumerable: true, get: function () { return referrals_1.checkReferralCode; } });
Object.defineProperty(exports, "syncProgression", { enumerable: true, get: function () { return referrals_1.syncProgression; } });
var prizes_1 = require("./callable/prizes");
Object.defineProperty(exports, "openPrizeBox", { enumerable: true, get: function () { return prizes_1.openPrizeBox; } });
Object.defineProperty(exports, "claimPrizeBox", { enumerable: true, get: function () { return prizes_1.claimPrizeBox; } });
Object.defineProperty(exports, "resetPrizeBox", { enumerable: true, get: function () { return prizes_1.resetPrizeBox; } });
var adReward_1 = require("./http/adReward");
Object.defineProperty(exports, "admobReward", { enumerable: true, get: function () { return adReward_1.admobReward; } });
Object.defineProperty(exports, "claimAdReward", { enumerable: true, get: function () { return adReward_1.claimAdReward; } });
Object.defineProperty(exports, "doublePrizeBox", { enumerable: true, get: function () { return adReward_1.doublePrizeBox; } });
// Leagues — every league mutation goes through one of these.
var leagues_1 = require("./callable/leagues");
Object.defineProperty(exports, "createLeague", { enumerable: true, get: function () { return leagues_1.createLeague; } });
Object.defineProperty(exports, "joinLeague", { enumerable: true, get: function () { return leagues_1.joinLeague; } });
Object.defineProperty(exports, "leaveLeague", { enumerable: true, get: function () { return leagues_1.leaveLeague; } });
Object.defineProperty(exports, "updateLeagueSettings", { enumerable: true, get: function () { return leagues_1.updateLeagueSettings; } });
Object.defineProperty(exports, "inviteToLeague", { enumerable: true, get: function () { return leagues_1.inviteToLeague; } });
Object.defineProperty(exports, "endLeague", { enumerable: true, get: function () { return leagues_1.endLeague; } });
Object.defineProperty(exports, "placeLeagueBet", { enumerable: true, get: function () { return leagues_1.placeLeagueBet; } });
Object.defineProperty(exports, "takeBankLoan", { enumerable: true, get: function () { return leagues_1.takeBankLoan; } });
Object.defineProperty(exports, "repayLoan", { enumerable: true, get: function () { return leagues_1.repayLoan; } });
Object.defineProperty(exports, "requestPeerLoan", { enumerable: true, get: function () { return leagues_1.requestPeerLoan; } });
Object.defineProperty(exports, "requestReset", { enumerable: true, get: function () { return leagues_1.requestReset; } });
Object.defineProperty(exports, "peerLoanAction", { enumerable: true, get: function () { return leagues_1.peerLoanAction; } });
Object.defineProperty(exports, "voteEndLeague", { enumerable: true, get: function () { return leagues_1.voteEndLeague; } });
Object.defineProperty(exports, "reportResult", { enumerable: true, get: function () { return leagues_1.reportResult; } });
Object.defineProperty(exports, "voidLeagueBet", { enumerable: true, get: function () { return leagues_1.voidLeagueBet; } });
Object.defineProperty(exports, "leagueStimulus", { enumerable: true, get: function () { return leagues_1.leagueStimulus; } });
var social_1 = require("./callable/social");
Object.defineProperty(exports, "reactToItem", { enumerable: true, get: function () { return social_1.reactToItem; } });
var picks_1 = require("./callable/picks");
Object.defineProperty(exports, "makePick", { enumerable: true, get: function () { return picks_1.makePick; } });
var dailyPick_1 = require("./callable/dailyPick");
Object.defineProperty(exports, "makeDailyPick", { enumerable: true, get: function () { return dailyPick_1.makeDailyPick; } });
Object.defineProperty(exports, "placeFreeBet", { enumerable: true, get: function () { return dailyPick_1.placeFreeBet; } });
var quests_1 = require("./callable/quests");
Object.defineProperty(exports, "getWeeklyQuests", { enumerable: true, get: function () { return quests_1.getWeeklyQuests; } });
Object.defineProperty(exports, "claimQuest", { enumerable: true, get: function () { return quests_1.claimQuest; } });
var levelChallenges_1 = require("./callable/levelChallenges");
Object.defineProperty(exports, "getLevelChallenges", { enumerable: true, get: function () { return levelChallenges_1.getLevelChallenges; } });
Object.defineProperty(exports, "claimLevelChallenge", { enumerable: true, get: function () { return levelChallenges_1.claimLevelChallenge; } });
Object.defineProperty(exports, "recordChallengeAction", { enumerable: true, get: function () { return levelChallenges_1.recordChallengeAction; } });
var parlays_1 = require("./callable/parlays");
Object.defineProperty(exports, "createGroupParlay", { enumerable: true, get: function () { return parlays_1.createGroupParlay; } });
Object.defineProperty(exports, "addParlayLeg", { enumerable: true, get: function () { return parlays_1.addParlayLeg; } });
Object.defineProperty(exports, "lockParlay", { enumerable: true, get: function () { return parlays_1.lockParlay; } });
Object.defineProperty(exports, "rideParlay", { enumerable: true, get: function () { return parlays_1.rideParlay; } });
var slipParlays_1 = require("./callable/slipParlays");
Object.defineProperty(exports, "placeParlay", { enumerable: true, get: function () { return slipParlays_1.placeParlay; } });
Object.defineProperty(exports, "cancelParlay", { enumerable: true, get: function () { return slipParlays_1.cancelParlay; } });
// Background jobs (consolidated from 17 crons down to 5)
// - syncLiveGames removed (eliminates 45s idle sleep billing every minute)
// - onGameFinal trigger removed (syncGames calls handleGameTransition directly)
// - scheduleDailyPick folded into leagueSweep
// - 12 daily/weekly/monthly/yearly jobs consolidated into dailyMaintenance
var syncGames_1 = require("./scheduled/syncGames");
Object.defineProperty(exports, "syncGames", { enumerable: true, get: function () { return syncGames_1.syncGames; } });
var settleBets_1 = require("./scheduled/settleBets");
Object.defineProperty(exports, "settleBetsSweep", { enumerable: true, get: function () { return settleBets_1.settleBetsSweep; } });
var leagues_2 = require("./scheduled/leagues");
Object.defineProperty(exports, "leagueSweep", { enumerable: true, get: function () { return leagues_2.leagueSweep; } });
// teamReminders moved on-device (artifacts/mobile/lib/localReminders.ts schedules it locally).
var reminders_1 = require("./scheduled/reminders");
Object.defineProperty(exports, "lockReminders", { enumerable: true, get: function () { return reminders_1.lockReminders; } });
var maintenance_1 = require("./scheduled/maintenance");
Object.defineProperty(exports, "dailyMaintenance", { enumerable: true, get: function () { return maintenance_1.dailyMaintenance; } });
// Side effects of committed writes (never inside a money transaction)
// challengesOnBet and challengesOnParlay removed (xpOnLedger + placeFreeBet already run autoClaimSoon)
var push_2 = require("./triggers/push");
Object.defineProperty(exports, "pushOnNotification", { enumerable: true, get: function () { return push_2.pushOnNotification; } });
var chatPush_1 = require("./triggers/chatPush");
Object.defineProperty(exports, "pushOnDirectMessage", { enumerable: true, get: function () { return chatPush_1.pushOnDirectMessage; } });
Object.defineProperty(exports, "pushOnLeagueMessage", { enumerable: true, get: function () { return chatPush_1.pushOnLeagueMessage; } });
Object.defineProperty(exports, "notifyOnDmReaction", { enumerable: true, get: function () { return chatPush_1.notifyOnDmReaction; } });
Object.defineProperty(exports, "moderateBetComment", { enumerable: true, get: function () { return chatPush_1.moderateBetComment; } });
var xp_1 = require("./triggers/xp");
Object.defineProperty(exports, "xpOnLedger", { enumerable: true, get: function () { return xp_1.xpOnLedger; } });
Object.defineProperty(exports, "xpOnLeagueBet", { enumerable: true, get: function () { return xp_1.xpOnLeagueBet; } });
Object.defineProperty(exports, "xpOnFriendship", { enumerable: true, get: function () { return xp_1.xpOnFriendship; } });
var friendStreak_1 = require("./triggers/friendStreak");
Object.defineProperty(exports, "friendStreakOnPick", { enumerable: true, get: function () { return friendStreak_1.friendStreakOnPick; } });
var bundles_1 = require("./triggers/bundles");
Object.defineProperty(exports, "bundleCatalog", { enumerable: true, get: function () { return bundles_1.bundleCatalog; } });
Object.defineProperty(exports, "bundleMoves", { enumerable: true, get: function () { return bundles_1.bundleMoves; } });
Object.defineProperty(exports, "bundleBackgrounds", { enumerable: true, get: function () { return bundles_1.bundleBackgrounds; } });
// Test data for the app's dev launch flags. Off unless DEV_TOOLS=1 or the emulator.
var dev_1 = require("./callable/dev");
Object.defineProperty(exports, "devTools", { enumerable: true, get: function () { return dev_1.devTools; } });
var taunts_1 = require("./callable/taunts");
Object.defineProperty(exports, "sendTaunt", { enumerable: true, get: function () { return taunts_1.sendTaunt; } });
var seasonPass_1 = require("./callable/seasonPass");
Object.defineProperty(exports, "claimSeasonTier", { enumerable: true, get: function () { return seasonPass_1.claimSeasonTier; } });
var brackets_1 = require("./callable/brackets");
Object.defineProperty(exports, "submitBracket", { enumerable: true, get: function () { return brackets_1.submitBracket; } });
// Apple Live Activities: off until there's an Apple Developer account and APNs key.
// Re-enable this export (and set APNS_KEY_P8 / APNS_KEY_ID / APNS_TEAM_ID) to turn them on.
// export { registerLiveActivity, pushLiveActivityOnGame } from "./callable/liveActivities";
//# sourceMappingURL=index.js.map