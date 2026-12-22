// "Near me": how far meets are from the visitor, for the distance filter and "12 km away" on cards.
// The visitor's place stays in this browser (localStorage) and is never sent anywhere.
// Without one of its own, the weather popup's place is used (weather.js).
import { t, locale } from "./i18n.js";

const NEAR_KEY = "ngebut-near";            // { lat, lng } from "Use my location"
const WEATHER_KEY = "ngebut-weather-place"; // { lat, lng, label, mine } (weather.js)

function readPlace(key) {
    try {
        const place = JSON.parse(localStorage.getItem(key));
        if (place && typeof place.lat === "number" && typeof place.lng === "number") return place;
    } catch {
        // nothing saved, or storage is blocked
    }
    return null;
}

// { lat, lng, label } or null
export function savedOrigin() {
    const own = readPlace(NEAR_KEY);
    if (own) return { lat: own.lat, lng: own.lng, label: t("your location") };
    const weather = readPlace(WEATHER_KEY);
    if (!weather) return null;
    return { lat: weather.lat, lng: weather.lng, label: weather.mine ? t("your location") : weather.label };
}

// Ask the browser where the visitor is, and remember it
export function locateMe() {
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(Object.assign(new Error("no geolocation"), { code: "unsupported" }));
            return;
        }
        navigator.geolocation.getCurrentPosition(
            position => {
                const place = { lat: position.coords.latitude, lng: position.coords.longitude, label: t("your location") };
                try {
                    localStorage.setItem(NEAR_KEY, JSON.stringify({ lat: place.lat, lng: place.lng }));
                } catch {
                    // only kept until the page closes
                }
                resolve(place);
            },
            reject,
            { enableHighAccuracy: false, timeout: 15000, maximumAge: 10 * 60 * 1000 }
        );
    });
}

// Straight-line distance in km (haversine)
export function distanceKm(a, b) {
    const rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad;
    const dLng = (b.lng - a.lng) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// "800 m away", "4.5 km away", "12 km away"
export function distanceText(km) {
    if (km < 1) return t("{n} m away", { n: Math.max(100, Math.round(km * 10) * 100) });
    const n = km < 10 ? km.toLocaleString(locale, { maximumFractionDigits: 1 }) : Math.round(km).toLocaleString(locale);
    return t("{n} km away", { n });
}
