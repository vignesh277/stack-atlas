type Message = { id: number; tries: number };
export type Queue = {
  time: number;
  next: number;
  pending: Message[];
  done: number;
  dead: number;
  throttled: number;
  retries: number;
};
export const emptyQueue = (): Queue => ({
  time: 0,
  next: 1,
  pending: [],
  done: 0,
  dead: 0,
  throttled: 0,
  retries: 0,
});
export function queueTick(
  old: Queue,
  arrivals: number,
  workers: number,
  poison: boolean,
): Queue {
  const q = structuredClone(old);
  q.time++;
  for (let i = 0; i < arrivals; i++) {
    if (q.pending.length >= 30) {
      q.throttled++;
      continue;
    }
    q.pending.push({ id: q.next++, tries: 0 });
  }
  for (const m of q.pending.splice(0, workers * 2)) {
    m.tries++;
    if (poison && m.id % 5 === 0) {
      if (m.tries >= 3) q.dead++;
      else {
        q.retries++;
        q.pending.push(m);
      }
    } else q.done++;
  }
  return q;
}
type Job = {
  id: number;
  arrival: number;
  first: number | null;
  finish: number | null;
  generated: number;
};
export interface GPU {
  time: number;
  next: number;
  queue: Job[];
  active: Job[];
  done: Job[];
}
export const emptyGPU = (): GPU => ({
  time: 0,
  next: 1,
  queue: [],
  active: [],
  done: [],
});
export function submit(g: GPU): GPU {
  return {
    ...g,
    next: g.next + 1,
    queue: [
      ...g.queue,
      { id: g.next, arrival: g.time, first: null, finish: null, generated: 0 },
    ],
  };
}
export function gpuTick(old: GPU, batch: number): GPU {
  const g = structuredClone(old);
  // Each admitted job reserves space for its 8-token prompt and 4 outputs.
  const entrants = g.queue.splice(
    0,
    Math.max(0, Math.min(batch, 4) - g.active.length),
  );
  const group = [...g.active, ...entrants];
  if (!group.length) {
    g.time += 5;
    return g;
  }
  g.time += entrants.length ? 20 : 5;
  for (const j of entrants) {
    j.first = g.time;
    j.generated = 1;
  }
  if (!entrants.length) for (const j of g.active) j.generated++;
  g.active = [];
  for (const j of group) {
    if (j.generated >= 4) {
      j.finish = g.time;
      g.done.push(j);
    } else g.active.push(j);
  }
  return g;
}
