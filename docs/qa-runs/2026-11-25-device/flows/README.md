# Maestro execution notes for a future AI

The complete reusable test specification is `docs/AI_QA_SUITE.md`. These YAML files are evidence-producing segments of the ongoing run, not a safe unattended batch.

Before running anything, read `../RESULTS.md`, `../CONTINUATION.md` and `../BUGS.md`. Account balances, timers, loan states and game eligibility changed during this run. A failed flow may have completed earlier money actions. Read current UI and both participant balances before deciding where to resume. Never replay an entire mutation flow merely because its last assertion failed.

- Use local Maestro against the explicitly selected simulator. No cloud uploads, clearState, clearKeychain, reseeding or deployment.
- `_signin_existing.yaml` accepts QA_EMAIL, QA_PASSWORD and QA_NAME. Supply the existing fixture credentials locally; do not put passwords into new reports or screenshots.
- The numbered C3 flow names match the chronological Maestro request numbers in the investigation. Some are resume flows that depend on the previous UI state; read their steps and the continuation record.
- Monetary taps use retryTapIfNoChange: false. The intentional two-tap counter acceptance was a controlled UI test, not a Firestore concurrency test.
- Long flows must be written to files and invoked by path. Long inline JSON over a terminal can exceed its line limit before execution.
- Use absolute screenshot paths. Maestro resolves relative screenshot paths against its workspace, not the YAML file's directory.
- Incoming/outgoing message actions can jump to the newest rows (BUG-016). Scroll back to recover the selected tray; do not assume a successful tap left the tray visible.
- iOS keyboard Done sometimes needs a screenshot-grounded coordinate tap. Verify the keyboard is dismissed before tapping a money action.
- Preserve unrelated project changes. These tests do not authorize fixing product code or modifying live sporting results.

The added `functions/test/qaLeagueMatrix.test.ts` runs only against the repository's in-memory fake Firestore. Its 386 checks plus the original 303 passed (689 total). Real security rules, contention, physical push and purchase sandbox prerequisites remain separate.
