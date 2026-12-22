// My meets page: the meets you host and the ones you've joined, upcoming and past.
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
    collection,
    doc,
    query,
    where,
    orderBy,
    getDocs,
    getDoc,
    Timestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { auth, db } from "./firebase-init.js";
import { el, meetFromDoc, hasEnded, meetRow } from "./shared.js";
import { t } from "./i18n.js";

// Meets you joined are looked up among those from the last 60 days (each one is checked),
// so very old ones you went to aren't listed. Meets you hosted are always listed.
const LOOK_BACK_DAYS = 60;

const list = document.getElementById("my-list");
const tabs = [...document.querySelectorAll(".page-tab")];
let tab = "upcoming";
let mine = null;     // { upcoming: [...], past: [...] } of { meet, hosting }, or "error"
let shownUid = null;

async function load(uid) {
    const since = Timestamp.fromMillis(Date.now() - LOOK_BACK_DAYS * 24 * 3600 * 1000);
    const [hostedSnap, recentSnap] = await Promise.all([
        getDocs(query(collection(db, "meets"), where("createdBy", "==", uid))),
        getDocs(query(collection(db, "meets"), where("startsAt", ">=", since), orderBy("startsAt")))
    ]);
    const hosted = hostedSnap.docs.map(meetFromDoc);
    const others = recentSnap.docs.map(meetFromDoc).filter(m => m.createdBy !== uid);
    const signUps = await Promise.all(others.map(m => getDoc(doc(db, "meets", m.id, "attendees", uid))));
    const joined = others.filter((m, i) => signUps[i].exists());

    const all = [
        ...hosted.map(meet => ({ meet, hosting: true })),
        ...joined.map(meet => ({ meet, hosting: false }))
    ];
    return {
        upcoming: all.filter(x => !hasEnded(x.meet)).sort((a, b) => a.meet.startsAt - b.meet.startsAt),
        past: all.filter(x => hasEnded(x.meet)).sort((a, b) => b.meet.startsAt - a.meet.startsAt)
    };
}

function homeLink(text) {
    const a = el("a", "inline-link", text);
    a.href = "index.html";
    return a;
}

function render() {
    tabs.forEach(t => {
        const selected = t.dataset.tab === tab;
        t.classList.toggle("is-selected", selected);
        t.setAttribute("aria-selected", String(selected));
        t.querySelector(".page-tab-count").textContent = mine && mine !== "error" ? String(mine[t.dataset.tab].length) : "";
        if (selected) list.setAttribute("aria-labelledby", t.id);
    });
    if (!mine) return; // the placeholders from my-meets.html are still showing

    if (mine === "error") {
        list.replaceChildren(el("p", "grid-status", t("Couldn't load your meets right now. Try refreshing the page.")));
        return;
    }

    const items = mine[tab];
    if (items.length === 0) {
        const empty = el("p", "grid-status");
        if (tab === "upcoming") empty.append(t("You're not hosting or going to any meets. "), homeLink(t("Find one or create your own")), ".");
        else empty.append(t("No past meets yet."));
        list.replaceChildren(empty);
        return;
    }

    list.replaceChildren(...items.map(({ meet, hosting }) => {
        const ended = hasEnded(meet);
        const row = meetRow(meet, hosting ? (ended ? t("Hosted") : t("Hosting")) : (ended ? t("Went") : t("Going")));
        if (hosting) row.querySelector(".meet-row-badge").classList.add("is-hosting");
        return row;
    }));
}

tabs.forEach(t => t.addEventListener("click", () => {
    tab = t.dataset.tab;
    render();
}));

// Arrow keys move between the two tabs
document.querySelector(".page-tabs").addEventListener("keydown", e => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const next = tabs[(tabs.findIndex(t => t.dataset.tab === tab) + 1) % tabs.length];
    tab = next.dataset.tab;
    render();
    next.focus();
});

onAuthStateChanged(auth, async user => {
    if (!user) {
        window.location.href = "login.html";
        return;
    }
    if (user.uid === shownUid) return;
    shownUid = user.uid;
    try {
        mine = await load(user.uid);
    } catch (error) {
        console.error(error);
        mine = "error";
    }
    render();
});
