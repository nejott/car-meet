// Settings page: links to Change password and Delete account.
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { auth } from "./firebase-init.js";

onAuthStateChanged(auth, user => {
    if (!user) {
        window.location.href = "login.html";
        return;
    }
    document.getElementById("settings-email").textContent = "Signed in as " + user.email;
});
