// Settings page: change display name, change password, delete account.
import {
    onAuthStateChanged,
    updateProfile,
    EmailAuthProvider,
    reauthenticateWithCredential,
    updatePassword,
    deleteUser
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
    collection,
    doc,
    query,
    where,
    orderBy,
    getDocs,
    getDoc,
    writeBatch,
    Timestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { auth, db } from "./firebase-init.js";
import { refreshNav, friendlyError } from "./auth.js";
import { MAX_DURATION_HOURS } from "./shared.js";

const nameForm = document.getElementById("name-form");
const passwordForm = document.getElementById("password-form");
const deleteForm = document.getElementById("delete-form");
let deleting = false; // stops the "signed out" redirect while the account is being deleted

// ---------- Helpers ----------

function showMessage(form, text, isError = false) {
    const message = form.querySelector(".join-message");
    message.textContent = text;
    message.classList.toggle("error", isError);
}

// Disable the form's button while saving, and turn errors into plain messages
async function runForm(form, work) {
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    showMessage(form, "");
    try {
        await work();
    } catch (error) {
        console.error(error);
        const wrongPassword = ["auth/invalid-credential", "auth/wrong-password"].includes(error.code);
        showMessage(form, wrongPassword ? "That password is wrong." : friendlyError(error), true);
    } finally {
        button.disabled = false;
    }
}

// Firebase asks for the password again before sensitive changes
async function confirmPassword(user, password) {
    const credential = EmailAuthProvider.credential(user.email, password);
    await reauthenticateWithCredential(user, credential);
}

// Save writes in groups (one batch holds at most 500), keeping their order
async function commitInChunks(writes) {
    for (let i = 0; i < writes.length; i += 450) {
        const batch = writeBatch(db);
        writes.slice(i, i + 450).forEach(write => write(batch));
        await batch.commit();
    }
}

function upcomingMeetsQuery() {
    const cutoff = Timestamp.fromMillis(Date.now() - MAX_DURATION_HOURS * 3600 * 1000);
    return query(collection(db, "meets"), where("startsAt", ">=", cutoff), orderBy("startsAt"));
}

// ---------- Display name ----------

nameForm.addEventListener("submit", e => {
    e.preventDefault();
    const user = auth.currentUser;
    const name = document.getElementById("display-name").value.trim();
    if (!name) return showMessage(nameForm, "Enter a name.", true);

    runForm(nameForm, async () => {
        await updateProfile(user, { displayName: name });

        // Show the new name on meets you host and on upcoming meets you've joined
        const writes = [];
        const hosted = await getDocs(query(collection(db, "meets"), where("createdBy", "==", user.uid)));
        hosted.docs.forEach(d => writes.push(batch => batch.update(d.ref, { creatorName: name })));

        const upcoming = await getDocs(upcomingMeetsQuery());
        const signUps = await Promise.all(upcoming.docs.map(d => getDoc(doc(db, "meets", d.id, "attendees", user.uid))));
        signUps.forEach(signUp => {
            if (signUp.exists()) writes.push(batch => batch.update(signUp.ref, { name }));
        });

        await commitInChunks(writes);
        refreshNav(auth.currentUser);
        showMessage(nameForm, "Name saved.");
    });
});

// ---------- Password ----------

passwordForm.addEventListener("submit", e => {
    e.preventDefault();
    const user = auth.currentUser;
    const current = document.getElementById("current-password").value;
    const next = document.getElementById("new-password").value;
    const repeat = document.getElementById("confirm-password").value;

    if (!current) return showMessage(passwordForm, "Enter your current password.", true);
    if (next.length < 6) return showMessage(passwordForm, "New password must be at least 6 characters.", true);
    if (next !== repeat) return showMessage(passwordForm, "The new passwords don't match.", true);

    runForm(passwordForm, async () => {
        await confirmPassword(user, current);
        await updatePassword(user, next);
        passwordForm.reset();
        showMessage(passwordForm, "Password changed.");
    });
});

// ---------- Delete account ----------

deleteForm.addEventListener("submit", e => {
    e.preventDefault();
    const user = auth.currentUser;
    const password = document.getElementById("delete-password").value;

    if (!password) return showMessage(deleteForm, "Enter your password.", true);
    if (!document.getElementById("delete-confirm").checked) {
        return showMessage(deleteForm, "Tick the box to confirm.", true);
    }

    runForm(deleteForm, async () => {
        await confirmPassword(user, password);
        deleting = true;
        showMessage(deleteForm, "Deleting your account…");
        try {
            await deleteEverything(user);
        } catch (error) {
            deleting = false;
            throw error;
        }
        window.location.href = "index.html";
    });
});

// Remove the user's meets and sign-ups, then the account itself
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

    await commitInChunks(writes);
    await deleteUser(user);
}

// ---------- Start ----------

let filled = false;
onAuthStateChanged(auth, user => {
    if (!user) {
        if (!deleting) window.location.href = "login.html";
        return;
    }
    if (!filled) {
        document.getElementById("display-name").value = user.displayName || "";
        filled = true;
    }
});
