import { useEffect, useState } from "react";
import { useSaved } from "../storage";

const stages = [
  { label: "Requirements", start: 0, end: 5 },
  { label: "Estimates", start: 5, end: 12 },
  { label: "API and data model", start: 12, end: 22 },
  { label: "Architecture", start: 22, end: 35 },
  { label: "Failure and trade-offs", start: 35, end: 45 },
] as const;

type Mock = {
  brief: string;
  prompts: [string, string, string, string, string];
  reference: [string, string, string, string, string];
};

const mocks: Record<string, Mock | undefined> = {
  "case-chat": {
    brief: "Design private messaging for 500,000 daily users. Each sends 20 messages per day. A hundred thousand users are online at peak with 1.3 connected devices each. A stored message averages 350 bytes. Peak message traffic is five times the daily average. Retain 30 days of history.",
    prompts: [
      "Agree on direct messages and small groups, history, offline delivery and your ordering guarantee. State a target for send acknowledgement and a feature you will defer.",
      "Calculate message writes per second at peak, open sockets, and 30-day storage before replication and indexes. Explain which numbers drive different bottlenecks.",
      "Specify send and history requests, the idempotency scope, and keys for conversations, messages and device cursors.",
      "Draw one send from client to durable store to recipient. Show what the gateway keeps in memory and which state survives scale-out or reconnect.",
      "A device at offset 41 sees 43 first, and the sender retries because the acknowledgement was lost. Trace how the design delivers 42 and 43 without committing a second message.",
    ],
    reference: [
      "Cover private text messages and small groups. Require per-conversation ordering, durable send acknowledgement, and offline catch-up. Set a sample 200 ms p95 acknowledgement target within one region. Defer attachments and typing indicators.",
      "10 million messages/day gives about 116 writes/s on average and 579/s at peak. Provision for 130,000 sockets separately. Payload is 3.5 GB/day and 105 GB over 30 days in decimal units. Three copies cost 315 GB before indexes and storage overhead.",
      "SEND includes conversation ID, client message ID and text, and returns sequence. GET /conversations/{id}/messages?after=41 pages history. Key messages by (conversation, sequence), deduplicate on (conversation, sender, client ID), and store a separate cursor per device and conversation.",
      "WebSocket gateways route to an owner by conversation. Commit the dedup identity, next sequence and message together, then notify connected gateways. A lost live push is recoverable through the durable history path. Membership gates both send and history.",
      "Retry the same client ID and return the original sequence. Buffer 43 and page after 41. Persist 42 and 43 before advancing the contiguous cursor. Sharding by conversation makes order inexpensive for small rooms while a single busy conversation needs its own capacity plan.",
    ],
  },
  "case-notification": {
    brief: "Design transactional push and email alerts for two million business events per day. Each event fans out to 1.4 delivery intents on average. Peak arrivals are six times average. For sizing only, assume 15% of intents take exactly one retry.",
    prompts: [
      "Define transactional delivery, user preferences, expiry and which outcomes you promise when a provider accepts a send. Set a freshness goal.",
      "Calculate peak events, intents and provider attempts per second. Give one reason peak retry load can exceed this estimate.",
      "Specify submit and status endpoints. Model the outbox, delivery intent, attempt and provider receipt, and show which identity survives retries.",
      "Draw the commit-to-provider path. Explain queue isolation, backoff, caps, provider quotas and handling for terminal failures.",
      "The provider accepts a send and its response disappears. Explain how the worker recovers with and without provider support for request deduplication.",
    ],
    reference: [
      "Define durable acceptance of an intent, a p95 queue-to-first-attempt target of 30 seconds for high-priority alerts, and a channel-specific expiry. Recheck preferences where applicable. Track provider acceptance, device delivery and user read separately.",
      "About 139 business events/s at peak × 1.4 gives 194 intents/s. Multiplying by 1.15 gives around 224 attempts/s. Correlated outages can make many delayed retries land at once. Size channel capacity using the actual channel mix.",
      "POST /notifications with a caller idempotency key returns an intent ID. GET /notifications/{id} reports state. Commit the event and outbox row together. Use (event, recipient, channel) as the stable send identity and store attempt IDs and provider receipts separately.",
      "A relay republishes outbox events safely into per-channel queues. Workers apply priority, provider quotas, jittered backoff and expiry. Reconcile callbacks idempotently. Park permanent failures for investigation without continually retrying them.",
      "Retry with the same provider key or query status before retrying. If support is absent, define a business choice between possible duplicates and missed delivery, and surface ambiguous outcomes for reconciliation. Explain which notifications can tolerate each choice.",
    ],
  },
  "case-autocomplete": {
    brief: "Design query suggestions for 200,000 daily users. Each makes eight searches, with four debounced prefix requests per search. Peak traffic is eight times average. Serve five suggestions for each of 50,000 eligible prefixes in the initial index.",
    prompts: [
      "Define prefix matching, ordering, latency, freshness, and the policy for terms that must never surface. Clarify whether personalization is in scope.",
      "Estimate average and peak reads per second and the candidate-reference bytes at 16 bytes per entry. Say which overheads the estimate excludes.",
      "Specify the suggestion endpoint, a normalization contract and the schema for counts, suppression decisions and versioned top-k lists.",
      "Draw the hot lookup path and independent index build path. Explain how a complete version is published and how clients ignore obsolete responses.",
      "A flawed build omits many terms, while a newly banned phrase exists in the current snapshot. Explain rollback and suppression separately.",
    ],
    reference: [
      "Provide normalized top-five prefix suggestions with a sample in-region p95 goal of 80 ms, no personalization, and snapshots built every 15 minutes. Define exact handling for ties and filtering of sensitive or rare phrases.",
      "6.4 million reads/day gives roughly 74 reads/s average and 593/s peak. 50,000 × 5 × 16 bytes gives 4 MB of candidate references before text, trie edges, overhead, caching and replication.",
      "GET /suggest?q=ca returns ordered suggestions and index version. Store aggregate counts keyed by normalized phrase, and snapshots keyed by (version, prefix). Use one explicit Unicode normalization and case policy for production and serving.",
      "Build a trie or prefix table offline from privacy-filtered counts. Materialize frequency-ranked top-k with a deterministic tie-break. Validate completeness and publish one version pointer. Debounce the UI and ignore results from previous input versions.",
      "Keep the last healthy version active until validation succeeds, and roll back via the pointer after a bad release. Apply a current suppression list to every serving version, including cached responses. Cache top prefixes and measure p95 by prefix length.",
    ],
  },
  "case-file-storage": {
    brief: "Design private file upload, download and multi-device sync for 100,000 daily users with two uploads per user per day. The mean file is 8 MB. Peak ingress is six times average. Estimate 30 days of new bytes with no deletes or deduplication.",
    prompts: [
      "Define file and folder basics, resumability, sharing scope, offline sync, conflict behavior and your durability boundary.",
      "Estimate upload count, bytes per day, average and peak payload bandwidth, and 30-day raw storage. Explain how a large-file tail affects multipart sizing.",
      "Specify upload session, part grants, finalize, download and delta sync endpoints. Name the file, immutable version, session and change-log keys.",
      "Draw control and byte paths. Show checksum verification, the atomic publish barrier, client sync cursors and cleanup of abandoned objects.",
      "A finalize reply is lost and two devices edited the same base. Trace a retry and explain the resolution for the competing edit.",
    ],
    reference: [
      "Support private files and folders, resumable uploads, immutable versions and incremental device sync. Preserve conflicting edits. A successful finalize means verified bytes and durable metadata. Defer collaboration and content indexing.",
      "200,000 uploads/day × 8 MB = 1.6 TB/day. Average ingress is 18.5 MB/s and peak is approximately 111 MB/s, before overhead. Thirty days adds 48 TB raw. Count version retention and replication separately.",
      "POST /uploads returns a session with scoped part grants. POST /uploads/{id}/finalize binds a manifest to the session's base. GET /files/{id}/download issues an authorized short-lived URL. GET /changes?after=cursor pages a user-scoped change log. Key versions by file and version. Record finalization by session.",
      "Send bytes directly to object storage. Verify completion and checksum, then update the metadata head, session result and change log in one transaction. Advance each device's cursor after applying a change. Delay garbage collection and recheck references before removing abandoned objects.",
      "An already recorded session returns its published version after a lost reply. A distinct session using a stale base gets a conflict or creates a separate version explicitly. Conditional publication handles the race. Choose part size by comparing retry bytes with request and manifest overhead.",
    ],
  },
};

const duration = 45 * 60;

export function hasInterviewMock(slug: string) {
  return Boolean(mocks[slug]);
}

export function InterviewMock({ slug }: { slug: string }) {
  const mock = mocks[slug];
  return mock ? <MockSession slug={slug} mock={mock} /> : null;
}

function MockSession({ slug, mock }: { slug: string; mock: Mock }) {
  const [deadline, setDeadline] = useSaved<number | null>("mock-deadline-" + slug, null);
  const [notes, setNotes] = useSaved("mock-notes-" + slug, "");
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (deadline === null || deadline <= Date.now()) return;
    const tick = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= deadline) window.clearInterval(tick);
    }, 250);
    return () => window.clearInterval(tick);
  }, [deadline]);
  const left = deadline === null ? duration : Math.max(0, Math.min(duration, Math.ceil((deadline - now) / 1000)));
  const elapsed = (duration - left) / 60;
  const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  function start() {
    const current = Date.now();
    setNow(current);
    setDeadline(current + duration * 1000);
  }
  return (
    <div className="mockPractice">
      <h3>45-minute interview mock</h3>
      <p>{mock.brief}</p>
      <div className="controls">
        <button className="primary" onClick={start} disabled={deadline !== null && left > 0}>
          {deadline === null ? "Start mock" : left > 0 ? "Mock in progress" : "Start another attempt"}
        </button>
        <span role="timer" aria-label="Time remaining">{clock}</span>
        {deadline !== null && left === 0 && <span role="status">Time is up. Review your design.</span>}
      </div>
      <ol>
        {stages.map((stage, i) => (
          <li key={stage.label} aria-current={deadline !== null && elapsed >= stage.start && elapsed < stage.end ? "step" : undefined}>
            <strong>{stage.start}–{stage.end} min · {stage.label}</strong>
            <p>{mock.prompts[i]}</p>
          </li>
        ))}
      </ol>
      <label htmlFor="mock-notes">Design notes</label>
      <textarea id="mock-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={6} />
      <details>
        <summary>Review a worked design and score your answer</summary>
        <p>Give yourself one point for each stage with a defensible answer and one more if you can justify it with numbers, an invariant, or a failure trace. Record a score out of ten and one change for your next attempt.</p>
        <ol>
          {stages.map((stage, i) => <li key={stage.label}><strong>{stage.label}</strong><p>{mock.reference[i]}</p></li>)}
        </ol>
      </details>
    </div>
  );
}
