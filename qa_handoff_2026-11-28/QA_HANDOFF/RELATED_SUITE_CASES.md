# Original related suite cases

These retain original IDs. See FOCUSED_RETESTS.md for historical status, exact failure reruns and current prerequisites. Inclusion here does not mean a case failed.

ACC07 — Session isolation: A → sign out → B → verify B profile, balances, inventory, messages, notifications, and league list; no A-only content flashes or remains → sign back into A → verify A data restored.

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

DM10 — Block: using disposable friendship, A blocks B → verify friend removal, hidden messages, and denied sends/requests both directions → unblock via Settings → verify re-friending works. Verify whether old history reappears according to current design.

DM11 — Push: with B on a real push-capable device and app backgrounded, A sends a unique message → verify one push, correct sender/preview, tap opens correct thread. Simulator-only observation cannot pass physical-device push.

LC01 — A enters QA league chat → sends `QA-<run>-LEAGUE-A1` → switch B → same league chat → verify exact text/sender/order once → B replies → switch A → verify quote and reply persisted.

LC02 — B reacts to A1 → A sees count → B switches/removes → A sees updated state. Third account outside league cannot read/write/react.

LC03 — Multiline, emoji, whitespace and maximum length → correct recipient content and safe input; keyboard never covers composer/send.

LC04 — + → send dance move → B sees correct looping avatar; older rows fall back sensibly; close preview returns to same scroll location.

LC05 — + → loan request → B sees card with correct borrower/terms; action updates shared card and wallets once; outsider cannot fund/action.

LC06 — System/bet/pick messages → readable and link to correct record; hidden picks remain hidden until designated time.

LC07 — Background push to physical B device → correct league/sender and tap destination; active-thread suppression and unread clearing behave correctly.

MONEY03 — Offer friend loan → B accepts → correct principal transfer and fixed interest owed; retry acceptance no duplicate → repay partially/full → both balances, remaining debt and card converge.

MONEY04 — Request friend loan → B counteroffers → A accepts terms → correct shared state; decline/cancel and unauthorized actions do not transfer funds.

NOT02 — With real test device, verify friend request, accepted request, DM, reaction, league chat, credit received, loan and bet-settled pushes separately; record app foreground/background state.

SEC02 — In isolated Firebase Auth/Firestore emulators, use A/B/C client identities to test DM participant-only reads/writes, own reaction keys, sender spoofing, blocked pairs, league membership and hidden picks. Admin SDK/fake database tests cannot pass this case.

U06. In a controlled offline test, try a read and a write; verify clear pending/error behavior and no duplicate after reconnect. Record whether the action was committed.
