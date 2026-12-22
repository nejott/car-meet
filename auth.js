// Accounts with Firebase Authentication (email + password).
// Loaded as a module by every page: runs the login page forms and the nav bar's profile menu.
import { t, lang, translatePage, setupLangButtons } from "./i18n.js"; // first: translates the page
import {
    onAuthStateChanged,
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    updateProfile,
    sendPasswordResetEmail,
    signOut
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { auth, isConfigured } from "./firebase-init.js";
import { avatarElement } from "./shared.js";
import { ensureOwnProfile } from "./profiles.js";
import { setupFriendsPanel } from "./friends.js";
import { setupNotifications } from "./notifications.js";
import { iconHtml } from "./icons.js";
import { sendVerification } from "./verify.js";

// ---------- Messages ----------

const errorMessages = {
    "auth/invalid-credential": t("Wrong e-mail or password."),
    "auth/wrong-password": t("Wrong e-mail or password."),
    "auth/user-not-found": t("Wrong e-mail or password."),
    "auth/invalid-email": t("That e-mail address doesn't look right."),
    "auth/missing-email": t("Enter your e-mail address first."),
    "auth/missing-password": t("Enter your password."),
    "auth/email-already-in-use": t("An account with this e-mail already exists. Try logging in."),
    "auth/weak-password": t("Password must be at least 6 characters."),
    "auth/user-disabled": t("This account has been disabled."),
    "auth/too-many-requests": t("Too many attempts. Wait a few minutes and try again."),
    "auth/network-request-failed": t("No connection. Check your internet and try again."),
    "auth/operation-not-allowed": t("E-mail sign-in isn't turned on in Firebase yet."),
    "auth/unauthorized-domain": t("This website's address isn't allowed in Firebase yet."),
    "auth/requires-recent-login": t("For your security, log out and log back in, then try again.")
};

export function friendlyError(error) {
    return errorMessages[error.code] || t("Something went wrong. Please try again.");
}

function showMessage(form, text, isError = false) {
    const message = form.querySelector(".form-message");
    if (!message) return;
    message.textContent = text;
    message.classList.toggle("error", isError);
}

// Disable the submit button while a request runs, so it can't be sent twice
async function runWithButton(form, work) {
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
        await work();
    } catch (error) {
        console.error(error);
        showMessage(form, friendlyError(error), true);
    } finally {
        button.disabled = false;
    }
}

// Firebase's own e-mails (confirm your e-mail, reset password) in the site's language
if (auth) auth.languageCode = lang;

// ---------- Theme ----------
// Only signed-in members can use light mode (theme.js); tell it who's signed in, on every page.
if (auth && window.ngebutTheme) {
    onAuthStateChanged(auth, user => window.ngebutTheme.setSignedIn(Boolean(user)));
}

// ---------- Login page ----------

const loginForm = document.querySelector("#login-form form");
const registerForm = document.querySelector("#register-form form");

if (loginForm && registerForm) {
    if (!isConfigured) {
        [loginForm, registerForm].forEach(form => {
            form.addEventListener("submit", e => {
                e.preventDefault();
                showMessage(form, t("Firebase isn't set up yet: add your project's settings to firebase-config.js."), true);
            });
        });
    } else {
        // Already signed in? Go straight to the home page.
        // Skipped while a login/register is running, so registering can save the name first.
        let busy = false;
        onAuthStateChanged(auth, user => {
            if (user && !busy) window.location.href = "index.html";
        });

        loginForm.addEventListener("submit", e => {
            e.preventDefault();
            const email = document.getElementById("login-email").value.trim();
            const password = document.getElementById("login-password").value;
            busy = true;
            runWithButton(loginForm, async () => {
                await signInWithEmailAndPassword(auth, email, password);
                window.location.href = "index.html";
            }).finally(() => { busy = false; });
        });

        registerForm.addEventListener("submit", e => {
            e.preventDefault();
            const name = document.getElementById("register-name").value.trim();
            const email = document.getElementById("register-email").value.trim();
            const password = document.getElementById("register-password").value;
            busy = true;
            runWithButton(registerForm, async () => {
                const { user } = await createUserWithEmailAndPassword(auth, email, password);
                await updateProfile(user, { displayName: name });
                try {
                    await ensureOwnProfile(user); // the public profile others see
                } catch (error) {
                    console.error(error); // made later, when the nav loads
                }
                try {
                    await sendVerification(user); // needed before creating meets or commenting (verify.js)
                } catch (error) {
                    console.error(error); // can be sent again later
                }
                window.location.href = "index.html";
            }).finally(() => { busy = false; });
        });

        const forgotLink = document.getElementById("forgot-password");
        if (forgotLink) {
            forgotLink.addEventListener("click", async e => {
                e.preventDefault();
                const email = document.getElementById("login-email").value.trim();
                if (!email) {
                    showMessage(loginForm, t("Type your e-mail above, then click \"Forgot password?\" again."), true);
                    return;
                }
                try {
                    await sendPasswordResetEmail(auth, email);
                    showMessage(loginForm, t("If that e-mail has an account, a reset link is on its way."));
                } catch (error) {
                    console.error(error);
                    showMessage(loginForm, friendlyError(error), true);
                }
            });
        }
    }
}

// ---------- Navigation bar: Login button or profile menu ----------
// Pages with <nav class="navbar" id="navbar"></nav> get the bar filled in here.

const NAV_HTML = `
    <a href="index.html" class="nav-logo-link">NGEBUT</a>
    <form class="nav-search" id="nav-search" role="search" action="index.html">
        ${iconHtml("search", 18, "nav-search-icon")}
        <input type="search" name="q" id="nav-search-input" placeholder="Search meets" aria-label="Search meets" autocomplete="off" maxlength="60">
        <button type="button" class="nav-search-close" id="nav-search-close" aria-label="Close search">${iconHtml("close", 18)}</button>
    </form>
    <div class="nav-right">
    <button type="button" class="nav-icon-btn nav-search-open" id="nav-search-open" aria-label="Search meets" title="Search meets">${iconHtml("search", 20)}</button>
    <button type="button" class="lang-btn" id="nav-lang" data-lang-toggle hidden>ID</button>
    <a href="login.html" class="login-btn" id="nav-login" hidden>Login</a>
    <div class="nav-user" id="nav-user" hidden>
        <a href="my-meets.html" class="nav-link" id="nav-my-meets">My meets</a>
        <div class="notif-menu">
            <button type="button" class="nav-icon-btn" id="notif-btn" aria-label="Notifications" title="Notifications"
                    aria-expanded="false" aria-controls="notif-panel">
                ${iconHtml("bell", 21)}
                <span class="notif-badge" id="notif-badge" aria-hidden="true" hidden></span>
            </button>
            <div class="nav-panel notif-panel" id="notif-panel" role="dialog" aria-label="Notifications" hidden>
                <div class="nav-panel-title">Notifications</div>
                <div class="notif-list"></div>
            </div>
        </div>
        <div class="friends-menu">
            <button type="button" class="nav-icon-btn friends-btn" id="friends-btn" aria-label="Friends" title="Friends"
                    aria-expanded="false" aria-controls="friends-panel">
                ${iconHtml("users", 22)}
            </button>
            <div class="nav-panel friends-panel" id="friends-panel" role="dialog" aria-label="Friends" hidden>
                <input type="search" class="friends-search" placeholder="Find members by name" aria-label="Find members by name" autocomplete="off" maxlength="50">
                <div class="friends-tabs" role="tablist">
                    <button type="button" class="friends-tab is-selected" role="tab" data-tab="following" aria-selected="true">Following <span class="friends-tab-count"></span></button>
                    <button type="button" class="friends-tab" role="tab" data-tab="followers" aria-selected="false">Followers <span class="friends-tab-count"></span></button>
                </div>
                <div class="friends-list" aria-live="polite"></div>
            </div>
        </div>
        <div class="profile-menu" id="profile-menu">
        <button type="button" class="profile-btn" id="profile-btn" aria-expanded="false" aria-controls="profile-dropdown">
            <span class="profile-avatar" id="nav-avatar" aria-hidden="true"></span>
            <span class="profile-name" id="nav-user-name"></span>
            <span class="profile-caret" aria-hidden="true">▾</span>
        </button>
        <div class="profile-dropdown" id="profile-dropdown" hidden>
            <div class="dropdown-header">
                <span class="dropdown-name" id="dropdown-name"></span>
                <span class="dropdown-email" id="dropdown-email"></span>
            </div>
            <a href="profile.html" class="dropdown-item">${iconHtml("user", 18)} My profile</a>
            <a href="my-meets.html" class="dropdown-item dropdown-my-meets">${iconHtml("calendar", 18)} My meets</a>
            <a href="settings.html" class="dropdown-item">${iconHtml("settings", 18)} Settings</a>
            <button type="button" class="dropdown-item dropdown-theme" role="switch" aria-checked="true" data-theme-toggle>
                ${iconHtml("moon", 18)} Dark mode <span class="switch" aria-hidden="true"></span>
            </button>
            <button type="button" class="dropdown-item" data-lang-toggle>
                ${iconHtml("globe", 18)} Language <span class="dropdown-lang-value"></span>
            </button>
            <button type="button" class="dropdown-item dropdown-logout" id="logout-btn">${iconHtml("logout", 18)} Log out</button>
        </div>
        </div>
    </div>
    </div>`;

const navbar = document.getElementById("navbar");

export async function logOut() {
    await signOut(auth);
    if (window.ngebutTheme) window.ngebutTheme.setSignedIn(false); // dark again, without waiting
    window.location.href = "index.html";
}

// Show the signed-in user's picture and name in the nav.
// edit-profile.js calls this with the new profile after saving.
export function refreshNav(user, profile) {
    if (!navbar) return;
    document.getElementById("nav-login").hidden = Boolean(user);
    document.getElementById("nav-lang").hidden = Boolean(user); // signed in: it's in the profile menu
    document.getElementById("nav-user").hidden = !user;
    if (!user) return;
    const name = (profile && profile.name) || user.displayName || "Member";
    document.getElementById("nav-avatar").replaceChildren(avatarElement({ name, photo: profile && profile.photo }, "nav-avatar-inner"));
    document.getElementById("nav-user-name").textContent = name;
    document.getElementById("dropdown-name").textContent = name;
    document.getElementById("dropdown-email").textContent = user.email || "";
}

if (navbar) {
    navbar.innerHTML = NAV_HTML;
    translatePage(navbar);
    setupLangButtons(navbar);
    if (window.ngebutTheme) window.ngebutTheme.apply(window.ngebutTheme.current()); // set the menu's dark mode switch

    // Mark the page we're on in the menu
    const page = location.pathname.split("/").pop() || "index.html";
    navbar.querySelectorAll(".dropdown-item[href], .nav-link").forEach(link => {
        if (link.getAttribute("href") === page && !location.search) link.setAttribute("aria-current", "page");
    });

    const userBox = document.getElementById("profile-menu");
    const profileButton = document.getElementById("profile-btn");
    const dropdown = document.getElementById("profile-dropdown");

    const setDropdown = open => {
        dropdown.hidden = !open;
        profileButton.setAttribute("aria-expanded", String(open));
    };

    profileButton.addEventListener("click", () => setDropdown(dropdown.hidden));

    // Close on a click outside the menu, or on Escape
    document.addEventListener("click", e => {
        if (!dropdown.hidden && !userBox.contains(e.target)) setDropdown(false);
    });
    document.addEventListener("keydown", e => {
        if (e.key === "Escape" && !dropdown.hidden) {
            setDropdown(false);
            profileButton.focus();
        }
    });

    document.getElementById("logout-btn").addEventListener("click", logOut);

    // Friends and notifications panels: opening one closes the others and the profile menu
    const friendsButton = document.getElementById("friends-btn");
    const notifButton = document.getElementById("notif-btn");
    const friends = setupFriendsPanel({
        button: friendsButton,
        panel: document.getElementById("friends-panel"),
        getUser: () => auth && auth.currentUser
    });
    const notifications = setupNotifications({
        button: notifButton,
        panel: document.getElementById("notif-panel"),
        badge: document.getElementById("notif-badge")
    });
    friendsButton.addEventListener("click", () => {
        setDropdown(false);
        notifications.close();
    });
    notifButton.addEventListener("click", () => {
        setDropdown(false);
        friends.close();
    });
    profileButton.addEventListener("click", () => {
        friends.close();
        notifications.close();
    });

    // Search: typing on the home page filters the meets (home.js); elsewhere Enter opens the
    // home page with the search (index.html?q=...). On phones the box opens from a button.
    const searchForm = document.getElementById("nav-search");
    const searchInput = document.getElementById("nav-search-input");
    const setSearchOpen = open => {
        navbar.classList.toggle("is-searching", open);
        if (open) searchInput.focus();
    };
    document.getElementById("nav-search-open").addEventListener("click", () => setSearchOpen(true));
    document.getElementById("nav-search-close").addEventListener("click", () => setSearchOpen(false));
    searchInput.addEventListener("keydown", e => {
        if (e.key === "Escape" && navbar.classList.contains("is-searching")) setSearchOpen(false);
    });
    searchForm.addEventListener("submit", e => {
        if (!searchInput.value.trim()) e.preventDefault();
    });
    if (page === "index.html" || page === "") {
        searchInput.value = new URLSearchParams(location.search).get("q") || "";
        if (searchInput.value) navbar.classList.add("is-searching"); // phones: keep the search showing
    }

    if (auth) {
        onAuthStateChanged(auth, async user => {
            notifications.setUser(user);
            refreshNav(user, null);
            if (!user) return;
            try {
                refreshNav(user, await ensureOwnProfile(user));
            } catch (error) {
                console.error(error); // the nav still works with the account's name
            }
        });
    } else {
        document.getElementById("nav-login").hidden = false;
        document.getElementById("nav-lang").hidden = false;
    }
}

// ---------- Installable app ----------
// sw.js lets phones install NGEBUT and opens saved pages without a connection.
if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("sw.js").catch(error => console.error(error));
}
