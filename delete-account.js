// Delete account page: removes the user's meets, sign-ups, comments, follows, notifications
// and profile, then the account itself.
import {
    onAuthStateChanged,
    EmailAuthProvider,
    reauthenticateWithCredential,
    deleteUser
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
    collection,
    doc,
    query,
    where,
    getDocs,
    writeBatch
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { auth, db } from "./firebase-init.js";
import { friendlyError } from "./auth.js";
import { t } from "./i18n.js";

const form = document.getElementById("delete-form");
const button = form.querySelector('button[type="submit"]');
const message = form.querySelector(".join-message");
let deleting = false; // stops the "signed out" redirect to the login page while deleting

function showMessage(text, isError = false) {
    message.textContent = text;
    message.classList.toggle("error", isError);
}

// Save writes in groups (one batch holds at most 500), keeping their order
async function commitInChunks(writes) {
    for (let i = 0; i < writes.length; i += 450) {
        const batch = writeBatch(db);
        writes.slice(i, i + 450).forEach(write => write(batch));
        await batch.commit();
    }
}

async function deleteEverything(user) {
    const writes = [];

    // 1. Meets you host: everyone's sign-ups and comments first, then the meet itself
    const hosted = await getDocs(query(collection(db, "meets"), where("createdBy", "==", user.uid)));
    const hostedIds = new Set();
    for (const meetDoc of hosted.docs) {
        hostedIds.add(meetDoc.id);
        const [signUps, comments] = await Promise.all([
            getDocs(collection(db, "meets", meetDoc.id, "attendees")),
            getDocs(collection(db, "meets", meetDoc.id, "comments"))
        ]);
        signUps.docs.forEach(s => writes.push(batch => batch.delete(s.ref)));
        comments.docs.forEach(c => writes.push(batch => batch.delete(c.ref)));
        writes.push(batch => batch.delete(meetDoc.ref));
    }

    // 2. On everyone else's meets: your sign-up, your comments, and the notifications they sent
    //    the host (deleting one that doesn't exist does nothing)
    const allMeets = await getDocs(collection(db, "meets"));
    for (const meetDoc of allMeets.docs) {
        if (hostedIds.has(meetDoc.id)) continue;
        const hostId = meetDoc.data().createdBy;
        writes.push(batch => batch.delete(doc(db, "meets", meetDoc.id, "attendees", user.uid)));
        if (hostId) writes.push(batch => batch.delete(doc(db, "users", hostId, "notifications", `join_${meetDoc.id}_${user.uid}`)));
        const mine = await getDocs(query(collection(db, "meets", meetDoc.id, "comments"), where("uid", "==", user.uid)));
        mine.docs.forEach(c => {
            writes.push(batch => batch.delete(c.ref));
            if (hostId) writes.push(batch => batch.delete(doc(db, "users", hostId, "notifications", "comment_" + c.id)));
        });
    }

    // 3. Who you follow and who follows you, on both sides
    const [following, followers] = await Promise.all([
        getDocs(collection(db, "users", user.uid, "following")),
        getDocs(collection(db, "users", user.uid, "followers"))
    ]);
    following.docs.forEach(f => {
        writes.push(batch => batch.delete(f.ref));
        writes.push(batch => batch.delete(doc(db, "users", f.id, "followers", user.uid)));
        writes.push(batch => batch.delete(doc(db, "users", f.id, "notifications", "follow_" + user.uid)));
    });
    followers.docs.forEach(f => {
        writes.push(batch => batch.delete(f.ref));
        writes.push(batch => batch.delete(doc(db, "users", f.id, "following", user.uid)));
    });

    // 4. Your notifications and your public profile
    const notifications = await getDocs(collection(db, "users", user.uid, "notifications"));
    notifications.docs.forEach(n => writes.push(batch => batch.delete(n.ref)));
    writes.push(batch => batch.delete(doc(db, "users", user.uid)));

    await commitInChunks(writes);
    await deleteUser(user);
}

form.addEventListener("submit", async e => {
    e.preventDefault();
    const user = auth.currentUser;
    const password = document.getElementById("delete-password").value;

    if (!password) return showMessage(t("Enter your password."), true);
    if (!document.getElementById("delete-confirm").checked) return showMessage(t("Tick the box to confirm."), true);

    button.disabled = true;
    showMessage("");
    try {
        // Firebase asks for the password again before deleting an account
        await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
        deleting = true;
        showMessage(t("Deleting your account…"));
        await deleteEverything(user);
        window.location.href = "index.html";
    } catch (error) {
        console.error(error);
        deleting = false;
        const wrongPassword = ["auth/invalid-credential", "auth/wrong-password"].includes(error.code);
        showMessage(wrongPassword ? t("That password is wrong.") : friendlyError(error), true);
        button.disabled = false;
    }
});

onAuthStateChanged(auth, user => {
    if (!user && !deleting) window.location.href = "login.html";
});
