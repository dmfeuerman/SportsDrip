/**
 * Features held back for launch. Each server-enforced one has a matching switch in
 * functions/.env (see functions/.env.example): change both together.
 */
export const FEATURES = {
  /** Credit stakes on "who scores next?". Needs a play-by-play feed first. Server: FLASH_PAID_ENABLED. */
  paidFlashPicks: false,
  /** Tournament bracket leagues. */
  brackets: false,
  /** Weekly ladder. */
  ladder: false,
  /** Season pass. */
  seasonPass: false,
  /** New credit loans between friends, outside leagues. Server: FRIEND_LOANS_ENABLED. */
  friendLoans: false,
} as const;
