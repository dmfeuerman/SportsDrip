import "./setup";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";

// Discover real callable handlers so newly added actions inherit this check.
// No network or credentials: setup replaces Firestore with the local fake.
for (const file of readdirSync(join(__dirname, "../src/callable")).filter(f => f.endsWith(".js"))) {
  const exports = require(join(__dirname, "../src/callable", file));
  for (const [name, handler] of Object.entries(exports)) {
    // Public username-availability lookup; no auth contract and no mutation.
    // The deployed app now performs this lookup directly under Firestore rules.
    if (name === "checkUsername") continue;
    if (typeof handler !== "function" || typeof (handler as any).run !== "function" || !(handler as any).__endpoint?.callableTrigger) continue;
    test(`${file}: ${name} rejects an unauthenticated caller before processing input`, async () => {
      await assert.rejects(
        () => (handler as any).run({ data: {}, rawRequest: {} }),
        (err: any) => err.code === "unauthenticated",
      );
    });
  }
}
