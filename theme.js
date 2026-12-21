// Light / dark mode. Loaded in <head> of every page (not as a module), so the theme is set
// before anything is drawn and the page never flashes in the wrong colors.
//
// Dark is the default. Only signed-in members can switch (the "Dark mode" switch in the
// profile menu); visitors who aren't signed in always get dark mode. Whether someone is
// signed in isn't known until Firebase has loaded, so auth.js remembers it here
// (setSignedIn) for the next page load.
(function () {
    var THEME_KEY = "ngebut-theme";
    var SIGNED_IN_KEY = "ngebut-signed-in";
    var root = document.documentElement;

    function read(key) {
        try {
            return localStorage.getItem(key);
        } catch (e) {
            return null; // storage blocked
        }
    }

    function write(key, value) {
        try {
            if (value === null) localStorage.removeItem(key);
            else localStorage.setItem(key, value);
        } catch (e) {
            // can't remember it, but still switch for now
        }
    }

    // The member's own choice, kept even while signed out so it comes back on the next login
    function chosen() {
        return read(THEME_KEY) === "light" ? "light" : "dark";
    }

    function current() {
        return read(SIGNED_IN_KEY) === "1" ? chosen() : "dark";
    }

    function apply(theme) {
        root.setAttribute("data-theme", theme);
        // The switch says whether dark mode is on
        document.querySelectorAll("[data-theme-toggle]").forEach(function (button) {
            button.setAttribute("aria-checked", String(theme === "dark"));
        });
    }

    apply(current());

    // Called by auth.js whenever someone signs in or out
    function setSignedIn(signedIn) {
        write(SIGNED_IN_KEY, signedIn ? "1" : null);
        apply(current());
    }

    // The switch in the profile menu (built later by auth.js, so the click is caught on the page)
    document.addEventListener("click", function (e) {
        var button = e.target.closest && e.target.closest("[data-theme-toggle]");
        if (!button || read(SIGNED_IN_KEY) !== "1") return;
        var next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
        write(THEME_KEY, next);
        apply(next);
    });

    window.ngebutTheme = { apply: apply, current: current, setSignedIn: setSignedIn };
})();
