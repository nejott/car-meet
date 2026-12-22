// Change password page.
import {
    onAuthStateChanged,
    EmailAuthProvider,
    reauthenticateWithCredential,
    updatePassword
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { auth } from "./firebase-init.js";
import { friendlyError } from "./auth.js";
import { t } from "./i18n.js";

const form = document.getElementById("password-form");
const button = form.querySelector('button[type="submit"]');
const message = form.querySelector(".join-message");

function showMessage(text, isError = false) {
    message.textContent = text;
    message.classList.toggle("error", isError);
}

form.addEventListener("submit", async e => {
    e.preventDefault();
    const user = auth.currentUser;
    const current = document.getElementById("current-password").value;
    const next = document.getElementById("new-password").value;
    const repeat = document.getElementById("confirm-password").value;

    if (!current) return showMessage(t("Enter your current password."), true);
    if (next.length < 6) return showMessage(t("New password must be at least 6 characters."), true);
    if (next !== repeat) return showMessage(t("The new passwords don't match."), true);

    button.disabled = true;
    showMessage("");
    try {
        // Firebase asks for the current password again before changing it
        await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, current));
        await updatePassword(user, next);
        form.reset();
        showMessage(t("Password changed."));
    } catch (error) {
        console.error(error);
        const wrongPassword = ["auth/invalid-credential", "auth/wrong-password"].includes(error.code);
        showMessage(wrongPassword ? t("Your current password is wrong.") : friendlyError(error), true);
    } finally {
        button.disabled = false;
    }
});

onAuthStateChanged(auth, user => {
    if (!user) window.location.href = "login.html";
});
