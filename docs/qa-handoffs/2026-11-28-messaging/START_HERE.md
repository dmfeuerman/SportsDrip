# Start here — messaging and connection QA handoff

Prepared November 28, 2026. Historical observations are from November 25; packaging these files did not rerun any test.

## Prompt for the next chat

Read START_HERE.md, FOCUSED_RETESTS.md, RELATED_SUITE_CASES.md and the historical RESULTS.md in this ZIP. Rerun the unresolved message-delivery and connection checks using Device Manager / Device Hub, with Maestro also permitted. Select the device explicitly; a physical phone was connected on November 28. Verify current device availability, installed app/build and backend before starting. Use QA accounts only and switch between accounts to prove exact messages arrive. Record each test's steps, expected/actual result, account, timestamp, device/build, screenshot and PASS/FAIL/BLOCKED/NOT RUN. Continue independent checks when one is blocked. Do not count sender-only bubbles as delivery. Preserve historical evidence. Do not deploy, reset/reseed, repair fixtures or change product code unless separately asked.

## What actually failed

- BUG-001: Ann–Ben rejected text loses the draft. Both directions failed. Network failure was not established.
- BUG-005: Ann's Cheer appeared locally but was absent on Ben. Fixture-specific; valid Ben–Fay Cheer arrived.
- BUG-006: league free text failed recipient verification in DG7WRL and WDS6YH. Root cause unresolved; system cards did arrive.
- BUG-003: league keyboard hid composer/Send, complicating text submission and blocking full input variants. This is a layout failure, not proof of network loss.
- BUG-007: source seed uses account objects instead of UIDs for friendship ID. Explains contradictory Ann–Ben friendship checks; exact deployed document not independently read. No fixture repair was performed.
- BUG-013: Ben saw a false loan fallback after login (10% request/reversed parties instead of paid 5% offer). Listener failure is a source lead; connection cause and duration were not measured.

No controlled offline/reconnect test was completed. DM06 and U06 are NOT RUN, not confirmed network bugs. DM11, LC07 and NOT02 were BLOCKED by lack of physical push validation during the historical run; a phone being connected now does not itself prove APNs or push works.

Normal Ben–Fay text, reply, reactions, multiline/emoji, 500-character delivery and Cheer did arrive. See recipient evidence. Do not report a universal messaging outage.

## Files

- FOCUSED_RETESTS.md: step-by-step reruns for all unresolved delivery symptoms and connection/push follow-up.
- RELATED_SUITE_CASES.md: original related case definitions, retaining their IDs.
- docs/AI_QA_SUITE.md: entire 106-case reusable specification, included so all tests are available later.
- docs/qa-runs/2026-11-25-device/: full historical bug report, results, timeline, recipient evidence, existing flow segments and screenshots referenced by the report.
- artifacts/mobile/.maestro/: existing device flow files. The old league-text flow checks only the sender; add recipient verification before declaring PASS.
- functions/test/: current backend test sources for use inside the project, not a standalone application. Historical 689/689 was fake-Firestore coverage, not live delivery/rules proof.
- RETEST_RESULTS_TEMPLATE.csv: blank results sheet for the next run. MANIFEST.json: file inventory and SHA-256 hashes.

## Current fixture and tool precautions

App bundle: com.dmfeuerman.mobile. Historical simulator: iPhone 18 Pro/iOS 27.0, app 1.0.0, build unavailable. November 28 physical device was iPhone 16, iOS 27.2.1, named dylan’s iPhone (2); its installed build/backend and QA identity were not confirmed. A read-only older-message action retest was started but not completed before this packaging request. No new phone pass/fail is claimed.

QA identities: Ann qa1@sportdrip.test (qa_ann), Ben qa2@sportdrip.test (qa_ben), Fay qa6@sportdrip.test (qa_fay), Cat qa3@sportdrip.test (qa_cat). Supply existing QA credentials locally; packaged copies omit the old embedded password. Do not contact real players or log out a personal account without checking the current session with the user.

At historical pause, Fay had blocked Ben. Inspect both accounts first; for ordinary delivery use an unblocked valid friendship created/accepted through the UI. Follow the user's authorization and current control-tool rules for any account changes. Do not mistake block denial for a network error. Ann–Ben is the known malformed fixture, so keep it separate from the normal control pair.

Old leagues, games, timers, balances and cards have advanced. Use new unique QA-YYYYMMDD-HHMM markers and eligible fixtures. Existing scripts are historical stateful segments, not an unattended batch: some actions can succeed before a later assertion fails. Never replay money mutations blindly. Historical screenshot paths need adapting to the current workspace; use a fresh output folder. Do not run seed/reset scripts from comments. Use Device Manager or authorized Maestro only for device control, and verify target support before using Maestro on a physical iPhone. Do not silently switch to a simulator if phone control is unavailable.

The full old suite/flow instructions are historical context; these current handoff cautions take precedence where they differ. Apple/Google login was known unavailable, not diagnosed as network failure. Purchase/season/tournament/timer/rules/concurrency blockers likewise were not connection failures; they remain documented in the full ledger.
