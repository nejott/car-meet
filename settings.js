// Settings page: links to Change password and Delete account, and confirming the e-mail.
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { auth } from "./firebase-init.js";
import { sendVerification, checkVerified, sendErrorText } from "./verify.js";
import { t } from "./i18n.js";

const note = document.getElementById("verify-note");
const message = document.getElementById("verify-message");
const sendButton = document.getElementById("verify-send");
const checkButton = document.getElementById("verify-check");

function say(text, isError = false) {
    message.textContent = text;
    message.classList.toggle("error", isError);
}

onAuthStateChanged(auth, async user => {
    if (!user) {
        window.location.href = "login.html";
        return;
    }
    document.getElementById("settings-email").textContent = t("Signed in as {email}", { email: user.email });
    note.hidden = await checkVerified(user);
});

sendButton.addEventListener("click", async () => {
    sendButton.disabled = true;
    try {
        await sendVerification(auth.currentUser);
        say(t("Sent to {email}. Check your inbox and your spam folder.", { email: auth.currentUser.email }));
    } catch (error) {
        console.error(error);
        say(sendErrorText(error), true);
    } finally {
        sendButton.disabled = false;
    }
});

checkButton.addEventListener("click", async () => {
    checkButton.disabled = true;
    say(t("Checking…"));
    if (await checkVerified(auth.currentUser)) {
        note.hidden = true;
    } else {
        say(t("Not confirmed yet. Open the e-mail and click the link first (check your spam folder too)."), true);
    }
    checkButton.disabled = false;
});
