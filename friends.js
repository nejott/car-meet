// The Friends panel that drops down from the people button in the nav bar (set up by auth.js).
// Shows who you follow and who follows you, and lets you search members by name.
import { el, avatarElement, profileUrl, skeletonRows } from "./shared.js";
import { getProfile } from "./profiles.js";
import { listFollows, searchMembers, followButton } from "./follows.js";
import { t } from "./i18n.js";

const SEARCH_MIN_CHARS = 2;

export function setupFriendsPanel({ button, panel, getUser }) {
    const searchInput = panel.querySelector(".friends-search");
    const tabs = [...panel.querySelectorAll(".friends-tab")];
    const list = panel.querySelector(".friends-list");

    let tab = "following";   // "following" | "followers"
    let followingIds = null; // Set of uids you follow, loaded when the panel opens
    let followerIds = null;
    let loadedFor = null;    // uid the lists were last loaded for
    let searchTimer = null;
    let searchRun = 0;

    function status(text) {
        list.replaceChildren(el("p", "friends-status", text));
    }

    function setCounts() {
        tabs.forEach(t => {
            const ids = t.dataset.tab === "following" ? followingIds : followerIds;
            t.querySelector(".friends-tab-count").textContent = ids ? String(ids.size) : "";
        });
    }

    // One person: picture and name (links to their profile), and a Follow button
    function personRow(person) {
        const user = getUser();
        const row = el("div", "friends-row");
        const link = el("a", "friends-person");
        link.href = profileUrl(person.uid);
        link.append(avatarElement(person, "friends-avatar"), el("span", "friends-name", person.name));
        row.append(link);
        if (user && person.uid !== user.uid) {
            const following = Boolean(followingIds && followingIds.has(person.uid));
            row.append(followButton(user.uid, person.uid, following, nowFollowing => {
                if (!followingIds) return;
                if (nowFollowing) followingIds.add(person.uid);
                else followingIds.delete(person.uid);
                setCounts();
            }));
        } else if (user) {
            row.append(el("span", "friends-you", t("You")));
        }
        return row;
    }

    async function showPeople(uids, emptyText) {
        if (uids.length === 0) {
            status(emptyText);
            return;
        }
        const people = await Promise.all(uids.map(async uid => {
            const profile = await getProfile(uid);
            return { uid, name: (profile && profile.name) || "Member", photo: profile && profile.photo };
        }));
        list.replaceChildren(...people.map(personRow));
    }

    function showTab() {
        tabs.forEach(t => {
            const selected = t.dataset.tab === tab;
            t.setAttribute("aria-selected", String(selected));
            t.classList.toggle("is-selected", selected);
        });
        if (!followingIds) return;
        if (tab === "following") {
            showPeople([...followingIds], t("You're not following anyone yet. Search for members above, or tap Follow on someone's profile."));
        } else {
            showPeople([...followerIds], t("No one follows you yet."));
        }
    }

    async function load() {
        const user = getUser();
        if (!user) return;
        // Loaded again on every open, in case you followed someone on a profile page since
        if (loadedFor !== user.uid) list.replaceChildren(...skeletonRows(3));
        try {
            const [following, followers] = await Promise.all([
                listFollows(user.uid, "following"),
                listFollows(user.uid, "followers")
            ]);
            followingIds = new Set(following);
            followerIds = new Set(followers);
            loadedFor = user.uid;
            setCounts();
            if (!searchInput.value.trim()) showTab();
        } catch (error) {
            console.error(error);
            status(t("Couldn't load your friends right now. Try again in a moment."));
        }
    }

    async function search() {
        const text = searchInput.value.trim();
        const run = ++searchRun;
        panel.classList.toggle("is-searching", text.length > 0);
        if (!text) {
            showTab();
            return;
        }
        if (text.length < SEARCH_MIN_CHARS) {
            status(t("Keep typing…"));
            return;
        }
        list.replaceChildren(...skeletonRows(2));
        try {
            const people = await searchMembers(text);
            if (run !== searchRun) return; // a newer search has started
            if (!followingIds) await load();
            if (people.length === 0) status(t("No members found starting with \"{text}\".", { text }));
            else list.replaceChildren(...people.map(personRow));
        } catch (error) {
            console.error(error);
            if (run === searchRun) status(t("Couldn't search right now. Try again in a moment."));
        }
    }

    function setOpen(open) {
        panel.hidden = !open;
        button.setAttribute("aria-expanded", String(open));
        if (open) {
            load();
            searchInput.focus();
        }
    }

    button.addEventListener("click", () => setOpen(panel.hidden));
    tabs.forEach(t => t.addEventListener("click", () => {
        tab = t.dataset.tab;
        showTab();
    }));
    searchInput.addEventListener("input", () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(search, 300);
    });

    // Close on a click outside, or on Escape
    document.addEventListener("click", e => {
        if (!panel.hidden && !panel.contains(e.target) && !button.contains(e.target)) setOpen(false);
    });
    document.addEventListener("keydown", e => {
        if (e.key === "Escape" && !panel.hidden) {
            setOpen(false);
            button.focus();
        }
    });

    return { close: () => setOpen(false) };
}
