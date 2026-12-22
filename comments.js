// Comments under a meet, in the details popup (used by home.js).
//
// Firestore layout (checked by firestore.rules):
//   meets/{meetId}/comments/{commentId} = { uid, name, text, createdAt }
// Anyone can read them; signed-in members can post; the writer or the meet's host can delete one.
import {
    collection,
    doc,
    query,
    orderBy,
    onSnapshot,
    deleteDoc,
    writeBatch,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "./firebase-init.js";
import { el, avatarElement, profileUrl, skeletonRows } from "./shared.js";
import { getProfile } from "./profiles.js";
import { icon } from "./icons.js";
import { notify, unnotify, senderName, timeAgo } from "./notifications.js";
import { ensureVerified } from "./verify.js";
import { countNewComment, LimitError } from "./limits.js";
import { t, locale } from "./i18n.js";
import { openReport, reportButton } from "./report.js";

export const MAX_COMMENT_CHARS = 500; // the same limit is in firestore.rules
const QUOTE_CHARS = 120;              // how much of a comment the host's notification shows

export function setupComments({ title, list, form, input, loginNote, getUser }) {
    let meet = null;      // the meet shown
    let comments = null;  // null while loading, "error", or [{ id, uid, name, text, createdAt }]
    let stop = null;
    let posting = false;
    const profiles = new Map(); // uid -> profile (or null) for pictures and current names
    const sendButton = form.querySelector('button[type="submit"]');

    function loadProfile(uid) {
        if (profiles.has(uid)) return;
        profiles.set(uid, null);
        getProfile(uid).then(profile => {
            if (!profile) return;
            profiles.set(uid, profile);
            render();
        });
    }

    function canDelete(comment) {
        const user = getUser();
        return Boolean(user && meet && (comment.uid === user.uid || meet.createdBy === user.uid));
    }

    function commentRow(comment) {
        const profile = profiles.get(comment.uid);
        const name = (profile && profile.name) || comment.name;
        const row = el("div", "comment");

        const avatarLink = el("a", "comment-avatar-link");
        avatarLink.href = profileUrl(comment.uid);
        avatarLink.setAttribute("aria-hidden", "true");
        avatarLink.tabIndex = -1;
        avatarLink.append(avatarElement({ name, photo: profile && profile.photo }, "comment-avatar"));

        const head = el("div", "comment-head");
        const nameLink = el("a", "comment-name", name);
        nameLink.href = profileUrl(comment.uid);
        head.append(nameLink);
        if (meet && comment.uid === meet.createdBy) head.append(el("span", "comment-host", t("Host")));
        const time = el("time", "comment-time", timeAgo(comment.createdAt));
        time.dateTime = comment.createdAt.toISOString();
        time.title = comment.createdAt.toLocaleString(locale);
        head.append(time);

        const body = el("div", "comment-body");
        body.append(head, el("p", "comment-text", comment.text));
        row.append(avatarLink, body);

        if (canDelete(comment)) row.append(deleteButton(comment));
        const user = getUser();
        if (user && comment.uid !== user.uid) {
            // Report someone else's comment (report.js)
            row.append(reportButton(t("Report comment"), () => openReport({
                kind: "comment",
                meetId: meet.id,
                commentId: comment.id,
                targetUid: comment.uid,
                targetText: comment.text,
                quote: `${name}: "${comment.text.length > 140 ? comment.text.slice(0, 139) + "…" : comment.text}"`,
                user
            })));
        }
        loadProfile(comment.uid);
        return row;
    }

    // Asks once: the first click turns it into "Delete?", the second deletes
    function deleteButton(comment) {
        const button = el("button", "comment-delete");
        button.type = "button";
        button.setAttribute("aria-label", t("Delete comment"));
        button.title = t("Delete comment");
        button.append(icon("trash", 16));
        let armed = false;
        button.addEventListener("click", async () => {
            if (!armed) {
                armed = true;
                button.classList.add("is-armed");
                button.replaceChildren(t("Delete?"));
                setTimeout(() => {
                    if (!button.isConnected || button.disabled) return;
                    armed = false;
                    button.classList.remove("is-armed");
                    button.replaceChildren(icon("trash", 16));
                }, 4000);
                return;
            }
            button.disabled = true;
            try {
                await deleteDoc(doc(db, "meets", meet.id, "comments", comment.id));
                unnotify(meet.createdBy, "comment_" + comment.id);
            } catch (error) {
                console.error(error);
                button.disabled = false;
                button.replaceChildren(t("Try again"));
            }
        });
        return button;
    }

    function render() {
        if (!meet) return;
        const user = getUser();
        form.hidden = !user;
        loginNote.hidden = Boolean(user);

        if (comments === null) {
            title.textContent = t("Comments");
            list.replaceChildren(...skeletonRows(2, 32));
            return;
        }
        if (comments === "error") {
            title.textContent = t("Comments");
            list.replaceChildren(el("p", "attendees-empty", t("Couldn't load comments right now.")));
            return;
        }
        title.textContent = t("Comments ({n})", { n: comments.length });
        if (comments.length === 0) {
            list.replaceChildren(el("p", "attendees-empty", user ? t("No comments yet. Ask a question or say hi!") : t("No comments yet.")));
            return;
        }
        list.replaceChildren(...comments.map(commentRow));
    }

    // Show the comments of this meet (called every time the popup is redrawn)
    function show(newMeet) {
        if (meet && meet.id === newMeet.id) {
            meet = newMeet; // the host may have edited it
            render();
            return;
        }
        hide();
        meet = newMeet;
        comments = null;
        render();
        const meetId = newMeet.id;
        stop = onSnapshot(
            query(collection(db, "meets", meetId, "comments"), orderBy("createdAt")),
            snapshot => {
                if (!meet || meet.id !== meetId) return;
                comments = snapshot.docs.map(d => {
                    const data = d.data({ serverTimestamps: "estimate" });
                    return {
                        id: d.id,
                        uid: data.uid,
                        name: typeof data.name === "string" && data.name ? data.name : "Member",
                        text: typeof data.text === "string" ? data.text : "",
                        createdAt: data.createdAt ? data.createdAt.toDate() : new Date()
                    };
                });
                render();
            },
            error => {
                console.error(error);
                comments = "error";
                render();
            }
        );
    }

    function hide() {
        if (stop) stop();
        stop = null;
        meet = null;
        comments = null;
        input.value = "";
        resize();
        clearError();
    }

    // The box grows with the text, up to a few lines
    function resize() {
        input.style.height = "auto";
        input.style.height = Math.min(input.scrollHeight, 140) + "px";
    }

    function updateSend() {
        sendButton.disabled = posting || !input.value.trim();
    }

    input.addEventListener("input", () => {
        resize();
        updateSend();
    });

    // Enter posts; Shift+Enter starts a new line
    input.addEventListener("keydown", e => {
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
            e.preventDefault();
            form.requestSubmit();
        }
    });

    form.addEventListener("submit", async e => {
        e.preventDefault();
        const user = getUser();
        const text = input.value.trim().slice(0, MAX_COMMENT_CHARS);
        if (!user || !meet || !text || posting) return;

        const target = meet;
        posting = true;
        updateSend();
        clearError();
        try {
            // Comments need a confirmed e-mail (verify.js); the text stays in the box meanwhile
            if (!(await ensureVerified(user, t("To keep spam off NGEBUT, confirm your e-mail before writing comments.")))) return;
            const ref = doc(collection(db, "meets", target.id, "comments"));
            const batch = writeBatch(db);
            await countNewComment(batch, user.uid, ref.id); // one every 10 seconds (limits.js)
            batch.set(ref, { uid: user.uid, name: await senderName(), text, createdAt: serverTimestamp() });
            await batch.commit();
            input.value = "";
            resize();
            // Tell the host (not when the host comments on their own meet)
            const quote = text.length > QUOTE_CHARS ? text.slice(0, QUOTE_CHARS - 1) + "…" : text;
            notify(target.createdBy, "comment_" + ref.id, {
                type: "comment",
                meetId: target.id,
                meetTitle: target.title,
                text: quote
            });
        } catch (error) {
            if (error instanceof LimitError) {
                const seconds = Math.max(1, Math.ceil((error.waitUntil - Date.now()) / 1000));
                showError(t("Slow down a little: you can comment again in {n} s.", { n: seconds }));
            } else {
                console.error(error);
                showError(t("Couldn't post your comment. Please try again."));
            }
        } finally {
            posting = false;
            updateSend();
        }
    });

    // A message under the box, after a failed post
    const errorLine = el("p", "comment-error");
    errorLine.setAttribute("role", "alert");
    errorLine.hidden = true;
    form.after(errorLine);

    function showError(text) {
        errorLine.textContent = text;
        errorLine.hidden = false;
    }

    function clearError() {
        errorLine.hidden = true;
    }

    updateSend();
    return { show, hide, render };
}

// Every comment of a meet, for deleting them with the meet
export function commentsRef(meetId) {
    return collection(db, "meets", meetId, "comments");
}
