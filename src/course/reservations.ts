export type Policy = "blind" | "versioned";
export type Shopper = 0 | 1;
interface Attempt {
  status: "ready" | "read" | "conflict" | "sold out" | "accepted";
  stock: number | null;
  version: number | null;
}
export interface Schedule {
  opening: number;
  stock: number;
  version: number;
  attempts: [Attempt, Attempt];
  events: string[];
}
const ready = (): Attempt => ({ status: "ready", stock: null, version: null });
export function startSchedule(opening = 2): Schedule {
  return {
    opening,
    stock: opening,
    version: 0,
    attempts: [ready(), ready()],
    events: [],
  };
}
export function nextAction(s: Schedule, who: Shopper) {
  const t = s.attempts[who];
  if (t.status === "accepted" || t.status === "sold out") return null;
  return t.status === "read" ? "write" : "read";
}
export function advanceSchedule(
  s: Schedule,
  who: Shopper,
  policy: Policy,
): Schedule {
  const action = nextAction(s, who);
  if (!action) return s;
  const next = structuredClone(s),
    t = next.attempts[who],
    name = who === 0 ? "A" : "B";
  let message: string;
  if (action === "read") {
    t.stock = s.stock;
    t.version = s.version;
    t.status = s.stock > 0 ? "read" : "sold out";
    message =
      "reads " +
      s.stock +
      " at v" +
      s.version +
      (s.stock > 0 ? "." : " and declines the reservation.");
  } else if (policy === "versioned" && t.version !== s.version) {
    t.status = "conflict";
    message =
      "rejects stale v" +
      t.version +
      " because the row is now v" +
      s.version +
      ". Read again before retrying.";
  } else {
    next.stock = t.stock! - 1;
    next.version++;
    t.status = "accepted";
    message =
      "writes " +
      next.stock +
      " and accepts one reservation. The row advances to v" +
      next.version +
      ".";
  }
  next.events.push(name + " " + message);
  return next;
}
export const acceptedCount = (s: Schedule) =>
  s.attempts.filter((t) => t.status === "accepted").length;
