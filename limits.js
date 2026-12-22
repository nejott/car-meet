// Spam limits: at most 5 new meets a day, and one comment every 10 seconds, per member.
//
// Firestore layout (checked by firestore.rules, which refuse a new meet or comment unless
// the same save also counts it here):
//   limits/{uid} = { meetWindowStart, meetsInWindow, lastMeetId, lastMeetAt, lastCommentId, lastCommentAt }
import { doc, getDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "./firebase-init.js";

export const MAX_MEETS_PER_DAY = 5;   // the same numbers are in firestore.rules
const DAY_MS = 24 * 3600 * 1000;
const COMMENT_GAP_MS = 10 * 1000;
const CLOCK_SLACK_MS = 60 * 1000;     // this computer's clock may be a little off from the server's

// Thrown when a limit is reached; waitUntil says when it's possible again
export class LimitError extends Error {
    constructor(kind, waitUntil) {
        super(kind);
        this.kind = kind;          // "meets" | "comments"
        this.waitUntil = waitUntil;
    }
}

function limitsRef(uid) {
    return doc(db, "limits", uid);
}

async function readLimits(uid) {
    const snapshot = await getDoc(limitsRef(uid));
    return snapshot.exists() ? snapshot.data() : {};
}

// Adds "one more meet" to a batch that creates the meet meetId
export async function countNewMeet(batch, uid, meetId) {
    const limits = await readLimits(uid);
    const start = limits.meetWindowStart ? limits.meetWindowStart.toMillis() : null;
    const count = typeof limits.meetsInWindow === "number" ? limits.meetsInWindow : 0;
    const now = Date.now();
    const changes = { lastMeetId: meetId, lastMeetAt: serverTimestamp() };

    if (start === null || start + DAY_MS + CLOCK_SLACK_MS <= now) {
        changes.meetWindowStart = serverTimestamp();
        changes.meetsInWindow = 1;
    } else if (count >= MAX_MEETS_PER_DAY) {
        throw new LimitError("meets", new Date(start + DAY_MS + CLOCK_SLACK_MS));
    } else {
        changes.meetsInWindow = count + 1;
    }
    batch.set(limitsRef(uid), changes, { merge: true });
}

// Adds "one more comment" to a batch that creates the comment commentId
export async function countNewComment(batch, uid, commentId) {
    const limits = await readLimits(uid);
    const last = limits.lastCommentAt ? limits.lastCommentAt.toMillis() : null;
    if (last !== null && Date.now() < last + COMMENT_GAP_MS) {
        throw new LimitError("comments", new Date(last + COMMENT_GAP_MS));
    }
    batch.set(limitsRef(uid), { lastCommentId: commentId, lastCommentAt: serverTimestamp() }, { merge: true });
}
