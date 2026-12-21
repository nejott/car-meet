// Light / dark mode. Loaded in <head> of every page (not as a module), so the theme is set
// before anything is drawn and the page never flashes in the wrong colors.
// The choice is saved in this browser; with no choice saved, the device's setting is used.
(function () {
    var KEY = "ngebut-theme";
    var root = document.documentElement;

    function saved() {
        try {
            var value = localStorage.getItem(KEY);
            return value === "light" || value === "dark" ? value : null;
        } catch (e) {
            return null; // storage blocked
        }
    }

    function deviceTheme() {
        return window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    }

    function apply(theme) {
        root.setAttribute("data-theme", theme);
        // Round buttons say what clicking them does; the "Dark mode" switch in the menu says if it's on
        var label = theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
        document.querySelectorAll("[data-theme-toggle]").forEach(function (button) {
            if (button.getAttribute("role") === "switch") {
                button.setAttribute("aria-checked", String(theme === "dark"));
            } else {
                button.setAttribute("aria-label", label);
                button.title = label;
            }
        });
    }

    apply(saved() || deviceTheme());

    // Follow the device setting while the visitor hasn't picked one
    if (window.matchMedia) {
        var query = window.matchMedia("(prefers-color-scheme: light)");
        var onChange = function () {
            if (!saved()) apply(deviceTheme());
        };
        if (query.addEventListener) query.addEventListener("change", onChange);
    }

    // Anything marked data-theme-toggle switches, including ones added later (the nav bar is built by auth.js)
    document.addEventListener("click", function (e) {
        var button = e.target.closest && e.target.closest("[data-theme-toggle]");
        if (!button) return;
        var next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
        try {
            localStorage.setItem(KEY, next);
        } catch (err) {
            // can't remember it, but still switch for now
        }
        apply(next);
    });

    // Label buttons that exist once the page has loaded
    document.addEventListener("DOMContentLoaded", function () {
        apply(root.getAttribute("data-theme"));
    });

    window.ngebutTheme = { apply: apply };
})();
