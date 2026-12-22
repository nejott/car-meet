// Weather button on the home page: a popup with the forecast where the visitor is.
//
// The location comes from the browser (it asks the visitor first), or from a place they search for.
// It is only used to ask Open-Meteo (https://open-meteo.com) for the forecast and Photon for the
// place's name; it isn't saved in Firestore or shown to anyone. The last place used is remembered in
// this browser (localStorage) so the popup opens straight away next time.
import { el } from "./shared.js";
import { icon } from "./icons.js";
import { attachPlaceSearch, placeName } from "./places.js";
import { t } from "./i18n.js";

const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const SAVED_PLACE = "ngebut-weather-place";
const HOURS_SHOWN = 12;

// Weather codes (WMO) -> [day icon, night icon, description]
const CODES = {
    0: ["☀️", "🌙", "Clear sky"],
    1: ["🌤️", "🌙", "Mostly clear"],
    2: ["⛅", "☁️", "Partly cloudy"],
    3: ["☁️", "☁️", "Cloudy"],
    45: ["🌫️", "🌫️", "Fog"],
    48: ["🌫️", "🌫️", "Freezing fog"],
    51: ["🌦️", "🌧️", "Light drizzle"],
    53: ["🌦️", "🌧️", "Drizzle"],
    55: ["🌧️", "🌧️", "Heavy drizzle"],
    56: ["🌧️", "🌧️", "Freezing drizzle"],
    57: ["🌧️", "🌧️", "Freezing drizzle"],
    61: ["🌦️", "🌧️", "Light rain"],
    63: ["🌧️", "🌧️", "Rain"],
    65: ["🌧️", "🌧️", "Heavy rain"],
    66: ["🌧️", "🌧️", "Freezing rain"],
    67: ["🌧️", "🌧️", "Freezing rain"],
    71: ["🌨️", "🌨️", "Light snow"],
    73: ["🌨️", "🌨️", "Snow"],
    75: ["❄️", "❄️", "Heavy snow"],
    77: ["🌨️", "🌨️", "Snow grains"],
    80: ["🌦️", "🌧️", "Rain showers"],
    81: ["🌧️", "🌧️", "Rain showers"],
    82: ["⛈️", "⛈️", "Heavy showers"],
    85: ["🌨️", "🌨️", "Snow showers"],
    86: ["❄️", "❄️", "Heavy snow showers"],
    95: ["⛈️", "⛈️", "Thunderstorm"],
    96: ["⛈️", "⛈️", "Thunderstorm with hail"],
    99: ["⛈️", "⛈️", "Thunderstorm with hail"]
};

function describe(code, isDay) {
    const [dayIcon, nightIcon, text] = CODES[code] || ["🌡️", "🌡️", t("Unknown")];
    return { icon: isDay === 0 ? nightIcon : dayIcon, text: t(text) };
}

// Always °C and km/h (Open-Meteo's defaults), whatever language the browser is set to
const temp = value => Math.round(value) + "°";

// ---------- Data ----------

const forecasts = new Map(); // "lat,lng" -> { at, promise }

function getForecast(lat, lng) {
    const key = `${lat.toFixed(2)},${lng.toFixed(2)}`; // about 1 km: no need to send more
    const cached = forecasts.get(key);
    if (cached && Date.now() - cached.at < 15 * 60 * 1000) return cached.promise;

    const url = `${FORECAST_URL}?latitude=${lat.toFixed(2)}&longitude=${lng.toFixed(2)}`
        + "&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code,is_day"
        + "&hourly=temperature_2m,precipitation_probability,weather_code,is_day"
        + "&timezone=auto&forecast_days=2"; // today and tomorrow: enough for the next 12 hours
    const promise = fetch(url).then(response => {
        if (!response.ok) throw new Error("forecast failed: " + response.status);
        return response.json();
    });
    promise.catch(() => forecasts.delete(key)); // try again next time
    forecasts.set(key, { at: Date.now(), promise });
    return promise;
}

function loadSavedPlace() {
    try {
        const place = JSON.parse(localStorage.getItem(SAVED_PLACE));
        if (place && typeof place.lat === "number" && typeof place.lng === "number") return place;
    } catch {
        // nothing saved, or storage is blocked
    }
    return null;
}

function savePlace(place) {
    try {
        localStorage.setItem(SAVED_PLACE, JSON.stringify(place));
    } catch {
        // storage is blocked: the popup just asks again next time
    }
}

// Ask the browser where the visitor is
function locate() {
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(Object.assign(new Error("no geolocation"), { code: "unsupported" }));
            return;
        }
        navigator.geolocation.getCurrentPosition(
            position => resolve({ lat: position.coords.latitude, lng: position.coords.longitude }),
            reject,
            { enableHighAccuracy: false, timeout: 15000, maximumAge: 10 * 60 * 1000 }
        );
    });
}

// ---------- Popup ----------

const button = document.getElementById("weather-btn");
const dialog = document.getElementById("weather-dialog");
const placeLabel = document.getElementById("weather-place");
const body = document.getElementById("weather-body");
const locateButton = document.getElementById("weather-locate");
const searchInput = document.getElementById("weather-search");

let place = loadSavedPlace(); // { lat, lng, label, mine } — mine: true when it came from the browser
let busy = false;

function showStatus(text, isError = false) {
    body.replaceChildren(el("p", "weather-status" + (isError ? " error" : ""), text));
}

// A drop and "40%" (empty when there's no figure)
function rainLabel(rain) {
    const label = el("span", "weather-hour-rain");
    if (rain !== null) label.append(icon("drop", 12), `${rain}%`);
    return label;
}

// The place name under the title, with a pin when it's the visitor's own location
function setPlaceLabel(text, pin) {
    placeLabel.replaceChildren(...(pin ? [icon("pin", 16), " "] : []), text);
}

// Grey placeholders shaped like the forecast while it loads
function showSkeleton() {
    const hero = el("div", "weather-now");
    hero.setAttribute("aria-hidden", "true");
    const lines = el("div", "skeleton-lines");
    lines.append(el("span", "skeleton skeleton-line weather-skeleton-temp"), el("span", "skeleton skeleton-line w-40"), el("span", "skeleton skeleton-line w-60"));
    hero.append(el("span", "skeleton skeleton-circle weather-skeleton-icon"), lines);
    const hours = el("div", "weather-hours");
    hours.setAttribute("aria-hidden", "true");
    for (let i = 0; i < HOURS_SHOWN; i++) hours.append(el("span", "skeleton weather-skeleton-hour"));
    body.replaceChildren(hero, el("h3", "weather-heading", t("Next 12 hours")), hours);
}

function renderForecast(data) {
    const now = data.current;
    const current = describe(now.weather_code, now.is_day);
    const units = data.current_units || {};

    // Right now
    const hero = el("div", "weather-now");
    const heroIcon = el("span", "weather-now-icon", current.icon);
    heroIcon.setAttribute("aria-hidden", "true");
    const heroText = el("div", "weather-now-text");
    heroText.append(
        el("span", "weather-now-temp", temp(now.temperature_2m) + "C"),
        el("span", "weather-now-desc", current.text),
        el("span", "weather-now-meta",
            t("Feels like {temp} · Humidity {humidity}% · Wind {wind} {unit}", {
                temp: temp(now.apparent_temperature),
                humidity: now.relative_humidity_2m,
                wind: Math.round(now.wind_speed_10m),
                unit: units.wind_speed_10m || "km/h"
            }))
    );
    hero.append(heroIcon, heroText);

    // Next hours (times are local to the place)
    const hourly = data.hourly;
    const thisHour = now.time.slice(0, 13) + ":00";
    let start = hourly.time.findIndex(t => t >= thisHour);
    if (start < 0) start = 0;
    const hours = el("div", "weather-hours");
    hourly.time.slice(start, start + HOURS_SHOWN).forEach((time, n) => {
        const i = start + n;
        const look = describe(hourly.weather_code[i], hourly.is_day[i]);
        const hour = el("div", "weather-hour");
        hour.title = look.text;
        const rain = hourly.precipitation_probability[i];
        hour.append(
            el("span", "weather-hour-time", n === 0 ? t("Now") : time.slice(11, 16)),
            el("span", "weather-hour-icon", look.icon),
            el("span", "weather-hour-temp", temp(hourly.temperature_2m[i])),
            rainLabel(rain)
        );
        hours.append(hour);
    });

    body.replaceChildren(
        hero,
        el("h3", "weather-heading", t("Next 12 hours")),
        hours
    );
}

async function showPlace(newPlace) {
    place = newPlace;
    setPlaceLabel(place.label || t("Your location"), place.mine);
    showSkeleton();
    try {
        const data = await getForecast(place.lat, place.lng);
        if (place === newPlace) renderForecast(data);
    } catch (error) {
        console.error(error);
        if (place === newPlace) showStatus(t("Couldn't load the forecast right now. Try again in a moment."), true);
    }
}

async function useMyLocation() {
    if (busy) return;
    busy = true;
    locateButton.disabled = true;
    setPlaceLabel(t("Finding your location…"), true);
    showStatus(t("Your browser may ask if NGEBUT can use your location. It's only used to get the forecast."));
    try {
        const { lat, lng } = await locate();
        const mine = { lat, lng, label: "", mine: true };
        const shown = showPlace(mine);
        // Look up the area's name while the forecast loads
        mine.label = await placeName(lat, lng).catch(() => "") || t("Your location");
        if (place === mine) {
            setPlaceLabel(mine.label, true);
            savePlace({ lat: Number(lat.toFixed(2)), lng: Number(lng.toFixed(2)), label: mine.label, mine: true });
        }
        await shown;
    } catch (error) {
        if (error.code !== 1) console.error(error); // 1: the visitor said no, which is fine
        if (place) setPlaceLabel(place.label, place.mine);
        else setPlaceLabel(t("No location yet"), false);
        if (error.code === 1) {
            showStatus(t("Location access is blocked. Allow it in your browser's site settings, or search for a city below."), true);
        } else if (error.code === "unsupported") {
            showStatus(t("This browser can't share your location. Search for a city below instead."), true);
        } else {
            showStatus(t("Couldn't find your location. Try again, or search for a city below."), true);
        }
    } finally {
        busy = false;
        locateButton.disabled = false;
    }
}

button.addEventListener("click", () => {
    dialog.showModal();
    if (place) showPlace(place);   // the place used last time (forecast is refreshed)
    else useMyLocation();          // first time: ask for the visitor's location
});

locateButton.addEventListener("click", useMyLocation);

attachPlaceSearch(searchInput, picked => {
    if (!picked) return; // still typing
    searchInput.value = "";
    searchInput.blur();
    const chosen = { lat: picked.lat, lng: picked.lng, label: picked.label, mine: false };
    savePlace(chosen);
    showPlace(chosen);
});

document.getElementById("close-weather").addEventListener("click", () => dialog.close());
dialog.addEventListener("click", e => {
    if (e.target === dialog) dialog.close();
});
