// Languages: English and Bahasa Indonesia.
//
// Text is written in English everywhere; t("Join this meet") gives the Indonesian when that's
// the language picked. The words are in DICTIONARY below (lang-id.js), keyed by the English.
// The page's own HTML is translated once when this loads (translatePage), before the scripts
// add meets, names and other things members typed, which are never translated.
//
// The choice is kept in localStorage "ngebut-lang"; without one, Indonesian browsers get Indonesian.
// theme.js hides the page until it's translated, so English never flashes first.
import { ID } from "./lang-id.js";

const LANG_KEY = "ngebut-lang";

function saved() {
    try {
        return localStorage.getItem(LANG_KEY);
    } catch {
        return null;
    }
}

function detect() {
    const choice = saved();
    if (choice === "en" || choice === "id") return choice;
    const browser = (navigator.languages && navigator.languages[0]) || navigator.language || "en";
    return /^(id|in)\b/i.test(browser) ? "id" : "en";
}

export const lang = detect();
export const locale = lang === "id" ? "id-ID" : "en-GB";   // for dates and numbers

// The Indonesian for an English text, or null. Spaces at the ends are kept, and runs of spaces
// or line breaks inside count as one space (text in the HTML is often split over lines).
function lookup(text) {
    if (ID[text]) return ID[text];
    const [, start, middle, end] = text.match(/^(\s*)([\s\S]*?)(\s*)$/);
    const found = ID[middle.replace(/\s+/g, " ")];
    return found ? start + found + end : null;
}

// t("{n} going", { n: 5 }) -> "5 going" / "5 ikut"
export function t(text, vars) {
    let out = (lang === "id" && lookup(text)) || text;
    if (vars) {
        out = out.replace(/\{(\w+)\}/g, (match, name) => (name in vars ? String(vars[name]) : match));
    }
    return out;
}

// Switch language: saved, then the page loads again in the new language
export function setLang(next) {
    try {
        localStorage.setItem(LANG_KEY, next);
    } catch {
        // can't remember it: it only lasts until the reload
    }
    location.reload();
}

const ATTRIBUTES = ["placeholder", "aria-label", "title", "alt"];

// Translate the HTML of the page (or a part of it, like the nav bar) in place.
// Only text that is in the dictionary changes, so names and numbers are left alone.
export function translatePage(root = document.body) {
    if (lang === "en" || !root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode: node => (node.parentElement && node.parentElement.closest("script, style, [data-no-translate]"))
            ? NodeFilter.FILTER_REJECT
            : NodeFilter.FILTER_ACCEPT
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(node => {
        const found = node.nodeValue.trim() && lookup(node.nodeValue);
        if (found) node.nodeValue = found;
    });
    root.querySelectorAll("*").forEach(element => {
        ATTRIBUTES.forEach(name => {
            const value = element.getAttribute(name);
            const found = value && lookup(value);
            if (found) element.setAttribute(name, found);
        });
    });
}

function showPage() {
    document.documentElement.classList.remove("lang-pending");
}

// Language buttons ([data-lang-toggle]): the small "ID" / "EN" button for visitors shows the
// other language; the profile menu's row shows the current one
export function setupLangButtons(root = document) {
    root.querySelectorAll("[data-lang-toggle]").forEach(button => {
        const other = lang === "id" ? "English" : "Bahasa Indonesia";
        if (button.classList.contains("lang-btn")) {
            button.textContent = lang === "id" ? "EN" : "ID";
            button.setAttribute("aria-label", other);
            button.title = other;
        }
        const value = button.querySelector(".dropdown-lang-value");
        if (value) value.textContent = lang === "id" ? "Indonesia" : "English";
    });
}

document.addEventListener("click", e => {
    const button = e.target.closest && e.target.closest("[data-lang-toggle]");
    if (button) setLang(lang === "id" ? "en" : "id");
});

window.ngebutT = t; // for script.js, which isn't a module

// The page itself (scripts that run after this one only add text through t())
document.documentElement.lang = lang;
if (lang === "id") {
    translatePage(document.body);
    document.title = document.title.replace(/ - (.+)$/, (m, page) => " - " + (lookup(page) || page));
}
setupLangButtons();
showPage();
