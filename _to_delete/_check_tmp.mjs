import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { readFileSync } from "node:fs";
const sa = JSON.parse(readFileSync(process.argv[2], "utf8"));
initializeApp({ credential: cert(sa) });
const db = getFirestore();
const out = {};
for (const id of ["experiments", "coopRewards", "ladder", "liveOps"]) {
  const d = await db.collection("meta").doc(id).get();
  out[`meta/${id}`] = d.exists ? Object.keys(d.data()) : "MISSING";
}
out.experimentsDoc = (await db.collection("meta").doc("experiments").get()).data() ?? null;
out.seasons = (await db.collection("seasons").get()).docs.map((d) => d.id);
out.bracketTemplates = (await db.collection("bracketTemplates").get()).size;
console.log(JSON.stringify(out, null, 1));
process.exit(0);
