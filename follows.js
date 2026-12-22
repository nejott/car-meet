// Following other members (one-way, no approval needed, like Instagram).
//
// Firestore layout (checked by firestore.rules):
//   users/{uid}/following/{otherUid}  = { followedAt }   uid follows otherUid
//   users/{otherUid}/followers/{uid}  = { followedAt }   the same follow, seen from the other side
// Both are written together in one batch, so the two lists always match.
import {
    collection,
    doc,
    getDoc,
    getDocs,
    query,
    where,
    orderBy,
    limit,
    writeBatch,
    serverTimestamp,
    getCountFromServer
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "./firebase-init.js";
import { el } from "./shared.js";
import { notify, unnotify } from "./notifications.js";
import { t } from "./i18n.js";

export async function follow(myUid, otherUid) {
    const batch = writeBatch(db);
    batch.set(doc(db, "users", myUid, "following", otherUid), { followedAt: serverTimestamp() });
    batch.set(doc(db, "users", otherUid, "followers", myUid), { followedAt: serverTimestamp() });
    await batch.commit();
    notify(otherUid, "follow_" + myUid, { type: "follow" }); // "... started following you"
}

export async function unfollow(myUid, otherUid) {
    const batch = writeBatch(db);
    batch.delete(doc(db, "users", myUid, "following", otherUid));
    batch.delete(doc(db, "users", otherUid, "followers", myUid));
    await batch.commit();
    unnotify(otherUid, "follow_" + myUid);
}

export async function isFollowing(myUid, otherUid) {
    return (await getDoc(doc(db, "users", myUid, "following", otherUid))).exists();
}

// uids of the people uid follows (which: "following") or who follow uid ("followers"), newest first
export async function listFollows(uid, which) {
    const snap = await getDocs(query(collection(db, "users", uid, which), orderBy("followedAt", "desc")));
    return snap.docs.map(d => d.id);
}

export async function countFollows(uid) {
    const [followers, following] = await Promise.all([
        getCountFromServer(collection(db, "users", uid, "followers")),
        getCountFromServer(collection(db, "users", uid, "following"))
    ]);
    return { followers: followers.data().count, following: following.data().count };
}

// Members whose name starts with text (not case-sensitive), as [{ uid, name, photo }]
export async function searchMembers(text) {
    const start = text.trim().toLowerCase();
    if (!start) return [];
    const snap = await getDocs(query(
        collection(db, "users"),
        where("nameLower", ">=", start),
        where("nameLower", "<=", start + "\uf8ff"),
        limit(10)
    ));
    return snap.docs.map(d => ({ uid: d.id, name: d.data().name || "Member", photo: d.data().photo || null }));
}

// A Follow / Following button. Clicking "Following" unfollows.
// onChange(nowFollowing) is called after each successful change.
export function followButton(myUid, otherUid, following, onChange = () => {}) {
    const button = el("button", "follow-btn");
    button.type = "button";

    const show = () => {
        button.textContent = following ? t("Following") : t("Follow");
        button.classList.toggle("is-following", following);
        button.setAttribute("aria-pressed", String(following));
        button.title = following ? t("Tap to unfollow") : "";
    };
    show();

    button.addEventListener("click", async e => {
        e.preventDefault();  // the button may sit inside a link
        e.stopPropagation();
        if (button.disabled) return;
        button.disabled = true;
        try {
            if (following) await unfollow(myUid, otherUid);
            else await follow(myUid, otherUid);
            following = !following;
            show();
            onChange(following);
        } catch (error) {
            console.error(error);
            button.textContent = t("Try again");
        } finally {
            button.disabled = false;
        }
    });
    return button;
}
