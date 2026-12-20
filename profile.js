// Profile page: your details, meets you host, and upcoming meets you've joined.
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
import { MAX_DURATION_HOURS, el, initials, formatWhen, meetFromDoc, hasEnded, meetPicture } from "./shared.js";

const hostingList = document.getElementById("hosting-list");
const goingList = document.getElementById("going-list");

// One meet as a row; upcoming meets link to their popup on the home page
function meetRow(meet) {
    const ended = hasEnded(meet);
    const row = el(ended ? "div" : "a", "meet-row" + (ended ? " is-ended" : ""));
    if (!ended) row.href = "index.html#meet=" + encodeURIComponent(meet.id);

    const info = el("span", "meet-row-info");
    info.append(
        el("span", "meet-row-title", meet.title),
        el("span", "meet-row-meta", "📅 " + formatWhen(meet.startsAt)),
        el("span", "meet-row-meta", "📍 " + meet.location)
    );

    row.append(meetPicture(meet, "meet-row-picture"), info, el("span", "meet-row-badge", ended ? "Ended" : meet.type));
    return row;
}

// emptyParts: text and links shown when there are no meets
function showList(container, meets, emptyParts) {
    container.replaceChildren();
    if (meets.length === 0) {
        const empty = el("p", "grid-status");
        empty.append(...emptyParts);
        container.append(empty);
        return;
    }
    meets.forEach(meet => container.append(meetRow(meet)));
}

function homeLink(text) {
    const a = el("a", "inline-link", text);
    a.href = "index.html";
    return a;
}

async function loadMeets(user) {
    // Meets you host: upcoming first (soonest first), then ended ones (most recent first)
    const hostedSnap = await getDocs(query(collection(db, "meets"), where("createdBy", "==", user.uid)));
    const hosted = hostedSnap.docs.map(meetFromDoc);
    const upcomingHosted = hosted.filter(m => !hasEnded(m)).sort((a, b) => a.startsAt - b.startsAt);
    const endedHosted = hosted.filter(hasEnded).sort((a, b) => b.startsAt - a.startsAt);
    showList(hostingList, [...upcomingHosted, ...endedHosted],
        ["You're not hosting any meets. ", homeLink("Create one on the home page"), "."]);

    // Upcoming meets by others that you've joined
    const cutoff = Timestamp.fromMillis(Date.now() - MAX_DURATION_HOURS * 3600 * 1000);
    const upcomingSnap = await getDocs(query(collection(db, "meets"), where("startsAt", ">=", cutoff), orderBy("startsAt")));
    const others = upcomingSnap.docs.map(meetFromDoc).filter(m => !hasEnded(m) && m.createdBy !== user.uid);
    const signUps = await Promise.all(others.map(m => getDoc(doc(db, "meets", m.id, "attendees", user.uid))));
    const joined = others.filter((m, i) => signUps[i].exists());
    showList(goingList, joined,
        ["You haven't joined any upcoming meets. ", homeLink("Find one on the home page"), "."]);
}

onAuthStateChanged(auth, async user => {
    if (!user) {
        window.location.href = "login.html";
        return;
    }

    const name = user.displayName || "Member";
    document.getElementById("hero-avatar").textContent = initials(name);
    document.getElementById("hero-name").textContent = name;
    document.getElementById("hero-email").textContent = user.email || "";
    if (user.metadata.creationTime) {
        const since = new Date(user.metadata.creationTime);
        document.getElementById("hero-since").textContent =
            "Member since " + since.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    }

    try {
        await loadMeets(user);
    } catch (error) {
        console.error(error);
        [hostingList, goingList].forEach(list => {
            list.replaceChildren(el("p", "grid-status", "Couldn't load your meets right now. Try refreshing the page."));
        });
    }
});
