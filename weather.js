// Weather button on the home page: a popup with the forecast where the visitor is.
//
// The location comes from the browser (it asks the visitor first), or from a place they search for.
// It is only used to ask Open-Meteo (https://open-meteo.com) for the forecast and Photon for the
// place's name; it isn't saved in Firestore or shown to anyone. The last place used is remembered in
// this browser (localStorage) so the popup opens straight away next time.
import { el } from "./shared.js";
import { attachPlaceSearch, placeName } from "./places.js";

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
    const [dayIcon, nightIcon, text] = CODES[code] || ["🌡️", "🌡️", "Unknown"];
    return { icon: isDay === 0 ? nightIcon : dayIcon, text };
}

// People in the US get °F and mph, everyone else °C and km/h
const US_UNITS = /^en-US$/i.test(navigator.language || "");
const DEGREES = US_UNITS ? "°F" : "°C";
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
        + "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max"
        + "&timezone=auto&forecast_days=7"
        + (US_UNITS ? "&temperature_unit=fahrenheit&wind_speed_unit=mph" : "");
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
        el("span", "weather-now-temp", temp(now.temperature_2m) + DEGREES.slice(1)),
        el("span", "weather-now-desc", current.text),
        el("span", "weather-now-meta",
            `Feels like ${temp(now.apparent_temperature)} · Humidity ${now.relative_humidity_2m}% · `
            + `Wind ${Math.round(now.wind_speed_10m)} ${units.wind_speed_10m || "km/h"}`)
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
            el("span", "weather-hour-time", n === 0 ? "Now" : time.slice(11, 16)),
            el("span", "weather-hour-icon", look.icon),
            el("span", "weather-hour-temp", temp(hourly.temperature_2m[i])),
            el("span", "weather-hour-rain", rain === null ? "" : `💧${rain}%`)
        );
        hours.append(hour);
    });

    // Next 7 days
    const daily = data.daily;
    const days = el("div", "weather-days");
    daily.time.forEach((day, i) => {
        const look = describe(daily.weather_code[i], 1);
        const name = i === 0 ? "Today"
            : new Date(day + "T12:00").toLocaleDateString(undefined, { weekday: "long" });
        const rain = daily.precipitation_probability_max[i];
        const row = el("div", "weather-day");
        const icon = el("span", "weather-day-icon", look.icon);
        icon.title = look.text;
        row.append(
            el("span", "weather-day-name", name),
            icon,
            el("span", "weather-day-rain", rain === null ? "" : `💧${rain}%`),
            el("span", "weather-day-temps", `${temp(daily.temperature_2m_min[i])} / ${temp(daily.temperature_2m_max[i])}`)
        );
        days.append(row);
    });

    body.replaceChildren(
        hero,
        el("h3", "weather-heading", "Next hours"),
        hours,
        el("h3", "weather-heading", "Next 7 days"),
        days
    );
}

async function showPlace(newPlace) {
    place = newPlace;
    placeLabel.textContent = (place.mine ? "📍 " : "") + (place.label || "Your location");
    showStatus("Loading the forecast…");
    try {
        const data = await getForecast(place.lat, place.lng);
        if (place === newPlace) renderForecast(data);
    } catch (error) {
        console.error(error);
        if (place === newPlace) showStatus("Couldn't load the forecast right now. Try again in a moment.", true);
    }
}

async function useMyLocation() {
    if (busy) return;
    busy = true;
    locateButton.disabled = true;
    placeLabel.textContent = "📍 Finding your location…";
    showStatus("Your browser may ask if NGEBUT can use your location. It's only used to get the forecast.");
    try {
        const { lat, lng } = await locate();
        const mine = { lat, lng, label: "", mine: true };
        const shown = showPlace(mine);
        // Look up the area's name while the forecast loads
        mine.label = await placeName(lat, lng).catch(() => "") || "Your location";
        if (place === mine) {
            placeLabel.textContent = "📍 " + mine.label;
            savePlace({ lat: Number(lat.toFixed(2)), lng: Number(lng.toFixed(2)), label: mine.label, mine: true });
        }
        await shown;
    } catch (error) {
        if (error.code !== 1) console.error(error); // 1: the visitor said no, which is fine
        placeLabel.textContent = place ? (place.mine ? "📍 " : "") + place.label : "No location yet";
        if (error.code === 1) {
            showStatus("Location access is blocked. Allow it in your browser's site settings, "
                + "or search for a city below.", true);
        } else if (error.code === "unsupported") {
            showStatus("This browser can't share your location. Search for a city below instead.", true);
        } else {
            showStatus("Couldn't find your location. Try again, or search for a city below.", true);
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
