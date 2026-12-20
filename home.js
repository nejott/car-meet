// Home page: event cards, details popup, and joining meets (saved in Firestore).
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
    collection,
    doc,
    onSnapshot,
    setDoc,
    deleteDoc,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { auth, db } from "./firebase-init.js";

// The meets. Each id is used in Firestore, so if you add, rename or remove a meet,
// change the list of ids in firestore.rules to match and republish the rules.
const events = [
    {
        id: "jdm-sunset-meet",
        emoji: "🏎️",
        title: "JDM Sunset Meet",
        type: "JDM",
        location: "Riverside Park",
        dateTime: "Tomorrow, 6:00 PM",
        duration: "2 hours",
        description: "Join us for a chill sunset meet with JDM enthusiasts. Bring your clean ride and good vibes!"
    },
    {
        id: "euro-cars-coffee",
        emoji: "🚗",
        title: "Euro Cars & Coffee",
        type: "Euro",
        location: "Downtown Parking Garage",
        dateTime: "Saturday, 9:00 AM",
        duration: "3 hours",
        description: "Monthly gathering for European car owners. Coffee and pastries provided. All Euro makes welcome!"
    },
    {
        id: "sunday-cruise",
        emoji: "🏁",
        title: "Sunday Cruise",
        type: "All Cars",
        location: "Highway 1 Scenic Route",
        dateTime: "Sunday, 10:00 AM",
        duration: "4 hours",
        description: "Scenic coastal cruise followed by lunch at the pier. All cars welcome, drive responsibly!"
    },
    {
        id: "racing-night",
        emoji: "💨",
        title: "Racing Night",
        type: "Muscle",
        location: "Circuit Track",
        dateTime: "Friday, 7:00 PM",
        duration: "3 hours",
        description: "High-octane racing event for muscle car enthusiasts. Safety gear required!"
    },
    {
        id: "exotic-car-show",
        emoji: "✨",
        title: "Exotic Car Show",
        type: "Exotic",
        location: "Downtown Convention Center",
        dateTime: "Saturday, 10:00 AM",
        duration: "6 hours",
        description: "Showcase of the finest exotic and luxury vehicles. Photography and networking event!"
    },
    {
        id: "night-rally",
        emoji: "🌙",
        title: "Night Rally",
        type: "All Cars",
        location: "Mountain Roads",
        dateTime: "Friday, 9:00 PM",
        duration: "2 hours",
        description: "Thrilling night drive through scenic mountain roads. Follow the lead car through twists and turns!"
    }
];

const MAX_AVATARS = 12;

const attendees = {};        // event id -> [{ uid, name, joinedAt }], filled in from Firestore
let loadFailed = false;      // true if attendee lists couldn't be read
let currentUser = null;
let openEventId = null;      // event shown in the popup
let saving = false;          // a join/leave is being saved

const grid = document.getElementById("event-grid");
const dialog = document.getElementById("event-dialog");
const joinButton = document.getElementById("join-btn");
const joinMessage = document.getElementById("join-message");

// ---------- Helpers ----------

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function initials(name) {
    const words = name.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return "?";
    const first = Array.from(words[0])[0];
    const last = words.length > 1 ? Array.from(words[words.length - 1])[0] : (Array.from(words[0])[1] || "");
    return (first + last).toUpperCase();
}

function countText(eventId) {
    if (loadFailed) return "–";
    const list = attendees[eventId];
    return list ? String(list.length) : "…";
}

function hasJoined(eventId) {
    const list = attendees[eventId];
    return Boolean(currentUser && list && list.some(a => a.uid === currentUser.uid));
}

// ---------- Cards ----------

function renderCards() {
    grid.replaceChildren();
    events.forEach(event => {
        const card = el("button", "event-card");
        card.type = "button";
        card.dataset.id = event.id;

        const emoji = el("span", "event-emoji", event.emoji);
        emoji.setAttribute("aria-hidden", "true");

        const attending = el("span", "event-attending");
        attending.append("👥 ", el("span", "event-count", countText(event.id)), " attending");

        const joined = el("span", "event-joined", "✓ You're going");
        joined.hidden = !hasJoined(event.id);

        card.append(
            emoji,
            el("span", "event-title", event.title),
            el("span", "event-type", event.type),
            el("span", "event-meta", "📅 " + event.dateTime),
            el("span", "event-meta", "📍 " + event.location),
            attending,
            joined
        );

        card.addEventListener("click", () => openEvent(event.id));
        grid.append(card);
    });
}

function updateCard(eventId) {
    const card = grid.querySelector(`[data-id="${eventId}"]`);
    if (!card) return;
    card.querySelector(".event-count").textContent = countText(eventId);
    card.querySelector(".event-joined").hidden = !hasJoined(eventId);
}

function updateAllCards() {
    events.forEach(event => updateCard(event.id));
}

// ---------- Popup ----------

function openEvent(eventId) {
    openEventId = eventId;
    joinMessage.textContent = "";
    renderDialog();
    dialog.showModal();
}

function renderDialog() {
    const event = events.find(e => e.id === openEventId);
    if (!event) return;

    document.getElementById("modalTitle").textContent = event.title;
    document.getElementById("modalType").textContent = event.type;
    document.getElementById("modalLocation").textContent = event.location;
    document.getElementById("modalDateTime").textContent = event.dateTime;
    document.getElementById("modalDuration").textContent = event.duration;
    document.getElementById("modalDescription").textContent = event.description;

    // Attendees
    const list = attendees[event.id];
    const avatars = document.getElementById("attendeeAvatars");
    const title = document.getElementById("attendeesTitle");
    avatars.replaceChildren();

    if (loadFailed) {
        title.textContent = "Attendees";
        avatars.append(el("p", "attendees-empty", "Couldn't load who's going right now."));
    } else if (!list) {
        title.textContent = "Attendees";
        avatars.append(el("p", "attendees-empty", "Loading…"));
    } else if (list.length === 0) {
        title.textContent = "Attendees (0)";
        avatars.append(el("p", "attendees-empty", "No one yet. Be the first!"));
    } else {
        title.textContent = `Attendees (${list.length})`;
        list.slice(0, MAX_AVATARS).forEach(person => {
            const avatar = el("span", "attendee-avatar", initials(person.name));
            avatar.title = person.name;
            avatar.setAttribute("aria-label", person.name);
            if (currentUser && person.uid === currentUser.uid) avatar.classList.add("is-you");
            avatars.append(avatar);
        });
        if (list.length > MAX_AVATARS) {
            avatars.append(el("span", "attendee-avatar attendee-more", "+" + (list.length - MAX_AVATARS)));
        }
    }

    updateJoinButton();
}

function updateJoinButton() {
    joinButton.classList.remove("is-leave");
    joinButton.disabled = saving;

    if (!db) {
        joinButton.textContent = "Joining unavailable";
        joinButton.disabled = true;
    } else if (!currentUser) {
        joinButton.textContent = "Log in to join";
        joinButton.dataset.action = "login";
    } else if (loadFailed) {
        joinButton.textContent = "Joining unavailable";
        joinButton.disabled = true;
    } else if (!attendees[openEventId]) {
        joinButton.textContent = "Loading…";
        joinButton.disabled = true;
    } else if (hasJoined(openEventId)) {
        joinButton.textContent = "Leave this meet";
        joinButton.dataset.action = "leave";
        joinButton.classList.add("is-leave");
    } else {
        joinButton.textContent = "Join this meet";
        joinButton.dataset.action = "join";
    }
}

joinButton.addEventListener("click", async () => {
    const action = joinButton.dataset.action;
    if (action === "login") {
        window.location.href = "login.html";
        return;
    }
    if (!currentUser || !openEventId || saving) return;

    const eventId = openEventId;
    const ref = doc(db, "events", eventId, "attendees", currentUser.uid);
    saving = true;
    joinMessage.textContent = "";
    updateJoinButton();

    try {
        if (action === "join") {
            const name = (currentUser.displayName || "Member").trim().slice(0, 50) || "Member";
            await setDoc(ref, { name, joinedAt: serverTimestamp() });
            joinMessage.textContent = "You're in! See you there 🚗";
        } else if (action === "leave") {
            await deleteDoc(ref);
            joinMessage.textContent = "You've left this meet.";
        }
    } catch (error) {
        console.error(error);
        joinMessage.textContent = "Couldn't save that. Please try again.";
    } finally {
        saving = false;
        if (openEventId === eventId) renderDialog();
    }
});

document.getElementById("close-dialog").addEventListener("click", () => dialog.close());

// Click on the dark area around the popup closes it
dialog.addEventListener("click", e => {
    if (e.target === dialog) dialog.close();
});

dialog.addEventListener("close", () => {
    openEventId = null;
});

// ---------- Live data ----------

renderCards();

if (db) {
    events.forEach(event => {
        onSnapshot(
            collection(db, "events", event.id, "attendees"),
            snapshot => {
                attendees[event.id] = snapshot.docs
                    .map(d => {
                        const data = d.data({ serverTimestamps: "estimate" });
                        return {
                            uid: d.id,
                            name: typeof data.name === "string" && data.name ? data.name : "Member",
                            joinedAt: data.joinedAt ? data.joinedAt.toMillis() : Date.now()
                        };
                    })
                    .sort((a, b) => a.joinedAt - b.joinedAt);
                updateCard(event.id);
                if (openEventId === event.id) renderDialog();
            },
            error => {
                console.error(error);
                loadFailed = true;
                updateAllCards();
                if (openEventId) renderDialog();
            }
        );
    });

    onAuthStateChanged(auth, user => {
        currentUser = user;
        updateAllCards();
        if (openEventId) renderDialog();
    });
} else {
    loadFailed = true;
    updateAllCards();
}
