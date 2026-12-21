// Delete account page: removes the user's meets, sign-ups and profile, then the account itself.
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

    // 1. Meets you host: everyone's sign-ups first, then the meet itself
    const hosted = await getDocs(query(collection(db, "meets"), where("createdBy", "==", user.uid)));
    const hostedIds = new Set();
    for (const meetDoc of hosted.docs) {
        hostedIds.add(meetDoc.id);
        const signUps = await getDocs(collection(db, "meets", meetDoc.id, "attendees"));
        signUps.docs.forEach(s => writes.push(batch => batch.delete(s.ref)));
        writes.push(batch => batch.delete(meetDoc.ref));
    }

    // 2. Your sign-ups on everyone else's meets (deleting one that doesn't exist does nothing)
    const allMeets = await getDocs(collection(db, "meets"));
    allMeets.docs.forEach(meetDoc => {
        if (!hostedIds.has(meetDoc.id)) {
            writes.push(batch => batch.delete(doc(db, "meets", meetDoc.id, "attendees", user.uid)));
        }
    });

    // 3. Who you follow and who follows you, on both sides
    const [following, followers] = await Promise.all([
        getDocs(collection(db, "users", user.uid, "following")),
        getDocs(collection(db, "users", user.uid, "followers"))
    ]);
    following.docs.forEach(f => {
        writes.push(batch => batch.delete(f.ref));
        writes.push(batch => batch.delete(doc(db, "users", f.id, "followers", user.uid)));
    });
    followers.docs.forEach(f => {
        writes.push(batch => batch.delete(f.ref));
        writes.push(batch => batch.delete(doc(db, "users", f.id, "following", user.uid)));
    });

    // 4. Your public profile
    writes.push(batch => batch.delete(doc(db, "users", user.uid)));

    await commitInChunks(writes);
    await deleteUser(user);
}

form.addEventListener("submit", async e => {
    e.preventDefault();
    const user = auth.currentUser;
    const password = document.getElementById("delete-password").value;

    if (!password) return showMessage("Enter your password.", true);
    if (!document.getElementById("delete-confirm").checked) return showMessage("Tick the box to confirm.", true);

    button.disabled = true;
    showMessage("");
    try {
        // Firebase asks for the password again before deleting an account
        await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
        deleting = true;
        showMessage("Deleting your account…");
        await deleteEverything(user);
        window.location.href = "index.html";
    } catch (error) {
        console.error(error);
        deleting = false;
        const wrongPassword = ["auth/invalid-credential", "auth/wrong-password"].includes(error.code);
        showMessage(wrongPassword ? "That password is wrong." : friendlyError(error), true);
        button.disabled = false;
    }
});

onAuthStateChanged(auth, user => {
    if (!user && !deleting) window.location.href = "login.html";
});
