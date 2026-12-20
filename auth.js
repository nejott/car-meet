// Accounts with Firebase Authentication (email + password).
// Loaded as a module by login.html and index.html.
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
    getAuth,
    onAuthStateChanged,
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    updateProfile,
    sendPasswordResetEmail,
    signOut
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { firebaseConfig } from "./firebase-config.js";

const isConfigured = !firebaseConfig.apiKey.startsWith("PASTE_");
const auth = isConfigured ? getAuth(initializeApp(firebaseConfig)) : null;

// ---------- Messages ----------

const errorMessages = {
    "auth/invalid-credential": "Wrong e-mail or password.",
    "auth/wrong-password": "Wrong e-mail or password.",
    "auth/user-not-found": "Wrong e-mail or password.",
    "auth/invalid-email": "That e-mail address doesn't look right.",
    "auth/missing-email": "Enter your e-mail address first.",
    "auth/missing-password": "Enter your password.",
    "auth/email-already-in-use": "An account with this e-mail already exists. Try logging in.",
    "auth/weak-password": "Password must be at least 6 characters.",
    "auth/user-disabled": "This account has been disabled.",
    "auth/too-many-requests": "Too many attempts. Wait a few minutes and try again.",
    "auth/network-request-failed": "No connection. Check your internet and try again.",
    "auth/operation-not-allowed": "E-mail sign-in isn't turned on in Firebase yet.",
    "auth/unauthorized-domain": "This website's address isn't allowed in Firebase yet."
};

function friendlyError(error) {
    return errorMessages[error.code] || "Something went wrong. Please try again.";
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

// ---------- Login page ----------

const loginForm = document.querySelector("#login-form form");
const registerForm = document.querySelector("#register-form form");

if (loginForm && registerForm) {
    if (!isConfigured) {
        [loginForm, registerForm].forEach(form => {
            form.addEventListener("submit", e => {
                e.preventDefault();
                showMessage(form, "Firebase isn't set up yet: add your project's settings to firebase-config.js.", true);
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
                window.location.href = "index.html";
            }).finally(() => { busy = false; });
        });

        const forgotLink = document.getElementById("forgot-password");
        if (forgotLink) {
            forgotLink.addEventListener("click", async e => {
                e.preventDefault();
                const email = document.getElementById("login-email").value.trim();
                if (!email) {
                    showMessage(loginForm, "Type your e-mail above, then click \"Forgot password?\" again.", true);
                    return;
                }
                try {
                    await sendPasswordResetEmail(auth, email);
                    showMessage(loginForm, "If that e-mail has an account, a reset link is on its way.");
                } catch (error) {
                    console.error(error);
                    showMessage(loginForm, friendlyError(error), true);
                }
            });
        }
    }
}

// ---------- Navigation bar (home page) ----------

const loginButton = document.querySelector(".navbar .login-btn");
const userBox = document.getElementById("nav-user");

if (auth && loginButton && userBox) {
    const userName = document.getElementById("nav-user-name");
    const logoutButton = document.getElementById("logout-btn");

    onAuthStateChanged(auth, user => {
        loginButton.hidden = Boolean(user);
        userBox.hidden = !user;
        if (user) {
            userName.textContent = "Hi, " + (user.displayName || user.email);
        }
    });

    logoutButton.addEventListener("click", () => signOut(auth));
}
