// Home page: meets made by users, details popup, joining, and creating meets (all saved in Firestore).
//
// Firestore layout:
//   meets/{meetId}                     one meet (title, type, location, startsAt, photo, ...)
//   meets/{meetId}/attendees/{userId}  one document per person going
//   meets/{meetId}/comments/{id}       comments under the meet (comments.js)
// firestore.rules checks every write, so keep the two in step.
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
    collection,
    doc,
    query,
    where,
    orderBy,
    onSnapshot,
    setDoc,
    getDocs,
    updateDoc,
    deleteDoc,
    deleteField,
    writeBatch,
    serverTimestamp,
    Timestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { auth, db } from "./firebase-init.js";
import {
    MEET_TYPES,
    MAX_DURATION_HOURS,
    DEFAULT_DURATION_HOURS,
    el,
    formatWhen,
    dateParts,
    meetFromDoc,
    hasEnded,
    meetPicture,
    resizePhoto,
    avatarElement,
    profileUrl
} from "./shared.js";
import { getProfile } from "./profiles.js";
import { attachPlaceSearch, showMap, mapsLink, pickerMap, placeAt } from "./places.js";
import { icon } from "./icons.js";
import { setupComments, commentsRef } from "./comments.js";
import { notify, unnotify, notificationData } from "./notifications.js";

const MAX_AVATARS = 12;

let meets = [];              // upcoming meets, soonest first
let meetsState = "loading";  // "loading" | "ready" | "error"
const attendees = {};        // meet id -> [{ uid, name, joinedAt }]
const attendeeListeners = {}; // meet id -> function that stops listening
let attendeesFailed = false;
let currentUser = null;
let openMeetId = null;       // meet shown in the details popup
let saving = false;          // a join/leave/cancel is being saved
let pendingPhoto = null;     // photo in the create/edit form
let photoChanged = false;    // the photo was added, changed or removed in the form
let photoBusy = false;       // a photo is being shrunk
let editingMeet = null;      // the meet being edited, or null when creating a new one
let pickedPlace = null;      // { label, lat, lng, fromMap } of the place pinned in the form (a suggestion
                             // or a spot tapped on the map), or null if typed by hand
let mapShownFor = null;      // "meetId lat lng" the popup map is showing, so it isn't redrawn on every update
const profiles = {};         // uid -> public profile (or null), for attendee pictures
const loadingProfiles = new Set();

// index.html#meet=ID opens that meet once it has loaded (profile page, notifications, shared links)
let meetToOpen = new URLSearchParams(location.hash.slice(1)).get("meet");

// Filters above the cards, and the search box in the nav bar (index.html?q=... from other pages)
let filterWhen = "any";   // "any" | "today" | "weekend" | "week"
let filterType = "all";   // "all" or one of MEET_TYPES
let searchText = (new URLSearchParams(location.search).get("q") || "").trim();

const grid = document.getElementById("event-grid");
const dialog = document.getElementById("event-dialog");
const joinButton = document.getElementById("join-btn");
const joinMessage = document.getElementById("join-message");
const cancelMeetButton = document.getElementById("cancel-meet-btn");
const editMeetButton = document.getElementById("edit-meet-btn");
const hostActions = document.getElementById("host-actions");
const hostButtons = document.getElementById("host-buttons");
const cancelConfirm = document.getElementById("cancel-confirm");
const cancelKeepButton = document.getElementById("cancel-keep");
const cancelYesButton = document.getElementById("cancel-yes");
const createButton = document.getElementById("create-meet-btn");
const createDialog = document.getElementById("create-dialog");
const createForm = document.getElementById("create-form");
const createMessage = document.getElementById("create-message");
const createSubmit = createForm.querySelector('button[type="submit"]');
const photoInput = document.getElementById("photo-input");
const photoPreview = document.getElementById("photo-preview");
const photoPickerText = document.getElementById("photo-picker-text");
const photoRemove = document.getElementById("photo-remove");
const locationInput = document.getElementById("location-input");
const locationHint = document.getElementById("location-hint");
const mapBox = document.getElementById("modalMap");
const shareButton = document.getElementById("share-btn");
const shareLabel = document.getElementById("share-label");
const filterSummary = document.getElementById("filter-summary");
const navSearch = document.getElementById("nav-search-input"); // made by auth.js, which runs first

const comments = setupComments({
    title: document.getElementById("comments-title"),
    list: document.getElementById("comment-list"),
    form: document.getElementById("comment-form"),
    input: document.getElementById("comment-input"),
    loginNote: document.getElementById("comment-login"),
    getUser: () => currentUser
});

// ---------- Helpers ----------

function userName() {
    return ((currentUser && currentUser.displayName) || "Member").trim().slice(0, 50) || "Member";
}

function countText(meetId) {
    if (attendeesFailed) return "–";
    const list = attendees[meetId];
    return list ? String(list.length) : "…";
}

function hasJoined(meetId) {
    const list = attendees[meetId];
    return Boolean(currentUser && list && list.some(a => a.uid === currentUser.uid));
}

function isHost(meet) {
    return Boolean(currentUser && meet && meet.createdBy === currentUser.uid);
}

// Fetch profiles we haven't loaded yet, then redraw the popup with their pictures
function loadProfiles(uids) {
    uids.forEach(uid => {
        if (uid in profiles || loadingProfiles.has(uid)) return;
        loadingProfiles.add(uid);
        getProfile(uid).then(profile => {
            profiles[uid] = profile;
            loadingProfiles.delete(uid);
            if (openMeetId) renderDialog();
        });
    });
}


// "2025-01-31T18:30" in local time, for datetime-local inputs
function toLocalInputValue(date) {
    const pad = n => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// ---------- Cards ----------

function renderCards() {
    grid.replaceChildren();
    grid.removeAttribute("aria-busy");

    if (meetsState === "loading") {
        grid.setAttribute("aria-busy", "true");
        for (let i = 0; i < 6; i++) grid.append(skeletonCard());
        return;
    }
    if (meetsState === "error") {
        grid.append(el("p", "grid-status", "Couldn't load meets right now. Try refreshing the page."));
        return;
    }
    filterSummary.hidden = true;
    if (meets.length === 0) {
        const empty = el("div", "grid-empty");
        const button = el("button", "create-btn", "+ Create a meet");
        button.type = "button";
        button.addEventListener("click", openCreateForm);
        empty.append(
            el("p", "grid-empty-title", "No upcoming meets yet"),
            el("p", "grid-status", "Be the first: create a meet and others can join it."),
            button
        );
        grid.append(empty);
        return;
    }

    const shown = meets.filter(matchesFilters);
    if (filtersActive()) {
        const words = searchText ? ` for "${searchText}"` : "";
        document.getElementById("filter-summary-text").textContent =
            `${shown.length} of ${meets.length} ${meets.length === 1 ? "meet" : "meets"}${words}`;
        filterSummary.hidden = false;
    }
    if (shown.length === 0) {
        const empty = el("div", "grid-empty");
        const button = el("button", "secondary-btn", "Clear filters");
        button.type = "button";
        button.addEventListener("click", clearFilters);
        empty.append(
            el("p", "grid-empty-title", "No meets match"),
            el("p", "grid-status", "Try another day or type, or search for something else."),
            button
        );
        grid.append(empty);
        return;
    }
    shown.forEach(meet => grid.append(meetCard(meet)));
}

// ---------- Filters and search ----------

function filtersActive() {
    return filterWhen !== "any" || filterType !== "all" || searchText !== "";
}

// This weekend: Saturday 00:00 to Monday 00:00 (the current one on a Saturday or Sunday)
function weekendRange(now) {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    const day = start.getDay(); // 0 = Sunday, 6 = Saturday
    start.setDate(start.getDate() + (day === 0 ? -1 : 6 - day));
    const end = new Date(start);
    end.setDate(end.getDate() + 2);
    return [start, end];
}

function matchesFilters(meet) {
    const now = new Date();
    const start = meet.startsAt;
    const end = new Date(start.getTime() + meet.durationHours * 3600 * 1000);

    if (filterWhen === "today") {
        const tomorrow = new Date(now);
        tomorrow.setHours(24, 0, 0, 0);
        if (start >= tomorrow) return false;
    } else if (filterWhen === "weekend") {
        const [from, to] = weekendRange(now);
        if (start >= to || end <= from) return false;
    } else if (filterWhen === "week") {
        if (start.getTime() >= now.getTime() + 7 * 24 * 3600 * 1000) return false;
    }

    if (filterType !== "all" && meet.type !== filterType) return false;

    if (searchText) {
        const haystack = [meet.title, meet.location, meet.creatorName, meet.type, meet.description].join(" ").toLowerCase();
        return searchText.toLowerCase().split(/\s+/).every(word => haystack.includes(word));
    }
    return true;
}

// The chips in the panel, and the number on the Filters button
function showChips() {
    document.querySelectorAll("#filters .chip").forEach(chip => {
        const on = chip.dataset.when ? chip.dataset.when === filterWhen : chip.dataset.type === filterType;
        chip.setAttribute("aria-pressed", String(on));
    });
    const count = (filterWhen !== "any" ? 1 : 0) + (filterType !== "all" ? 1 : 0);
    const badge = document.getElementById("filter-count");
    badge.textContent = String(count);
    badge.hidden = count === 0;
    filterButton.setAttribute("aria-label", count ? `Filters (${count} on)` : "Filters");
}

// The Filters button opens a panel with the choices; it stays open while choosing
const filterButton = document.getElementById("filter-btn");
const filterPanel = document.getElementById("filters");

function setFiltersOpen(open) {
    filterPanel.hidden = !open;
    filterButton.setAttribute("aria-expanded", String(open));
}

filterButton.addEventListener("click", () => setFiltersOpen(filterPanel.hidden));
document.getElementById("filter-done").addEventListener("click", () => {
    setFiltersOpen(false);
    filterButton.focus();
});
document.getElementById("filter-reset").addEventListener("click", () => {
    filterWhen = "any";
    filterType = "all";
    showChips();
    renderCards();
});
document.addEventListener("click", e => {
    if (!filterPanel.hidden && !filterPanel.contains(e.target) && !filterButton.contains(e.target)) setFiltersOpen(false);
});
document.addEventListener("keydown", e => {
    if (e.key === "Escape" && !filterPanel.hidden) {
        setFiltersOpen(false);
        filterButton.focus();
    }
});

// Keep ?q= in the address, so a reload or a shared link keeps the search
function rememberSearch() {
    const url = location.pathname + (searchText ? "?q=" + encodeURIComponent(searchText) : "") + location.hash;
    history.replaceState(null, "", url);
}

function clearFilters() {
    filterWhen = "any";
    filterType = "all";
    searchText = "";
    if (navSearch) navSearch.value = "";
    rememberSearch();
    showChips();
    renderCards();
}

document.getElementById("filters").addEventListener("click", e => {
    const chip = e.target.closest(".chip");
    if (!chip) return;
    if (chip.dataset.when) filterWhen = chip.dataset.when;
    else filterType = chip.dataset.type;
    showChips();
    renderCards();
});

document.getElementById("filter-clear").addEventListener("click", clearFilters);

if (navSearch) {
    navSearch.value = searchText;
    navSearch.addEventListener("input", () => {
        searchText = navSearch.value.trim();
        rememberSearch();
        renderCards();
    });
    // On the home page the results show right away: Enter only closes the phone keyboard
    navSearch.form.addEventListener("submit", e => {
        e.preventDefault();
        navSearch.blur();
    });
}

// One meet: photo with the type on it, a calendar block, title / time / place, then host and how many are going
function meetCard(meet) {
    const card = el("button", "event-card");
    card.type = "button";
    card.dataset.id = meet.id;

    // The photo with the type on it; without a photo, the type sits above the title instead
    const media = meet.photo ? el("span", "event-media") : null;
    if (media) media.append(meetPicture(meet, "event-picture"), el("span", "event-type", meet.type));

    const date = dateParts(meet.startsAt);
    const calendar = el("span", "event-date");
    calendar.append(el("span", "event-month", date.month), el("span", "event-day", date.day));
    const info = el("span", "event-info");
    if (!media) info.append(el("span", "event-type-inline", meet.type));
    info.append(
        el("span", "event-title", meet.title),
        el("span", "event-when", date.when),
        el("span", "event-location", meet.location)
    );
    const body = el("span", "event-body");
    body.append(calendar, info);

    const host = el("span", "event-host");
    host.append(hostAvatar(meet), el("span", "event-host-name", meet.creatorName));
    const attending = el("span", "event-attending");
    attending.append(el("span", "event-count", countText(meet.id)), " going");
    const joined = el("span", "event-joined", "✓ Going");
    joined.hidden = !hasJoined(meet.id);
    const stats = el("span", "event-stats");
    stats.append(attending, joined);
    const footer = el("span", "event-footer");
    footer.append(host, stats);

    if (media) card.append(media);
    else card.classList.add("no-photo");
    card.append(body, footer);
    card.addEventListener("click", () => openMeet(meet.id));
    return card;
}

// The host's picture (initials until their profile has loaded)
function hostAvatar(meet) {
    const uid = meet.createdBy;
    const profile = profiles[uid];
    const avatar = avatarElement({ name: meet.creatorName, photo: profile && profile.photo }, "event-host-avatar");
    avatar.setAttribute("aria-hidden", "true");
    if (uid && !(uid in profiles) && !loadingProfiles.has(uid)) {
        loadingProfiles.add(uid);
        getProfile(uid).then(loaded => {
            profiles[uid] = loaded;
            loadingProfiles.delete(uid);
            if (!loaded || !loaded.photo) return;
            meets.filter(m => m.createdBy === uid).forEach(m => {
                const old = grid.querySelector(`[data-id="${CSS.escape(m.id)}"] .event-host-avatar`);
                if (old) old.replaceWith(hostAvatar(m));
            });
            if (openMeetId) renderDialog();
        });
    }
    return avatar;
}

// A grey placeholder shaped like a card, shown while meets load
function skeletonCard() {
    const card = el("div", "event-card is-skeleton");
    card.setAttribute("aria-hidden", "true");
    const body = el("span", "event-body");
    const info = el("span", "event-info skeleton-lines");
    info.append(el("span", "skeleton skeleton-line w-80"), el("span", "skeleton skeleton-line w-40"), el("span", "skeleton skeleton-line w-60"));
    body.append(el("span", "skeleton skeleton-date"), info);
    const footer = el("span", "event-footer");
    footer.append(el("span", "skeleton skeleton-line w-30"), el("span", "skeleton skeleton-line w-20"));
    card.append(el("span", "skeleton skeleton-picture"), body, footer);
    return card;
}

function updateCard(meetId) {
    const card = grid.querySelector(`[data-id="${CSS.escape(meetId)}"]`);
    if (!card) return;
    card.querySelector(".event-count").textContent = countText(meetId);
    card.querySelector(".event-joined").hidden = !hasJoined(meetId);
}

function updateAllCards() {
    meets.forEach(meet => updateCard(meet.id));
}

// ---------- Details popup ----------

function openMeet(meetId) {
    openMeetId = meetId;
    joinMessage.textContent = "";
    resetShare();
    renderDialog();
    if (!dialog.open) dialog.showModal();
}

function renderDialog() {
    const meet = meets.find(m => m.id === openMeetId);
    if (!meet) return;

    document.getElementById("modalPicture").replaceChildren(...(meet.photo ? [meetPicture(meet, "modal-picture-img")] : []));
    document.getElementById("modalTitle").textContent = meet.title;
    document.getElementById("modalType").textContent = meet.type;
    const hostLink = el("a", "modal-host-link", meet.creatorName);
    hostLink.href = profileUrl(meet.createdBy);
    document.getElementById("modalHost").replaceChildren("Hosted by ", hostLink);
    document.getElementById("modalDateTime").textContent = formatWhen(meet.startsAt);
    document.getElementById("modalDescription").textContent = meet.description || "No description.";

    const location = document.getElementById("modalLocation");
    location.textContent = meet.location;
    location.href = mapsLink(meet);
    renderMap(meet);

    // Attendees
    const list = attendees[meet.id];
    const avatars = document.getElementById("attendeeAvatars");
    const title = document.getElementById("attendeesTitle");
    avatars.replaceChildren();

    if (attendeesFailed) {
        title.textContent = "Attendees";
        avatars.append(el("p", "attendees-empty", "Couldn't load who's going right now."));
    } else if (!list) {
        title.textContent = "Attendees";
        for (let i = 0; i < 4; i++) avatars.append(el("span", "skeleton skeleton-circle attendee-skeleton"));
    } else if (list.length === 0) {
        title.textContent = "Attendees (0)";
        avatars.append(el("p", "attendees-empty", "No one yet. Be the first!"));
    } else {
        title.textContent = `Attendees (${list.length})`;
        const shown = list.slice(0, MAX_AVATARS);
        loadProfiles(shown.map(person => person.uid));
        shown.forEach(person => {
            // Each attendee links to their profile; their picture shows once it has loaded
            const profile = profiles[person.uid];
            const name = (profile && profile.name) || person.name;
            const link = el("a", "attendee-link");
            link.href = profileUrl(person.uid);
            link.title = name;
            link.setAttribute("aria-label", name);
            const avatar = avatarElement({ name, photo: profile && profile.photo }, "attendee-avatar");
            if (currentUser && person.uid === currentUser.uid) avatar.classList.add("is-you");
            link.append(avatar);
            avatars.append(link);
        });
        if (list.length > MAX_AVATARS) {
            avatars.append(el("span", "attendee-avatar attendee-more", "+" + (list.length - MAX_AVATARS)));
        }
    }

    comments.show(meet);

    hostActions.hidden = !isHost(meet);
    cancelMeetButton.disabled = saving;
    editMeetButton.disabled = saving;
    cancelKeepButton.disabled = saving;
    cancelYesButton.disabled = saving;
    cancelYesButton.textContent = saving ? "Cancelling…" : "Yes, cancel meet";
    updateJoinButton();
}

// A small map under the location, for meets with a pinned place
function renderMap(meet) {
    if (meet.lat === null) {
        mapBox.hidden = true;
        mapShownFor = null;
        return;
    }
    const key = `${meet.id} ${meet.lat} ${meet.lng}`;
    if (mapShownFor === key) return;
    mapShownFor = key;
    mapBox.hidden = false;
    // showMap waits for the map code to load, so the popup is already open when it draws
    showMap(mapBox, meet.lat, meet.lng).catch(error => {
        console.error(error);
        if (mapShownFor === key) mapBox.hidden = true;
    });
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
    } else if (attendeesFailed) {
        joinButton.textContent = "Joining unavailable";
        joinButton.disabled = true;
    } else if (!attendees[openMeetId]) {
        joinButton.textContent = "Loading…";
        joinButton.disabled = true;
    } else if (hasJoined(openMeetId)) {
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
    if (!currentUser || !openMeetId || saving) return;

    const meetId = openMeetId;
    const meet = meets.find(m => m.id === meetId);
    const ref = doc(db, "meets", meetId, "attendees", currentUser.uid);
    const noteId = `join_${meetId}_${currentUser.uid}`; // "... is going to your meet", for the host
    saving = true;
    joinMessage.textContent = "";
    renderDialog();

    try {
        if (action === "join") {
            await setDoc(ref, { name: userName(), joinedAt: serverTimestamp() });
            joinMessage.textContent = "You're in! See you there.";
            if (meet) notify(meet.createdBy, noteId, { type: "join", meetId, meetTitle: meet.title });
        } else if (action === "leave") {
            await deleteDoc(ref);
            joinMessage.textContent = "You've left this meet.";
            if (meet) unnotify(meet.createdBy, noteId);
        }
    } catch (error) {
        console.error(error);
        joinMessage.textContent = "Couldn't save that. Please try again.";
    } finally {
        saving = false;
        if (openMeetId === meetId) renderDialog();
    }
});

// ---------- Share ----------

// A link that opens this meet's popup
function meetLink(meetId) {
    const url = new URL(location.href);
    url.search = "";
    url.hash = "meet=" + encodeURIComponent(meetId);
    return url.href;
}

let shareTimer = null;

function resetShare(text = "Share meet") {
    clearTimeout(shareTimer);
    shareLabel.textContent = text;
    shareButton.classList.remove("is-done");
}

function shareDone(text) {
    resetShare(text);
    shareButton.classList.add("is-done");
    shareTimer = setTimeout(() => resetShare(), 2500);
}

// Phones open their share sheet (WhatsApp, Instagram, ...); computers copy the link
shareButton.addEventListener("click", async () => {
    const meet = meets.find(m => m.id === openMeetId);
    if (!meet) return;
    const url = meetLink(meet.id);
    const onPhone = window.matchMedia("(pointer: coarse)").matches;

    if (onPhone && navigator.share) {
        try {
            await navigator.share({ title: meet.title, text: `${meet.title} · ${formatWhen(meet.startsAt)} · ${meet.location}`, url });
            return;
        } catch (error) {
            if (error.name === "AbortError") return; // closed the share sheet
        }
    }
    shareDone(await copyText(url) ? "Link copied!" : "Couldn't copy the link");
});

async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        // Older browsers, or no permission: copy from a hidden text box instead
        const box = el("textarea");
        box.value = text;
        box.setAttribute("readonly", "");
        box.style.position = "fixed";
        box.style.opacity = "0";
        dialog.append(box); // inside the popup, so the popup keeps the focus
        box.select();
        let copied = false;
        try {
            copied = document.execCommand("copy");
        } catch {
            copied = false;
        }
        box.remove();
        return copied;
    }
}

// Host only: "Cancel meet" first asks inside the popup; "Yes, cancel meet" does it
function showCancelConfirm(show) {
    cancelConfirm.hidden = !show;
    hostButtons.hidden = show;
    (show ? cancelKeepButton : cancelMeetButton).focus();
}

cancelMeetButton.addEventListener("click", () => {
    const meet = meets.find(m => m.id === openMeetId);
    if (!meet || !isHost(meet) || saving) return;
    joinMessage.textContent = "";
    showCancelConfirm(true);
});

cancelKeepButton.addEventListener("click", () => showCancelConfirm(false));

// Escape closes the question first, then the popup. The key itself is caught too, because
// browsers don't always let a page stop the popup's own "cancel" from closing it.
dialog.addEventListener("keydown", e => {
    if (e.key === "Escape" && !cancelConfirm.hidden) {
        e.preventDefault();
        showCancelConfirm(false);
    }
});
dialog.addEventListener("cancel", e => {
    if (!cancelConfirm.hidden) {
        e.preventDefault();
        showCancelConfirm(false);
    }
});

// Delete the meet and everyone's sign-ups for it
cancelYesButton.addEventListener("click", async () => {
    const meet = meets.find(m => m.id === openMeetId);
    if (!meet || !isHost(meet) || saving) return;

    saving = true;
    renderDialog();
    try {
        // One batch holds at most 500 writes. Usually everything fits; if a meet has a huge
        // number of comments, those are deleted first.
        const commentDocs = (await getDocs(commentsRef(meet.id))).docs;
        const people = attendees[meet.id] || [];
        if (commentDocs.length + people.length > 400) {
            for (let i = 0; i < commentDocs.length; i += 450) {
                const chunk = writeBatch(db);
                commentDocs.slice(i, i + 450).forEach(c => chunk.delete(c.ref));
                await chunk.commit();
            }
            commentDocs.length = 0;
        }

        const batch = writeBatch(db);
        commentDocs.forEach(c => batch.delete(c.ref));
        people.forEach(person => batch.delete(doc(db, "meets", meet.id, "attendees", person.uid)));
        // Tell everyone who was going (saved together with the cancel, see firestore.rules)
        const note = await notificationData({ type: "cancel", meetId: meet.id, meetTitle: meet.title });
        const room = 490 - commentDocs.length - people.length;
        people.filter(person => person.uid !== currentUser.uid).slice(0, Math.max(0, room)).forEach(person => {
            batch.set(doc(db, "users", person.uid, "notifications", "cancel_" + meet.id), note);
        });
        batch.delete(doc(db, "meets", meet.id));
        await batch.commit();
        dialog.close();
    } catch (error) {
        console.error(error);
        showCancelConfirm(false);
        joinMessage.textContent = "Couldn't cancel the meet. Please try again.";
    } finally {
        saving = false;
        if (openMeetId) renderDialog();
    }
});

document.getElementById("close-dialog").addEventListener("click", () => dialog.close());
dialog.addEventListener("click", e => {
    if (e.target === dialog) dialog.close(); // click on the dark area around the popup
});
dialog.addEventListener("close", () => {
    openMeetId = null;
    comments.hide();
    resetShare();
    cancelConfirm.hidden = true;  // start with the normal buttons next time
    hostButtons.hidden = false;
    mapShownFor = null; // redraw the map at the right size next time
});

// ---------- Create or edit a meet (one form for both) ----------

function setPhoto(dataUrl) {
    pendingPhoto = dataUrl;
    photoPreview.hidden = !dataUrl;
    photoRemove.hidden = !dataUrl;
    if (dataUrl) {
        photoPreview.src = dataUrl;
        photoPickerText.replaceChildren(icon("camera", 18), " Change photo");
    } else {
        photoPreview.removeAttribute("src");
        photoPickerText.replaceChildren(icon("camera", 18), " Add a photo");
        photoInput.value = "";
    }
}

function setPlace(place) {
    pickedPlace = place;
    locationHint.classList.toggle("is-pinned", Boolean(place));
    if (place && place.fromMap) locationHint.replaceChildren(icon("pin", 14), " Pinned on the map. You can change the name above.");
    else if (place) locationHint.replaceChildren(icon("pin", 14), " Pinned: the meet will show a map.");
    else locationHint.textContent = "Pick a suggestion, or a spot on the map, to show the place on a map.";
    pinRemoveButton.hidden = !place;
    if (mapOpen) {
        if (place) picker.setPin(place.lat, place.lng, { pan: !place.fromMap }).catch(error => console.error(error));
        else picker.clearPin();
    }
}

// Typing by hand drops a pin that came from the suggestions (it may be a different place now),
// but keeps one dropped on the map: the host is only giving the spot a name.
const placeSearch = attachPlaceSearch(locationInput, place => {
    if (!place && pickedPlace && pickedPlace.fromMap) return;
    setPlace(place);
});

// ---------- Pick the location on a map ----------

const mapPickButton = document.getElementById("map-pick-btn");
const pickMapBox = document.getElementById("pick-map-box");
const pickMapHint = document.getElementById("pick-map-hint");
const pinRemoveButton = document.getElementById("pin-remove");
const picker = pickerMap(document.getElementById("pick-map"), pinSpot);
let mapOpen = false;
let spotRun = 0; // counts taps on the map, so only the newest one is used

function mapHint(text, isError = false) {
    pickMapHint.textContent = text;
    pickMapHint.classList.toggle("error", isError);
}

// Where the map starts: the visitor's weather place if they set one, else Jakarta
function defaultCenter() {
    try {
        const saved = JSON.parse(localStorage.getItem("ngebut-weather-place"));
        if (saved && typeof saved.lat === "number" && typeof saved.lng === "number") return [saved.lat, saved.lng];
    } catch {
        // nothing saved
    }
    return [-6.2, 106.85];
}

async function setMapOpen(open) {
    mapOpen = open;
    spotRun++;
    pickMapBox.hidden = !open;
    mapPickButton.setAttribute("aria-expanded", String(open));
    document.getElementById("map-pick-label").textContent = open ? "Hide map" : "Pick on map";
    if (!open) return;
    mapHint(pickedPlace ? "Tap the map to move the pin." : "Tap the map to drop the pin. Tap again to move it.");
    try {
        if (pickedPlace) {
            await picker.show(pickedPlace.lat, pickedPlace.lng, 16);
            await picker.setPin(pickedPlace.lat, pickedPlace.lng);
        } else {
            const [lat, lng] = defaultCenter();
            await picker.show(lat, lng, 12);
            await picker.clearPin();
        }
        pickMapBox.scrollIntoView({ block: "nearest" });
    } catch (error) {
        console.error(error);
        mapHint("Couldn't load the map. Check your connection and try again.", true);
    }
}

mapPickButton.addEventListener("click", () => setMapOpen(!mapOpen));

// A tap on the map: pin the meet there, named after what's at that spot
async function pinSpot(lat, lng) {
    const run = ++spotRun;
    picker.setPin(lat, lng);
    mapHint("Finding the place name…");
    let found = null;
    try {
        found = await placeAt(lat, lng);
    } catch (error) {
        console.error(error); // still pinned, just without a name from the map
    }
    if (run !== spotRun) return; // tapped again, or the map was closed

    if (found && found.inIndonesia === false) {
        mapHint("Meets have to be in Indonesia. Pick a spot in Indonesia.", true);
        if (pickedPlace) picker.setPin(pickedPlace.lat, pickedPlace.lng);
        else picker.clearPin();
        return;
    }

    // Use the spot's name, unless the host already typed a name of their own
    const typed = locationInput.value.trim();
    const ownName = typed && (!pickedPlace || typed !== pickedPlace.label);
    if (!ownName) {
        const name = (found && found.label) || `Pinned spot (${lat.toFixed(5)}, ${lng.toFixed(5)})`;
        locationInput.value = name.slice(0, 100);
    }
    setPlace({ label: locationInput.value.trim(), lat, lng, fromMap: true });
    mapHint("Pinned. Tap the map again to move it.");
}

pinRemoveButton.addEventListener("click", () => {
    spotRun++;
    setPlace(null);
    mapHint("Tap the map to drop the pin.");
});

// meet: the meet to edit, or nothing to create a new one
function openMeetForm(meet = null) {
    if (!currentUser) {
        window.location.href = "login.html";
        return;
    }
    editingMeet = meet;
    createForm.reset();
    setMapOpen(false);
    createMessage.textContent = "";
    createMessage.classList.remove("error");
    photoChanged = false;

    const f = createForm.elements;
    const now = new Date();
    f.startsAt.max = toLocalInputValue(new Date(now.getTime() + 365 * 24 * 3600 * 1000));

    if (meet) {
        f.title.value = meet.title;
        f.type.value = meet.type;
        f.location.value = meet.location;
        f.startsAt.value = toLocalInputValue(meet.startsAt);
        f.description.value = meet.description;
        setPlace(meet.lat !== null ? { label: meet.location, lat: meet.lat, lng: meet.lng } : null);
        // A meet that has already started keeps its time unless the host picks a new one
        f.startsAt.min = meet.startsAt < now ? "" : toLocalInputValue(now);
        setPhoto(meet.photo);
        document.getElementById("createTitle").textContent = "Edit meet";
        createSubmit.textContent = "Save changes";
    } else {
        f.startsAt.min = toLocalInputValue(now);
        setPlace(null);
        setPhoto(null);
        document.getElementById("createTitle").textContent = "Create a meet";
        createSubmit.textContent = "Create meet";
    }

    createDialog.showModal();
}

function openCreateForm() {
    openMeetForm(null);
}

function showCreateError(text) {
    createMessage.textContent = text;
    createMessage.classList.add("error");
}

photoInput.addEventListener("change", async () => {
    const file = photoInput.files[0];
    if (!file) return;
    photoBusy = true;
    createSubmit.disabled = true;
    createMessage.textContent = "";
    photoPickerText.textContent = "Preparing photo…";
    try {
        setPhoto(await resizePhoto(file));
        photoChanged = true;
    } catch (error) {
        console.error(error);
        setPhoto(pendingPhoto); // keep the photo that was there before
        showCreateError(error.message === "not-an-image"
            ? "That file isn't a picture. Pick a JPG or PNG photo."
            : "Couldn't use that photo. Try a different one.");
    } finally {
        photoBusy = false;
        createSubmit.disabled = false;
    }
});

photoRemove.addEventListener("click", () => {
    setPhoto(null);
    photoChanged = true;
});

// Host only: open the form filled in with this meet
editMeetButton.addEventListener("click", () => {
    const meet = meets.find(m => m.id === openMeetId);
    if (!meet || !isHost(meet)) return;
    dialog.close();
    openMeetForm(meet);
});

createButton.addEventListener("click", openCreateForm);
document.getElementById("close-create").addEventListener("click", () => createDialog.close());
createDialog.addEventListener("click", e => {
    if (e.target === createDialog) createDialog.close();
});
createDialog.addEventListener("close", () => {
    editingMeet = null;
    placeSearch.close();
    setMapOpen(false);
});

createForm.addEventListener("submit", async e => {
    e.preventDefault();
    if (!currentUser || photoBusy) return;

    const f = createForm.elements;
    const title = f.title.value.trim();
    const type = f.type.value;
    const location = f.location.value.trim();
    const startsAt = new Date(f.startsAt.value);
    const description = f.description.value.trim();

    // When editing, an unchanged date and time is kept as it was (even if the meet has started)
    const meet = editingMeet;
    const timeUnchanged = Boolean(meet) && f.startsAt.value === toLocalInputValue(meet.startsAt);

    if (!title || !location) return showCreateError("Fill in the name and the location.");
    if (!MEET_TYPES.includes(type)) return showCreateError("Pick a type of meet.");
    if (isNaN(startsAt.getTime())) return showCreateError("Pick a date and time.");
    if (!timeUnchanged && startsAt <= new Date()) return showCreateError("The date and time must be in the future.");
    if (startsAt > new Date(Date.now() + 365 * 24 * 3600 * 1000)) return showCreateError("Meets can be at most a year ahead.");

    createSubmit.disabled = true;
    createMessage.textContent = "";

    if (meet) {
        try {
            const changes = {
                title,
                type,
                location,
                description
            };
            if (pickedPlace) {
                changes.lat = pickedPlace.lat;
                changes.lng = pickedPlace.lng;
            } else {
                changes.lat = deleteField(); // typed by hand: no pin
                changes.lng = deleteField();
            }
            if (!timeUnchanged) changes.startsAt = Timestamp.fromDate(startsAt);
            if (photoChanged) changes.photo = pendingPhoto || deleteField();

            await updateDoc(doc(db, "meets", meet.id), changes);
            createDialog.close();
            if (meets.some(m => m.id === meet.id)) openMeet(meet.id);
        } catch (error) {
            console.error(error);
            showCreateError("Couldn't save your changes. Please try again.");
        } finally {
            createSubmit.disabled = false;
        }
        return;
    }

    try {
        // Save the meet and sign the host up for it in one go
        const meetRef = doc(collection(db, "meets"));
        const meetData = {
            title,
            type,
            location,
            startsAt: Timestamp.fromDate(startsAt),
            durationHours: DEFAULT_DURATION_HOURS, // not asked for: only decides when the meet leaves the list
            description,
            createdBy: currentUser.uid,
            creatorName: userName(),
            createdAt: serverTimestamp()
        };
        if (pickedPlace) {
            meetData.lat = pickedPlace.lat;
            meetData.lng = pickedPlace.lng;
        }
        if (pendingPhoto) meetData.photo = pendingPhoto;

        const batch = writeBatch(db);
        batch.set(meetRef, meetData);
        batch.set(doc(db, "meets", meetRef.id, "attendees", currentUser.uid), {
            name: userName(),
            joinedAt: serverTimestamp()
        });
        await batch.commit();
        createDialog.close();
        if (meets.some(m => m.id === meetRef.id)) openMeet(meetRef.id);
    } catch (error) {
        console.error(error);
        showCreateError("Couldn't create the meet. Please try again.");
    } finally {
        createSubmit.disabled = false;
    }
});

// ---------- Live data ----------

function listenToAttendees(meetId) {
    attendeeListeners[meetId] = onSnapshot(
        collection(db, "meets", meetId, "attendees"),
        snapshot => {
            attendees[meetId] = snapshot.docs
                .map(d => {
                    const data = d.data({ serverTimestamps: "estimate" });
                    return {
                        uid: d.id,
                        name: typeof data.name === "string" && data.name ? data.name : "Member",
                        joinedAt: data.joinedAt ? data.joinedAt.toMillis() : Date.now()
                    };
                })
                .sort((a, b) => a.joinedAt - b.joinedAt);
            updateCard(meetId);
            if (openMeetId === meetId) renderDialog();
        },
        error => {
            console.error(error);
            attendeesFailed = true;
            updateAllCards();
            if (openMeetId) renderDialog();
        }
    );
}

function startListening() {
    // Meets that started up to 12 hours ago may still be on; finished ones are filtered out below.
    const cutoff = Timestamp.fromMillis(Date.now() - MAX_DURATION_HOURS * 3600 * 1000);
    const upcoming = query(collection(db, "meets"), where("startsAt", ">=", cutoff), orderBy("startsAt"));

    onSnapshot(
        upcoming,
        snapshot => {
            meets = snapshot.docs.map(meetFromDoc).filter(meet => !hasEnded(meet));
            meetsState = "ready";

            // Follow attendees of meets on the list; stop following removed ones
            const ids = new Set(meets.map(m => m.id));
            Object.keys(attendeeListeners).forEach(id => {
                if (!ids.has(id)) {
                    attendeeListeners[id]();
                    delete attendeeListeners[id];
                    delete attendees[id];
                }
            });
            meets.forEach(meet => {
                if (!attendeeListeners[meet.id]) listenToAttendees(meet.id);
            });

            renderCards();
            if (openMeetId) {
                if (ids.has(openMeetId)) renderDialog();
                else dialog.close(); // the meet was cancelled
            }

            // Opened from a link like index.html#meet=ID
            if (meetToOpen) {
                const id = meetToOpen;
                meetToOpen = null;
                history.replaceState(null, "", location.pathname + location.search);
                if (ids.has(id)) openMeet(id);
            }
        },
        error => {
            console.error(error);
            meetsState = "error";
            renderCards();
        }
    );
}

// A link to index.html#meet=ID clicked while already on this page (e.g. in the notifications)
window.addEventListener("hashchange", () => {
    const id = new URLSearchParams(location.hash.slice(1)).get("meet");
    if (!id) return;
    if (meetsState !== "ready") {
        meetToOpen = id; // opened once the meets have loaded
        return;
    }
    history.replaceState(null, "", location.pathname + location.search);
    if (meets.some(m => m.id === id)) openMeet(id);
});

// ---------- Start ----------

if (db) {
    renderCards();
    startListening();
    onAuthStateChanged(auth, user => {
        currentUser = user;
        createButton.textContent = user ? "+ Create a meet" : "Log in to create a meet";
        updateAllCards();
        if (openMeetId) renderDialog();
        comments.render();
    });
} else {
    meetsState = "error";
    renderCards();
    createButton.hidden = true;
}
