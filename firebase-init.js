// Starts Firebase once; auth.js and home.js both import from here.
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { firebaseConfig, appCheckSiteKey } from "./firebase-config.js";

export const isConfigured = !firebaseConfig.apiKey.startsWith("PASTE_");

const app = isConfigured ? initializeApp(firebaseConfig) : null;

// App Check, once a reCAPTCHA v3 site key is set in firebase-config.js. It must start before
// Firestore is used, so it's loaded here (only then, so the site doesn't load it for nothing).
if (app && appCheckSiteKey) {
    try {
        const { initializeAppCheck, ReCaptchaV3Provider } =
            await import("https://www.gstatic.com/firebasejs/13.5.1/firebase-app-check.js");
        initializeAppCheck(app, {
            provider: new ReCaptchaV3Provider(appCheckSiteKey),
            isTokenAutoRefreshEnabled: true
        });
    } catch (error) {
        console.error(error); // the site still works while App Check isn't enforced
    }
}

export const auth = app ? getAuth(app) : null;
export const db = app ? getFirestore(app) : null;
