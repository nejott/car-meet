// Report a meet or a comment: a small popup with a reason, saved for the site owner to look at.
//
// Firestore layout (checked by firestore.rules; nobody can read these on the site):
//   reports/{reporterUid_meetId}            a meet
//   reports/{reporterUid_meetId_commentId}  a comment
//   = { kind, meetId, commentId?, reason, details, targetUid, targetText, reporterUid, createdAt }
// Read them in the Firebase console: Firestore Database > Data > reports.
import { doc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "./firebase-init.js";
import { el } from "./shared.js";
import { icon } from "./icons.js";
import { t } from "./i18n.js";

const REASONS = [
    ["spam", "Spam or advertising"],
    ["scam", "Fake or a scam"],
    ["offensive", "Offensive or dangerous"],
    ["other", "Something else"]
];
const REPORTED_KEY = "ngebut-reported"; // ids already reported from this browser

function reportedIds() {
    try {
        return new Set(JSON.parse(localStorage.getItem(REPORTED_KEY)) || []);
    } catch {
        return new Set();
    }
}

function remember(id) {
    const ids = reportedIds();
    ids.add(id);
    try {
        localStorage.setItem(REPORTED_KEY, JSON.stringify([...ids].slice(-200)));
    } catch {
        // not remembered: the server still refuses a second report
    }
}

let dialog = null;
let parts = null;
let target = null;

function build() {
    dialog = el("dialog", "event-dialog report-dialog");
    dialog.setAttribute("aria-labelledby", "report-title");
    const close = el("button", "close-btn", "×");
    close.type = "button";
    close.setAttribute("aria-label", t("Close"));
    close.addEventListener("click", () => dialog.close());

    const form = el("form", "modal report-modal");
    form.noValidate = true;
    const title = el("h2", "report-title");
    title.id = "report-title";
    const quote = el("p", "report-quote");
    const fieldset = el("fieldset", "report-reasons");
    fieldset.append(el("legend", "field-label", t("What's wrong with it?")));
    REASONS.forEach(([value, label], i) => {
        const option = el("label", "report-reason");
        const radio = el("input");
        radio.type = "radio";
        radio.name = "reason";
        radio.value = value;
        if (i === 0) radio.defaultChecked = true; // also what form.reset() goes back to
        option.append(radio, el("span", "", t(label)));
        fieldset.append(option);
    });
    const detailsField = el("label", "field");
    detailsField.append(el("span", "field-label", t("Anything else? (optional)")));
    const details = el("textarea");
    details.name = "details";
    details.rows = 3;
    details.maxLength = 300;
    details.placeholder = t("Tell us what happened");
    detailsField.append(details);
    const message = el("p", "join-message report-message");
    message.setAttribute("role", "status");
    message.setAttribute("aria-live", "polite");
    const send = el("button", "join-btn report-send", t("Send report"));
    send.type = "submit";
    const note = el("p", "report-note", t("Reports go to the people running NGEBUT. The member isn't told who reported them."));

    form.append(title, quote, fieldset, detailsField, message, send, note);
    dialog.append(close, form);
    document.body.append(dialog);

    dialog.addEventListener("click", e => {
        if (e.target === dialog) dialog.close();
    });
    form.addEventListener("submit", e => {
        e.preventDefault();
        submit();
    });
    parts = { title, quote, form, details, message, send };
}

function reportId(user, what) {
    return what.kind === "meet"
        ? `${user.uid}_${what.meetId}`
        : `${user.uid}_${what.meetId}_${what.commentId}`;
}

function say(text, isError = false) {
    parts.message.textContent = text;
    parts.message.classList.toggle("error", isError);
}

function done(text) {
    say(text);
    parts.send.disabled = true;
    parts.send.textContent = t("Sent");
    setTimeout(() => {
        if (dialog.open) dialog.close();
    }, 1800);
}

async function submit() {
    const { user, ...what } = target;
    const id = reportId(user, what);
    const data = {
        kind: what.kind,
        meetId: what.meetId,
        reason: parts.form.elements.reason.value,
        details: parts.details.value.trim().slice(0, 300),
        targetUid: (what.targetUid || "").slice(0, 128),
        targetText: (what.targetText || "").slice(0, 1100),
        reporterUid: user.uid,
        createdAt: serverTimestamp()
    };
    if (what.kind === "comment") data.commentId = what.commentId;

    parts.send.disabled = true;
    say(t("Sending…"));
    try {
        await setDoc(doc(db, "reports", id), data);
        remember(id);
        done(t("Thanks. We'll take a look."));
    } catch (error) {
        // A second report of the same thing is refused: it's already there
        if (error.code === "permission-denied") {
            remember(id);
            done(t("You've already reported this. Thanks!"));
        } else {
            console.error(error);
            say(t("Couldn't send the report. Please try again."), true);
            parts.send.disabled = false;
        }
    }
}

// what = { kind: "meet" | "comment", meetId, commentId?, targetUid, targetText, quote, user }
export function openReport(what) {
    if (!what.user) {
        window.location.href = "login.html";
        return;
    }
    if (!dialog) build();
    target = what;
    parts.title.textContent = what.kind === "meet" ? t("Report this meet") : t("Report this comment");
    parts.quote.textContent = what.quote || "";
    parts.quote.hidden = !what.quote;
    parts.form.reset();
    parts.send.textContent = t("Send report");
    if (reportedIds().has(reportId(what.user, what))) {
        say(t("You've already reported this. Thanks!"));
        parts.send.disabled = true;
    } else {
        say("");
        parts.send.disabled = false;
    }
    dialog.showModal();
}

// The small "Report" button for a meet popup or a comment
export function reportButton(label, onClick) {
    const button = el("button", "report-btn");
    button.type = "button";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.append(icon("flag", 15));
    button.addEventListener("click", onClick);
    return button;
}
