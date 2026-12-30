import { onSchedule as realOnSchedule, type ScheduleOptions, type ScheduledEvent } from "firebase-functions/v2/scheduler";
import { logger } from "firebase-functions";
import { db } from "./economy";

/** presence/{uid}.at newer than this counts as online (heartbeat is every 5 min). */
const ONLINE_WINDOW_MS = 10 * 60_000;

export async function anyoneOnline(): Promise<boolean> {
  const snap = await db.collection("presence").where("at", ">", Date.now() - ONLINE_WINDOW_MS).limit(1).get();
  return !snap.empty;
}

/**
 * Launch switch. Set JOBS_ALWAYS_ON=1 in functions/.env and redeploy before launch, so
 * settlement, reminders and daily jobs run whether or not anyone has the app open.
 * Unset (development): jobs only run while someone is online, which keeps costs low.
 */
export const jobsAlwaysOn = (): boolean => process.env.JOBS_ALWAYS_ON === "1";

/** Drop-in for onSchedule: until the launch switch is on, skips the run unless a user is online. */
export function onSchedule(opts: ScheduleOptions, handler: (event: ScheduledEvent) => void | Promise<void>) {
  return realOnSchedule(opts, async (event) => {
    if (!jobsAlwaysOn() && !(await anyoneOnline())) {
      logger.debug("skipped: no users online");
      return;
    }
    await handler(event);
  });
}
