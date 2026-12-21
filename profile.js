// Profile page. profile.html shows your own profile; profile.html?uid=... shows anyone's.
// What's shown comes from the person's public profile (users/{uid}) and the meets they host.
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
import { MAX_DURATION_HOURS, el, formatWhen, meetFromDoc, hasEnded, meetPicture, avatarElement } from "./shared.js";
import { getProfile, ensureOwnProfile } from "./profiles.js";
import { countFollows, isFollowing, followButton } from "./follows.js";

const requestedUid = new URLSearchParams(location.search).get("uid");
const hostingList = document.getElementById("hosting-list");
const goingList = document.getElementById("going-list");
let shownUid = null;

// One meet as a row; upcoming meets link to their popup on the home page
function meetRow(meet) {
    const ended = hasEnded(meet);
    const row = el(ended ? "div" : "a", "meet-row" + (ended ? " is-ended" : ""));
    if (!ended) row.href = "index.html#meet=" + encodeURIComponent(meet.id);

    const info = el("span", "meet-row-info");
    info.append(
        el("span", "meet-row-title", meet.title),
        el("span", "meet-row-meta", formatWhen(meet.startsAt)),
        el("span", "meet-row-meta", meet.location)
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

// Upcoming meets first (soonest first), then ended ones (most recent first)
function sortForProfile(meets) {
    const upcoming = meets.filter(m => !hasEnded(m)).sort((a, b) => a.startsAt - b.startsAt);
    const ended = meets.filter(hasEnded).sort((a, b) => b.startsAt - a.startsAt);
    return [...upcoming, ...ended];
}

function setFollowerCount(n) {
    document.getElementById("followers-count").textContent = String(n);
    document.getElementById("followers-word").textContent = n === 1 ? "follower" : "followers";
}

// Follower counts, and a Follow button on other people's profiles
async function showFollows(uid, user, isOwn) {
    const slot = document.getElementById("follow-slot");
    try {
        const [counts, following] = await Promise.all([
            countFollows(uid),
            user && !isOwn ? isFollowing(user.uid, uid) : false
        ]);
        let followers = counts.followers;
        setFollowerCount(followers);
        document.getElementById("following-count").textContent = String(counts.following);
        document.getElementById("hero-follows").hidden = false;

        if (isOwn) return;
        if (!user) {
            const login = el("a", "follow-btn", "Follow");
            login.href = "login.html";
            login.title = "Log in to follow";
            slot.replaceChildren(login);
            return;
        }
        slot.replaceChildren(followButton(user.uid, uid, following, nowFollowing => {
            followers += nowFollowing ? 1 : -1;
            setFollowerCount(followers);
        }));
    } catch (error) {
        console.error(error); // the profile still shows without them
    }
}

async function showProfile(uid, user) {
    const isOwn = Boolean(user && user.uid === uid);

    const [profile, hostedSnap] = await Promise.all([
        isOwn ? ensureOwnProfile(user).catch(() => null) : getProfile(uid),
        getDocs(query(collection(db, "meets"), where("createdBy", "==", uid)))
    ]);
    const hosted = sortForProfile(hostedSnap.docs.map(meetFromDoc));

    if (!profile && hosted.length === 0 && !isOwn) {
        document.getElementById("hero-name").textContent = "Profile not found";
        document.getElementById("hero-avatar").replaceChildren(avatarElement({ name: "?" }, "hero-avatar-inner"));
        document.getElementById("hosting-section").hidden = true;
        return;
    }

    // Name: from the profile, else from their meets, else the account
    const name = (profile && profile.name) || (hosted[0] && hosted[0].creatorName) || (isOwn && user.displayName) || "Member";
    document.title = "NGEBUT - " + name;
    document.getElementById("hero-name").textContent = name;
    document.getElementById("hero-avatar").replaceChildren(avatarElement({ name, photo: profile && profile.photo }, "hero-avatar-inner"));
    if (profile && profile.createdAt) {
        document.getElementById("hero-since").textContent =
            "Member since " + profile.createdAt.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    }
    document.getElementById("edit-profile-link").hidden = !isOwn;
    if (profile) showFollows(uid, user, isOwn); // runs alongside the rest

    // Bio
    const bio = profile && profile.bio.trim();
    const bioText = document.getElementById("hero-bio");
    if (bio) {
        bioText.textContent = bio;
        document.getElementById("bio-section").hidden = false;
    } else if (isOwn) {
        const link = el("a", "inline-link", "Add one on Edit profile");
        link.href = "edit-profile.html";
        bioText.replaceChildren("You haven't written a bio yet. ", link, ".");
        bioText.classList.add("is-empty");
        document.getElementById("bio-section").hidden = false;
    }

    // Meets they host
    document.getElementById("hosting-title").textContent = isOwn ? "Meets I'm hosting" : "Meets hosted";
    document.getElementById("hosting-section").hidden = false;
    showList(hostingList, hosted, isOwn
        ? ["You're not hosting any meets. ", homeLink("Create one on the home page"), "."]
        : [name + " isn't hosting any meets."]);

    // Your own profile also lists upcoming meets by others that you've joined
    if (isOwn) {
        document.getElementById("going-section").hidden = false;
        const cutoff = Timestamp.fromMillis(Date.now() - MAX_DURATION_HOURS * 3600 * 1000);
        const upcomingSnap = await getDocs(query(collection(db, "meets"), where("startsAt", ">=", cutoff), orderBy("startsAt")));
        const others = upcomingSnap.docs.map(meetFromDoc).filter(m => !hasEnded(m) && m.createdBy !== uid);
        const signUps = await Promise.all(others.map(m => getDoc(doc(db, "meets", m.id, "attendees", uid))));
        showList(goingList, others.filter((m, i) => signUps[i].exists()),
            ["You haven't joined any upcoming meets. ", homeLink("Find one on the home page"), "."]);
    }
}

onAuthStateChanged(auth, async user => {
    const uid = requestedUid || (user && user.uid);
    if (!uid) {
        window.location.href = "login.html"; // "my profile" needs an account
        return;
    }
    if (uid === shownUid) return;
    shownUid = uid;

    try {
        await showProfile(uid, user);
    } catch (error) {
        console.error(error);
        document.getElementById("hero-name").textContent = "Couldn't load this profile";
        document.getElementById("hero-avatar").replaceChildren(avatarElement({ name: "?" }, "hero-avatar-inner"));
        document.getElementById("hosting-section").hidden = true;
        document.getElementById("going-section").hidden = true;
    }
});
