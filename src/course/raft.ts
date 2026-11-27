// Fixed membership. Each action delivers one reliable batch to reachable voters.
export type Entry = { term: number; value: string };
type Node = {
  term: number;
  vote: number | null;
  role: "follower" | "candidate" | "leader";
  log: Entry[];
  commit: number;
  up: boolean;
};
export type Cluster = {
  nodes: Node[];
  isolated: number | null;
  events: string[];
};
export const names = ["A", "B", "C"];
export function fresh(): Cluster {
  return {
    nodes: names.map(() => ({
      term: 0,
      vote: null,
      role: "follower",
      log: [],
      commit: 0,
      up: true,
    })),
    isolated: null,
    events: ["All three voters start in term 0. Trigger an election to begin."],
  };
}
type Action = {
  kind: "elect" | "append" | "sync" | "power" | "partition";
  id: number;
};
export function advance(previous: Cluster, { kind, id }: Action): Cluster {
  const c = structuredClone(previous),
    n = c.nodes[id];
  const notes: string[] = [];
  const record = (v: string) => notes.push(v);
  const reachable = (j: number) =>
    j !== id && c.nodes[j].up && c.isolated !== j && c.isolated !== id;
  const newer = (node: Node, term: number) => {
    if (term > node.term) {
      node.term = term;
      node.vote = null;
      node.role = "follower";
    }
  };
  if (kind === "power") {
    n.up = !n.up;
    n.role = "follower";
    record(
      names[id] +
        (n.up
          ? " restarted with its durable term, vote and log."
          : " stopped. Its durable state is retained."),
    );
  } else if (kind === "partition") {
    c.isolated = c.isolated === id ? null : id;
    record(
      c.isolated === null
        ? "All links restored. Exchange messages to reconcile."
        : names[id] + " is isolated. The other two voters remain connected.",
    );
  } else if (!n.up) {
    record("Stopped nodes cannot act.");
  } else if (kind === "elect") {
    n.term++;
    n.vote = id;
    n.role = "candidate";
    const term = n.term;
    let votes = 1;
    record(names[id] + " starts term " + term + " and votes for itself.");
    c.nodes.forEach((v, j) => {
      if (!reachable(j) || n.role !== "candidate") return;
      if (v.term > term) {
        newer(n, v.term);
        record("Higher term observed; candidate steps down.");
        return;
      }
      newer(v, term);
      const a = n.log.at(-1)?.term ?? 0,
        b = v.log.at(-1)?.term ?? 0;
      if (
        (v.vote === null || v.vote === id) &&
        (a > b || (a === b && n.log.length >= v.log.length))
      ) {
        v.vote = id;
        votes++;
        record(names[j] + " grants its vote.");
      } else
        record(names[j] + " rejects the vote (term vote or log freshness).");
    });
    if (votes >= 2 && n.role === "candidate") {
      n.role = "leader";
      record(names[id] + " wins a majority in term " + term + ".");
    } else record("No leader elected by this campaign.");
  } else if (n.role !== "leader") {
    record("Elect a leader before appending or replicating.");
  } else if (kind === "append") {
    n.log.push({
      term: n.term,
      value: names[id] + "-" + n.term + "-" + (n.log.length + 1),
    });
    record(
      "Appended entry " +
        n.log.length +
        " on " +
        names[id] +
        ". Local append alone does not commit.",
    );
  } else {
    let matched = 1;
    const previousCommit = n.commit;
    c.nodes.forEach((v, j) => {
      if (!reachable(j) || n.role !== "leader") return;
      if (v.term > n.term) {
        newer(n, v.term);
        record(names[j] + " replies with a higher term; sender steps down.");
        return;
      }
      newer(v, n.term);
      v.role = "follower";
      // Collapse Raft's prefix search and suffix transmission into one exchange.
      let common = 0;
      while (
        common < n.log.length &&
        common < v.log.length &&
        n.log[common].term === v.log[common].term
      )
        common++;
      if (common < n.log.length)
        v.log.splice(
          common,
          v.log.length - common,
          ...structuredClone(n.log.slice(common)),
        );
      v.commit = Math.max(v.commit, Math.min(previousCommit, n.log.length));
      matched++;
      record(
        names[j] +
          " matches " +
          n.log.length +
          " leader entries; applied through " +
          v.commit +
          ".",
      );
    });
    if (n.role === "leader" && matched >= 2 && n.log.at(-1)?.term === n.term) {
      n.commit = n.log.length;
      record(
        "Majority replicated current-term entry. Leader commit index = " +
          n.commit +
          ".",
      );
    } else if (matched < 2)
      record("No majority reachable. Commit index cannot advance.");
  }
  c.events = [...previous.events, ...notes].slice(-25);
  return c;
}
