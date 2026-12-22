// Confirmed e-mail: creating meets and writing comments needs one (firestore.rules), which
// keeps throwaway accounts from spamming. New accounts get the link when they register.
//
// ensureVerified(user) checks again (the link may have been clicked in another tab) and,
// if it's still not confirmed, shows a popup to send the link again and check once clicked.
import { sendEmailVerification, reload } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { el } from "./shared.js";
import { icon } from "./icons.js";
import { t } from "./i18n.js";

// Send the link; it brings the member back to the home page. If this website's address
// isn't allowed as a return address in Firebase, send it without one.
export async function sendVerification(user) {
    const home = new URL("index.html", location.href).href;
    try {
        await sendEmailVerification(user, { url: home });
    } catch (error) {
        if (error.code === "auth/unauthorized-continue-uri" || error.code === "auth/invalid-continue-uri") {
            await sendEmailVerification(user);
        } else {
            throw error;
        }
    }
}

// Firestore goes by the sign-in token, which can still say "not confirmed" after the account
// itself does (the link was clicked in another tab). So: check the token; if it doesn't say so,
// ask Firebase again, and when the e-mail is confirmed now, get a new token that says so.
export async function checkVerified(user) {
    if (!user) return false;
    try {
        if ((await user.getIdTokenResult()).claims.email_verified === true) return true;
        await reload(user);
        if (!user.emailVerified) return false;
        await user.getIdToken(true);
        return true;
    } catch (error) {
        console.error(error);
        return false;
    }
}

let dialog = null;
let parts = null;
let finish = null; // resolves the open ensureVerified()

function sendErrorText(error) {
    if (error && error.code === "auth/too-many-requests") return t("An e-mail was already sent. Check your inbox and spam folder, or wait a few minutes before sending another.");
    if (error && error.code === "auth/network-request-failed") return t("No connection. Check your internet and try again.");
    return t("Couldn't send the e-mail. Please try again.");
}

function build() {
    dialog = el("dialog", "event-dialog verify-dialog");
    dialog.setAttribute("aria-labelledby", "verify-title");
    const close = el("button", "close-btn", "×");
    close.type = "button";
    close.setAttribute("aria-label", t("Close"));
    close.addEventListener("click", () => dialog.close());

    const box = el("div", "modal verify-modal");
    const badge = el("div", "verify-icon");
    badge.append(icon("send", 26));
    const title = el("h2", "verify-title", t("Confirm your e-mail"));
    title.id = "verify-title";
    const text = el("p", "verify-text");
    const message = el("p", "join-message verify-message");
    message.setAttribute("role", "status");
    message.setAttribute("aria-live", "polite");

    const checkButton = el("button", "join-btn", t("I've clicked the link"));
    checkButton.type = "button";
    const sendButton = el("button", "secondary-btn", t("Send the e-mail again"));
    sendButton.type = "button";
    const buttons = el("div", "verify-buttons");
    buttons.append(checkButton, sendButton);
    box.append(badge, title, text, buttons, message);
    dialog.append(close, box);
    document.body.append(dialog);

    dialog.addEventListener("click", e => {
        if (e.target === dialog) dialog.close();
    });
    dialog.addEventListener("close", () => {
        if (finish) finish(false);
        finish = null;
    });

    parts = { text, message, checkButton, sendButton };
}

function say(text, isError = false) {
    parts.message.textContent = text;
    parts.message.classList.toggle("error", isError);
}

// true once the e-mail is confirmed; false if the member closes the popup
export async function ensureVerified(user, reason) {
    if (!user) return false;
    if (await checkVerified(user)) return true;
    if (!dialog) build();

    parts.text.replaceChildren(
        reason || t("To keep spam off NGEBUT, confirm your e-mail before posting."),
        " ",
        t("We sent a link to {email}. Click it, then come back here.", { email: user.email || t("your e-mail") })
    );
    say("");

    parts.checkButton.onclick = async () => {
        parts.checkButton.disabled = true;
        say(t("Checking…"));
        const ok = await checkVerified(user);
        parts.checkButton.disabled = false;
        if (ok) {
            const done = finish;
            finish = null;
            dialog.close();
            if (done) done(true);
        } else {
            say(t("Not confirmed yet. Open the e-mail and click the link first (check your spam folder too)."), true);
        }
    };
    parts.sendButton.onclick = async () => {
        parts.sendButton.disabled = true;
        try {
            await sendVerification(user);
            say(t("Sent! Check your inbox and your spam folder."));
        } catch (error) {
            console.error(error);
            say(sendErrorText(error), true);
        } finally {
            parts.sendButton.disabled = false;
        }
    };

    return new Promise(resolve => {
        finish = resolve;
        dialog.showModal();
        parts.checkButton.focus();
    });
}

export { sendErrorText };
