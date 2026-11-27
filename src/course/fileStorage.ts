import { code, dial } from "./unit.ts";
import { worked } from "./worked.ts";

export const fileStorage = worked({
  slug: "case-file-storage",
  title: "Case study · File storage and sync",
  overview: "Design a private drive that resumes interrupted uploads and syncs file changes across devices. Separate file bytes from the metadata that decides which version is visible.",
  why: "Large files outlive a single HTTP connection. A laptop can also finish an offline edit after another device updated the same file.",
  inside: "Create an upload session against the client's base version. The client uploads numbered parts directly to object storage and refreshes its list of received parts after reconnect. The server verifies the completed object and checksum, then atomically updates the file's head and appends a metadata change. Devices pull changes after a stable cursor and fetch file bytes separately.",
  operate: "Use short-lived upload grants scoped to one session and part. Authorize every metadata and download request. Monitor stale upload sessions, orphan bytes and device sync lag. Keep immutable versions long enough for rollback and expire only objects with no published references after a grace period.",
  failure: "The final commit response can disappear after metadata is published. Retrying with the same upload session ID must return the committed result. If another session already changed the base version, preserve the newer edit and return a conflict or create a separate conflict copy.",
  trade: "Multipart upload reduces retry bytes and keeps the API out of the data path. Small parts add manifest entries and requests. Immutable version history simplifies rollback while raising storage and cleanup costs.",
  terms: ["Multipart upload", "Compare-and-set", "Change cursor"],
  goals: ["Separate the control and data paths", "Publish a version only after verifying its bytes", "Handle conflicting edits and lost commit replies"],
  actors: ["Device", "Metadata API", "Object store", "Change log"],
  normal: [[0, 1, "Create session", "Bind a session to base version 7."], [0, 2, "Upload parts", "Write the immutable candidate and verify its checksum."], [0, 1, "Finalize", "Submit the session ID and manifest."], [1, 3, "Publish v8", "Atomically update the file head and record its change."]],
  variation: "Commit reply lost",
  alternate: [[1, 3, "Commit", "Version 8 and the session result are durable."], [0, 1, "Retry finalize", "Reference the same session ID after reconnect."], [1, 0, "Return v8", "Use the recorded result without republishing the change."]],
  experiment: dial("Upload part size", "MiB", 1, 32, 8, "Manifest entries", "parts", (size) => Math.ceil(128 / size), "One 128 MiB file. Only the last part may be shorter than the selected part size.", 12, "at most", 8, "Explain the effect of part size on retry bytes after the final part fails."),
  quiz: ["When should a device see a new file version?", ["As soon as the first part uploads", "After the completed object is verified and the metadata commit succeeds", "After the client sends its first finalize request"], 1, "The metadata pointer should reference a complete immutable object."],
  exercise: code("Choose how to finalize an upload", "Given a previous result for this session or None, the expected base, current version and a verified flag, return the existing result, 'incomplete', 'conflict', or the next integer version. Check a recorded result first.", "finalize(previous, base, current, verified)", "if previous is not None:\n    return previous\nif not verified:\n    return 'incomplete'\nif base != current:\n    return 'conflict'\nreturn current + 1", [["finalize(8,7,9,False)", "8"], ["finalize(None,7,7,False)", "'incomplete'"], ["finalize(None,7,8,True)", "'conflict'"], ["finalize(None,7,7,True)", "8"]], "A durable result resolves a retry even if the current file head has since changed."),
  challenge: "Sketch cleanup for an object whose upload completed right before a metadata API crash. Explain how the cleanup worker avoids deleting a version still being finalized.",
  summary: "Manage bytes as immutable versions and treat the atomic metadata update as the publication boundary.",
});
