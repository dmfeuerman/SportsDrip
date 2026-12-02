import "./setup";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { call, clock, db, notifications, seedUser } from "./helpers";
import { sendFriendRequest, respondFriendRequest, removeFriend, listFriends } from "../src/callable/friends";
import { blockUser, unblockUser } from "../src/callable/account";

beforeEach(() => {
  db.reset(); clock.set(Date.UTC(2026, 10, 25, 17));
  seedUser("ann", 1000, "QA Ann"); seedUser("ben", 1000, "QA Ben"); seedUser("eve");
});
const request = () => call(sendFriendRequest, "ann", { toUid: "ben" });
const respond = (accept: boolean) => call(respondFriendRequest, "ben", { fromUid: "ann", accept });

test("request reaches recipient only; retries do not duplicate it", async () => {
  await request(); await request();
  assert.equal(db.list("friendRequests/").length, 1);
  assert.equal(db.read("friendRequests/ann_ben")!.status, "pending");
  assert.equal(notifications("ben").filter(n => n.type === "friend_request").length, 1);
  assert.equal(notifications("ann").length, 0);
  assert.equal(db.read("friendships/ann_ben"), undefined);
});
test("accept creates one shared friendship visible to both accounts", async () => {
  await request(); await respond(true); await respond(true);
  assert.deepEqual(db.read("friendships/ann_ben")!.users, ["ann", "ben"]);
  for (const [uid, other] of [["ann", "ben"], ["ben", "ann"]]) {
    const result = await call<{friends: {uid:string}[]}>(listFriends, uid!, {});
    assert.deepEqual(result.friends.map(f => f.uid), [other]);
  }
  assert.ok(notifications("ann").some(n => n.type === "friend_accepted"));
});
test("crossed requests become a friendship without double pending", async () => {
  await request(); await call(sendFriendRequest, "ben", { toUid: "ann" });
  assert.equal(db.read("friendRequests/ann_ben")!.status, "accepted");
  assert.equal(db.list("friendships/").length, 1);
});
test("decline creates no friendship and allows a new request", async () => {
  await request(); await respond(false);
  assert.equal(db.read("friendRequests/ann_ben")!.status, "declined");
  assert.equal(db.list("friendships/").length, 0);
  await request(); assert.equal(db.read("friendRequests/ann_ben")!.status, "pending");
});
test("a stranger cannot accept someone else's request", async () => {
  await request();
  await assert.rejects(() => call(respondFriendRequest, "eve", { fromUid: "ann", accept: true }));
  assert.equal(db.read("friendRequests/ann_ben")!.status, "pending");
  assert.equal(db.list("friendships/").length, 0);
});
test("remove clears both sides and allows re-friending", async () => {
  await request(); await respond(true);
  await call(removeFriend, "ben", { otherUid: "ann" });
  assert.equal(db.list("friendships/").length, 0);
  assert.equal(db.list("friendRequests/").length, 0);
  await request(); await respond(true); assert.equal(db.list("friendships/").length, 1);
});
test("self and nonexistent targets are rejected without writes", async () => {
  for (const toUid of ["ann", "missing"]) await assert.rejects(() => call(sendFriendRequest, "ann", { toUid }));
  assert.equal(db.list("friendRequests/").length, 0);
});
test("blocking prevents requests in both directions, unblocking restores requests", async () => {
  await call(blockUser, "ann", { otherUid: "ben" });
  await assert.rejects(request);
  await assert.rejects(() => call(sendFriendRequest, "ben", { toUid: "ann" }));
  await call(unblockUser, "ann", { otherUid: "ben" });
  await request(); assert.equal(db.read("friendRequests/ann_ben")!.status, "pending");
});
