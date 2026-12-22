// Notifications: the bell in the nav bar and its panel (set up by auth.js), and the helpers
// other scripts use to send them.
//
// Firestore layout (checked by firestore.rules):
//   users/{uid}/notifications/{id} = { type, fromUid, fromName, meetId?, meetTitle?, text?, createdAt, read }
// Only the person they're for can read them. Each kind has a fixed id, so it can't be sent twice:
//   follow_{fromUid}             someone followed you
//   join_{meetId}_{fromUid}      someone joined a meet you host
//   comment_{commentId}          someone commented on a meet you host
//   cancel_{meetId}              the host cancelled a meet you joined (saved together with the cancel)
// The sender removes them again when they undo it (unfollow, leave, delete the comment).
import {
    collection,
    doc,
    query,
    orderBy,
    limit,
    onSnapshot,
    setDoc,
    deleteDoc,
    writeBatch,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { auth, db } from "./firebase-init.js";
import { el, avatarElement, profileUrl, skeletonRows } from "./shared.js";
import { getProfile } from "./profiles.js";
import { icon } from "./icons.js";
import { t, locale } from "./i18n.js";

const MAX_SHOWN = 30;

// The signed-in person's name, as shown to others
export async function senderName() {
    const user = auth && auth.currentUser;
    if (!user) return "Member";
    const profile = await getProfile(user.uid);
    return ((profile && profile.name) || user.displayName || "Member").trim().slice(0, 50) || "Member";
}

// The fields every notification has; data adds type, meetId, meetTitle, text
export async function notificationData(data) {
    return {
        ...data,
        fromUid: auth.currentUser.uid,
        fromName: await senderName(),
        createdAt: serverTimestamp(),
        read: false
    };
}

// Send one. Never throws: the thing that caused it (a follow, a join, ...) already worked.
export async function notify(toUid, id, data) {
    const user = auth && auth.currentUser;
    if (!db || !user || !toUid || toUid === user.uid) return;
    try {
        await setDoc(doc(db, "users", toUid, "notifications", id), await notificationData(data));
    } catch (error) {
        console.error(error); // e.g. already sent once
    }
}

export async function unnotify(toUid, id) {
    const user = auth && auth.currentUser;
    if (!db || !user || !toUid) return; // the sender, or the person it's for
    try {
        await deleteDoc(doc(db, "users", toUid, "notifications", id));
    } catch (error) {
        console.error(error);
    }
}

// "Just now", "5m", "3h", "2d", then the date
export function timeAgo(date) {
    const seconds = (Date.now() - date.getTime()) / 1000;
    if (seconds < 60) return t("Just now");
    if (seconds < 3600) return t("{n}m", { n: Math.floor(seconds / 60) });
    if (seconds < 86400) return t("{n}h", { n: Math.floor(seconds / 3600) });
    if (seconds < 7 * 86400) return t("{n}d", { n: Math.floor(seconds / 86400) });
    return date.toLocaleDateString(locale, { day: "numeric", month: "short" });
}

function meetHref(meetId) {
    return "index.html#meet=" + encodeURIComponent(meetId);
}

export function setupNotifications({ button, panel, badge }) {
    const list = panel.querySelector(".notif-list");
    let items = null;        // null while loading, "error", or the newest notifications
    let stop = null;         // stops listening
    let fresh = new Set();   // ids that were unread when the panel opened (still shown as new)
    const avatars = new Map(); // uid -> profile, once loaded

    function updateBadge() {
        const unread = Array.isArray(items) ? items.filter(n => !n.read).length : 0;
        badge.textContent = unread > 9 ? "9+" : String(unread);
        badge.hidden = unread === 0;
        button.setAttribute("aria-label", unread ? t("Notifications ({n} new)", { n: unread }) : t("Notifications"));
    }

    function sentence(n) {
        const name = el("strong", "", n.fromName);
        const meet = el("strong", "", n.meetTitle || t("a meet"));
        switch (n.type) {
            case "follow": return [name, t(" started following you.")];
            case "join": return [name, t(" is going to "), meet, "."];
            case "comment": return [name, t(" commented on "), meet, ":"];
            case "cancel": return [name, t(" cancelled "), meet, "."];
            default: return [name, t(" sent you a notification.")];
        }
    }

    function row(n) {
        const href = n.type === "follow" ? profileUrl(n.fromUid)
            : n.type === "join" || n.type === "comment" ? meetHref(n.meetId)
            : null;
        const item = el(href ? "a" : "div", "notif-row" + (fresh.has(n.id) ? " is-new" : ""));
        if (href) item.href = href;

        const profile = avatars.get(n.fromUid);
        const avatar = avatarElement({ name: n.fromName, photo: profile && profile.photo }, "notif-avatar");
        avatar.setAttribute("aria-hidden", "true");

        const text = el("span", "notif-text");
        text.append(...sentence(n));
        if (n.text) text.append(el("span", "notif-quote", n.text));
        text.append(el("span", "notif-time", timeAgo(n.createdAt)));

        item.append(avatar, text);
        if (fresh.has(n.id)) {
            const dot = el("span", "notif-dot");
            dot.setAttribute("aria-label", t("New"));
            item.append(dot);
        }
        return item;
    }

    function render() {
        if (items === null) {
            list.replaceChildren(...skeletonRows(3));
            return;
        }
        if (items === "error") {
            list.replaceChildren(el("p", "friends-status", t("Couldn't load your notifications right now.")));
            return;
        }
        if (items.length === 0) {
            const empty = el("div", "notif-empty");
            empty.append(icon("bell", 28), el("p", "", t("No notifications yet.")),
                el("p", "notif-empty-help", t("New followers, people joining your meets and comments on them show up here.")));
            list.replaceChildren(empty);
            return;
        }
        list.replaceChildren(...items.map(row));

        // Pictures of the people who sent them
        items.forEach(n => {
            if (avatars.has(n.fromUid)) return;
            avatars.set(n.fromUid, null);
            getProfile(n.fromUid).then(profile => {
                if (!profile || !profile.photo) return;
                avatars.set(n.fromUid, profile);
                if (!panel.hidden) render();
            });
        });
    }

    // Opening the panel marks everything in it as read
    function markRead() {
        const user = auth && auth.currentUser;
        if (!user || !Array.isArray(items)) return;
        const unread = items.filter(n => !n.read);
        if (unread.length === 0) return;
        unread.forEach(n => fresh.add(n.id));
        const batch = writeBatch(db);
        unread.forEach(n => batch.update(doc(db, "users", user.uid, "notifications", n.id), { read: true }));
        batch.commit().catch(error => console.error(error));
    }

    function setUser(user) {
        if (stop) stop();
        stop = null;
        items = null;
        fresh = new Set();
        updateBadge();
        if (!user || !db) return;
        stop = onSnapshot(
            query(collection(db, "users", user.uid, "notifications"), orderBy("createdAt", "desc"), limit(MAX_SHOWN)),
            snapshot => {
                items = snapshot.docs.map(d => {
                    const data = d.data({ serverTimestamps: "estimate" });
                    return {
                        id: d.id,
                        type: data.type,
                        fromUid: data.fromUid,
                        fromName: typeof data.fromName === "string" && data.fromName ? data.fromName : "Member",
                        meetId: data.meetId || "",
                        meetTitle: data.meetTitle || "",
                        text: typeof data.text === "string" ? data.text : "",
                        createdAt: data.createdAt ? data.createdAt.toDate() : new Date(),
                        read: data.read === true
                    };
                });
                if (!panel.hidden) {
                    markRead();
                    render();
                }
                updateBadge();
            },
            error => {
                console.error(error);
                items = "error";
                updateBadge();
                if (!panel.hidden) render();
            }
        );
    }

    function setOpen(open) {
        panel.hidden = !open;
        button.setAttribute("aria-expanded", String(open));
        if (open) {
            markRead();
            render();
            updateBadge();
        } else {
            fresh = new Set(); // next time, only newer ones are highlighted
        }
    }

    button.addEventListener("click", () => setOpen(panel.hidden));
    panel.addEventListener("click", e => {
        if (e.target.closest("a")) setOpen(false); // following a link closes the panel
    });

    // Close on a click outside, or on Escape
    document.addEventListener("click", e => {
        if (!panel.hidden && !panel.contains(e.target) && !button.contains(e.target)) setOpen(false);
    });
    document.addEventListener("keydown", e => {
        if (e.key === "Escape" && !panel.hidden) {
            setOpen(false);
            button.focus();
        }
    });

    return { close: () => setOpen(false), setUser };
}
