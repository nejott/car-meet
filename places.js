// Places: location suggestions while typing, a small map of a meet, and a map to pick a spot on.
//
// Suggestions come from Photon (https://photon.komoot.io), a free search over OpenStreetMap
// that needs no key. The map uses Leaflet with OpenStreetMap tiles, loaded only when needed.
import { el } from "./shared.js";
import { t } from "./i18n.js";

const SEARCH_URL = "https://photon.komoot.io/api/";
const MAX_LOCATION_CHARS = 100; // same limit as the location field and firestore.rules

// Only places in Indonesia: search inside a box around the country (west, south, east, north),
// then drop results from the neighbours the box also covers (Malaysia, Singapore, Timor-Leste, ...).
const COUNTRY_CODE = "ID";
const COUNTRY_BOX = "94.7,-11.2,141.1,6.3";
const MAX_SUGGESTIONS = 5;

// ---------- Suggestions ----------

// A short readable label like "Monas Park, Jakarta, Java" (no country: it's always Indonesia)
function placeLabel(props) {
    const street = [props.street, props.housenumber].filter(Boolean).join(" ");
    const parts = [props.name, street, props.city || props.district, props.state];
    const unique = [];
    parts.forEach(part => {
        if (part && !unique.includes(part)) unique.push(part);
    });
    let label = unique.join(", ");
    while (label.length > MAX_LOCATION_CHARS && unique.length > 1) {
        unique.splice(unique.length - 2, 1); // drop the part before the province first
        label = unique.join(", ");
    }
    return label.slice(0, MAX_LOCATION_CHARS);
}

async function searchPlaces(text, signal) {
    // Ask for extra results, since some may be dropped below
    const url = `${SEARCH_URL}?q=${encodeURIComponent(text)}&limit=10&bbox=${COUNTRY_BOX}`;
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error("search failed: " + response.status);
    const data = await response.json();
    const seen = new Set();
    return (data.features || [])
        .filter(f => f.properties && f.properties.countrycode === COUNTRY_CODE)
        .map(f => ({
            label: placeLabel(f.properties || {}),
            lng: f.geometry.coordinates[0],
            lat: f.geometry.coordinates[1]
        }))
        .filter(place => {
            if (!place.label || seen.has(place.label)) return false;
            seen.add(place.label);
            return true;
        })
        .slice(0, MAX_SUGGESTIONS);
}

// The name of the area around a spot, like "Menteng, Jakarta" (any country)
export async function placeName(lat, lng) {
    const url = `${SEARCH_URL.replace("/api/", "/reverse")}?lat=${lat.toFixed(3)}&lon=${lng.toFixed(3)}&limit=1`;
    const response = await fetch(url);
    if (!response.ok) throw new Error("place name failed: " + response.status);
    const data = await response.json();
    const props = (data.features && data.features[0] && data.features[0].properties) || {};
    const parts = [props.district || props.locality, props.city || props.county, props.state];
    const unique = parts.filter((part, i) => part && parts.indexOf(part) === i);
    return unique.slice(0, 2).join(", ");
}

// The place at a spot picked on the map: { label, inIndonesia }, label like "Monas, Jakarta Pusat, Jakarta"
// (empty when the spot has no name)
export async function placeAt(lat, lng) {
    const url = `${SEARCH_URL.replace("/api/", "/reverse")}?lat=${lat.toFixed(6)}&lon=${lng.toFixed(6)}&limit=1`;
    const response = await fetch(url);
    if (!response.ok) throw new Error("place lookup failed: " + response.status);
    const data = await response.json();
    const feature = data.features && data.features[0];
    if (!feature) return { label: "", inIndonesia: null }; // the sea, or nothing mapped nearby
    const props = feature.properties || {};
    return { label: placeLabel(props), inIndonesia: props.countrycode === COUNTRY_CODE };
}

// Turn a text input into a search box with suggestions.
// onPick(place) is called with { label, lat, lng } when a suggestion is chosen,
// and with null when the text is changed by hand afterwards.
export function attachPlaceSearch(input, onPick) {
    const list = el("ul", "place-suggestions");
    list.id = input.name + "-suggestions";
    list.setAttribute("role", "listbox");
    list.hidden = true;
    input.after(list);

    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-controls", list.id);
    input.setAttribute("aria-expanded", "false");
    input.autocomplete = "off";

    let results = [];
    let active = -1;
    let timer = null;
    let request = null;

    function close() {
        list.hidden = true;
        list.replaceChildren();
        results = [];
        active = -1;
        input.setAttribute("aria-expanded", "false");
        input.removeAttribute("aria-activedescendant");
    }

    function highlight(index) {
        active = index;
        [...list.children].forEach((item, i) => {
            item.classList.toggle("is-active", i === index);
            item.setAttribute("aria-selected", String(i === index));
        });
        if (index >= 0) input.setAttribute("aria-activedescendant", list.children[index].id);
        else input.removeAttribute("aria-activedescendant");
    }

    function pick(index) {
        const place = results[index];
        if (!place) return;
        input.value = place.label;
        close();
        onPick(place);
    }

    function show(places) {
        results = places;
        active = -1;
        list.replaceChildren();
        if (places.length === 0) {
            close();
            return;
        }
        places.forEach((place, i) => {
            const item = el("li", "place-suggestion", place.label);
            item.id = `${list.id}-${i}`;
            item.setAttribute("role", "option");
            item.setAttribute("aria-selected", "false");
            // mousedown keeps the focus in the input, so the list doesn't close before the click
            item.addEventListener("mousedown", e => e.preventDefault());
            item.addEventListener("click", () => pick(i));
            list.append(item);
        });
        list.append(el("li", "place-credit", t("Search by Photon · © OpenStreetMap")));
        list.hidden = false;
        input.setAttribute("aria-expanded", "true");
        list.scrollIntoView({ block: "nearest" }); // scroll the form so the whole list shows
    }

    input.addEventListener("input", () => {
        onPick(null); // typed by hand: no longer a pinned place
        clearTimeout(timer);
        if (request) request.abort();
        const text = input.value.trim();
        if (text.length < 3) {
            close();
            return;
        }
        timer = setTimeout(async () => {
            request = new AbortController();
            try {
                const places = await searchPlaces(text, request.signal);
                if (input.value.trim() === text && document.activeElement === input) show(places);
            } catch (error) {
                if (error.name !== "AbortError") {
                    console.error(error);
                    close();
                }
            }
        }, 350);
    });

    input.addEventListener("keydown", e => {
        if (list.hidden) return;
        if (e.key === "ArrowDown") {
            e.preventDefault();
            highlight((active + 1) % results.length);
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            highlight(active <= 0 ? results.length - 1 : active - 1);
        } else if (e.key === "Enter" && active >= 0) {
            e.preventDefault(); // pick the place instead of submitting the form
            pick(active);
        } else if (e.key === "Escape") {
            e.preventDefault(); // close the list, not the popup
            close();
        }
    });

    input.addEventListener("blur", close);

    return { close };
}

// ---------- Map ----------

const LEAFLET = "https://unpkg.com/leaflet@1.9.4/dist/";
let leafletReady = null;

function loadLeaflet() {
    if (!leafletReady) {
        leafletReady = new Promise((resolve, reject) => {
            const css = document.createElement("link");
            css.rel = "stylesheet";
            css.href = LEAFLET + "leaflet.css";
            css.integrity = "sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=";
            css.crossOrigin = "";
            document.head.append(css);

            const script = document.createElement("script");
            script.src = LEAFLET + "leaflet.js";
            script.integrity = "sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=";
            script.crossOrigin = "";
            script.onload = () => resolve(window.L);
            script.onerror = () => {
                leafletReady = null; // try again next time
                reject(new Error("map failed to load"));
            };
            document.head.append(script);
        });
    }
    return leafletReady;
}

function addTiles(L, map) {
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
    }).addTo(map);
}

function pinMarker(L, lat, lng) {
    return L.circleMarker([lat, lng], {
        radius: 9,
        color: "#fff",
        weight: 2,
        fillColor: "#00C8FF", // --accent in home-page.css
        fillOpacity: 1
    });
}

// A map to pick a spot on (the create / edit form). Tapping it calls onSpot(lat, lng);
// the page then moves the pin with setPin once it has checked the spot.
export function pickerMap(container, onSpot) {
    let ready = null;
    let marker = null;

    function load() {
        if (!ready) {
            ready = loadLeaflet().then(L => {
                const map = L.map(container, {
                    scrollWheelZoom: false, // the form scrolls; zoom with the buttons or two fingers
                    tap: false
                });
                addTiles(L, map);
                map.on("click", e => onSpot(e.latlng.lat, e.latlng.lng));
                return { L, map };
            }).catch(error => {
                ready = null; // try again next time
                throw error;
            });
        }
        return ready;
    }

    return {
        // Show the map (it must be visible) around a spot
        async show(lat, lng, zoom) {
            const { map } = await load();
            map.invalidateSize();
            map.setView([lat, lng], zoom);
        },
        async setPin(lat, lng, { pan = false } = {}) {
            const { L, map } = await load();
            if (!marker) marker = pinMarker(L, lat, lng).addTo(map);
            else marker.setLatLng([lat, lng]).addTo(map);
            if (pan) map.setView([lat, lng], Math.max(map.getZoom(), 15));
        },
        async clearPin() {
            if (!ready || !marker) return;
            marker.remove();
        }
    };
}

// Show a pin at lat/lng inside container. Reuses one map per container.
const maps = new WeakMap();

export async function showMap(container, lat, lng) {
    const L = await loadLeaflet();
    let entry = maps.get(container);
    if (!entry) {
        const map = L.map(container, {
            scrollWheelZoom: false, // the popup scrolls; don't zoom the map by accident
            dragging: !L.Browser.mobile,
            tap: false
        });
        addTiles(L, map);
        const marker = pinMarker(L, lat, lng).addTo(map);
        entry = { map, marker };
        maps.set(container, entry);
    }
    entry.marker.setLatLng([lat, lng]);
    entry.map.invalidateSize(); // the popup may have just opened
    entry.map.setView([lat, lng], 15);
}

// Link that opens Google Maps searching for the place by name, e.g. "Monas Park, Jakarta, Java"
export function mapsLink(meet) {
    return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(meet.location);
}
