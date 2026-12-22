// Edit profile page: picture, name and bio (what others see on your profile).
import { onAuthStateChanged, updateProfile } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
    collection,
    doc,
    query,
    where,
    orderBy,
    getDocs,
    getDoc,
    updateDoc,
    writeBatch,
    deleteField,
    serverTimestamp,
    Timestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { auth, db } from "./firebase-init.js";
import { refreshNav } from "./auth.js";
import { MAX_DURATION_HOURS, MAX_BIO_CHARS, avatarElement, resizeAvatar } from "./shared.js";
import { ensureOwnProfile, rememberProfile } from "./profiles.js";
import { t } from "./i18n.js";

const form = document.getElementById("profile-form");
const nameInput = document.getElementById("profile-name");
const bioInput = document.getElementById("profile-bio");
const bioCounter = document.getElementById("bio-counter");
const avatarInput = document.getElementById("avatar-input");
const avatarPreview = document.getElementById("avatar-preview");
const avatarPickText = document.getElementById("avatar-pick-text");
const avatarRemove = document.getElementById("avatar-remove");
const saveButton = form.querySelector('button[type="submit"]');
const message = form.querySelector(".join-message");

let profile = null;          // the saved profile
let pendingAvatar = null;    // picture shown in the form
let avatarChanged = false;
let avatarBusy = false;

function showMessage(text, isError = false) {
    message.textContent = text;
    message.classList.toggle("error", isError);
}

function showAvatar() {
    avatarPreview.replaceChildren(avatarElement({ name: nameInput.value || "Member", photo: pendingAvatar }, "avatar-preview-inner"));
    avatarRemove.hidden = !pendingAvatar;
    avatarPickText.textContent = pendingAvatar ? t("Change picture") : t("Choose picture");
}

function updateCounter() {
    bioCounter.textContent = `${bioInput.value.length} / ${MAX_BIO_CHARS}`;
}

// Show the new name on meets you host and on upcoming meets you've joined
async function updateNameOnMeets(uid, name) {
    const writes = [];
    const hosted = await getDocs(query(collection(db, "meets"), where("createdBy", "==", uid)));
    hosted.docs.forEach(d => writes.push(batch => batch.update(d.ref, { creatorName: name })));

    const cutoff = Timestamp.fromMillis(Date.now() - MAX_DURATION_HOURS * 3600 * 1000);
    const upcoming = await getDocs(query(collection(db, "meets"), where("startsAt", ">=", cutoff), orderBy("startsAt")));
    const signUps = await Promise.all(upcoming.docs.map(d => getDoc(doc(db, "meets", d.id, "attendees", uid))));
    signUps.forEach(signUp => {
        if (signUp.exists()) writes.push(batch => batch.update(signUp.ref, { name }));
    });

    // One batch holds at most 500 writes
    for (let i = 0; i < writes.length; i += 450) {
        const batch = writeBatch(db);
        writes.slice(i, i + 450).forEach(write => write(batch));
        await batch.commit();
    }
}

avatarInput.addEventListener("change", async () => {
    const file = avatarInput.files[0];
    if (!file) return;
    avatarBusy = true;
    saveButton.disabled = true;
    avatarPickText.textContent = t("Preparing…");
    showMessage("");
    try {
        pendingAvatar = await resizeAvatar(file);
        avatarChanged = true;
    } catch (error) {
        console.error(error);
        showMessage(error.message === "not-an-image"
            ? t("That file isn't a picture. Pick a JPG or PNG photo.")
            : t("Couldn't use that picture. Try a different one."), true);
    } finally {
        avatarBusy = false;
        saveButton.disabled = false;
        avatarInput.value = "";
        showAvatar();
    }
});

avatarRemove.addEventListener("click", () => {
    pendingAvatar = null;
    avatarChanged = true;
    showAvatar();
});

bioInput.addEventListener("input", updateCounter);
nameInput.addEventListener("input", () => {
    if (!pendingAvatar) showAvatar(); // initials follow the name
});

form.addEventListener("submit", async e => {
    e.preventDefault();
    const user = auth.currentUser;
    if (!user || !profile || avatarBusy) return;

    const name = nameInput.value.trim();
    const bio = bioInput.value.trim();
    if (!name) return showMessage(t("Enter a name."), true);
    if (bio.length > MAX_BIO_CHARS) return showMessage(t("Keep your bio under {n} characters.", { n: MAX_BIO_CHARS }), true);

    saveButton.disabled = true;
    showMessage("");
    try {
        const changes = { name, nameLower: name.toLowerCase(), bio, updatedAt: serverTimestamp() };
        if (avatarChanged) changes.photo = pendingAvatar || deleteField();
        await updateDoc(doc(db, "users", user.uid), changes);

        if (name !== profile.name || name !== user.displayName) {
            await updateProfile(user, { displayName: name });
            await updateNameOnMeets(user.uid, name);
        }

        profile = { ...profile, name, bio, photo: pendingAvatar };
        avatarChanged = false;
        rememberProfile(profile);
        refreshNav(user, profile);
        showMessage(t("Profile saved."));
    } catch (error) {
        console.error(error);
        showMessage(t("Couldn't save your profile. Please try again."), true);
    } finally {
        saveButton.disabled = false;
    }
});

onAuthStateChanged(auth, async user => {
    if (!user) {
        window.location.href = "login.html";
        return;
    }
    if (profile) return; // already filled in

    saveButton.disabled = true;
    try {
        profile = await ensureOwnProfile(user);
        nameInput.value = profile.name;
        bioInput.value = profile.bio;
        pendingAvatar = profile.photo;
        updateCounter();
        showAvatar();
        saveButton.disabled = false;
    } catch (error) {
        console.error(error);
        showMessage(t("Couldn't load your profile. Try refreshing the page."), true);
    }
});
