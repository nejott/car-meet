// Public profiles, one per user: users/{uid} = { name, bio, photo?, createdAt, updatedAt }
// Anyone can read them; only the owner can change theirs (see firestore.rules).
import { doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "./firebase-init.js";
import { isPhotoUrl } from "./shared.js";

const cache = new Map(); // uid -> Promise of profile (or null)

function toProfile(uid, data) {
    return {
        uid,
        name: typeof data.name === "string" && data.name ? data.name : "Member",
        bio: typeof data.bio === "string" ? data.bio : "",
        photo: isPhotoUrl(data.photo) ? data.photo : null,
        createdAt: data.createdAt ? data.createdAt.toDate() : null
    };
}

// Someone's profile, or null if they don't have one (or it can't be loaded)
export function getProfile(uid, { fresh = false } = {}) {
    if (!db || !uid) return Promise.resolve(null);
    if (!fresh && cache.has(uid)) return cache.get(uid);
    const promise = getDoc(doc(db, "users", uid))
        .then(snap => (snap.exists() ? toProfile(uid, snap.data({ serverTimestamps: "estimate" })) : null))
        .catch(error => {
            console.error(error);
            cache.delete(uid);
            return null;
        });
    cache.set(uid, promise);
    return promise;
}

export function rememberProfile(profile) {
    cache.set(profile.uid, Promise.resolve(profile));
}

// Accounts made before profiles existed have none: create one from the account's name.
// Errors are passed on, so a failed read never overwrites an existing profile.
export async function ensureOwnProfile(user) {
    const ref = doc(db, "users", user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
        const profile = toProfile(user.uid, snap.data({ serverTimestamps: "estimate" }));
        rememberProfile(profile);
        return profile;
    }
    const name = (user.displayName || "Member").trim().slice(0, 50) || "Member";
    await setDoc(ref, { name, bio: "", createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    const profile = { uid: user.uid, name, bio: "", photo: null, createdAt: new Date() };
    rememberProfile(profile);
    return profile;
}
