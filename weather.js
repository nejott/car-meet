// Weather forecast for a meet's place and start time, from Open-Meteo (https://open-meteo.com).
// Free, no key needed. Their data licence asks for credit: "Weather data by Open-Meteo.com".

const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
export const FORECAST_DAYS = 16; // Open-Meteo forecasts this many days ahead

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

// People in the US get °F, everyone else °C
const FAHRENHEIT = /^en-US$/i.test(navigator.language || "");

const cache = new Map(); // key -> Promise of forecast (or null when there is none)

// The hour the meet starts, in UTC, as Open-Meteo writes it: "2026-12-23T18:00"
function startHour(date) {
    return date.toISOString().slice(0, 13) + ":00";
}

// Is the meet close enough for a forecast? (Also true for meets that are on right now.)
export function canForecast(meet) {
    if (meet.lat === null) return false;
    return meet.startsAt.getTime() < Date.now() + (FORECAST_DAYS - 1) * 24 * 3600 * 1000;
}

// The forecast for the hour the meet starts:
//   { icon, text, temp: "24°C", rain: 10 }   or null if there isn't one
export function getForecast(meet) {
    if (!canForecast(meet)) return Promise.resolve(null);
    const hour = startHour(meet.startsAt);
    const lat = meet.lat.toFixed(2);
    const lng = meet.lng.toFixed(2);
    const key = `${lat},${lng},${hour}`;
    if (!cache.has(key)) {
        const day = hour.slice(0, 10);
        const url = `${FORECAST_URL}?latitude=${lat}&longitude=${lng}`
            + "&hourly=temperature_2m,precipitation_probability,weather_code,is_day"
            + `&timezone=GMT&start_date=${day}&end_date=${day}`
            + (FAHRENHEIT ? "&temperature_unit=fahrenheit" : "");
        const promise = fetch(url)
            .then(response => {
                if (!response.ok) throw new Error("forecast failed: " + response.status);
                return response.json();
            })
            .then(data => {
                const h = data.hourly;
                const i = h ? h.time.indexOf(hour) : -1;
                if (i < 0 || h.temperature_2m[i] === null) return null;
                const [dayIcon, nightIcon, text] = CODES[h.weather_code[i]] || ["🌡️", "🌡️", "Forecast"];
                return {
                    icon: h.is_day[i] ? dayIcon : nightIcon,
                    text,
                    temp: Math.round(h.temperature_2m[i]) + (FAHRENHEIT ? "°F" : "°C"),
                    rain: h.precipitation_probability[i] // may be null
                };
            })
            .catch(error => {
                console.error(error);
                cache.delete(key); // try again later
                return null;
            });
        cache.set(key, promise);
    }
    return cache.get(key);
}

// "☀️ 24°C · 10% rain"
export function shortForecast(f) {
    return `${f.icon} ${f.temp}` + (f.rain !== null ? ` · ${f.rain}% rain` : "");
}

// "Clear sky, 24°C, 10% chance of rain"
export function longForecast(f) {
    return `${f.text}, ${f.temp}` + (f.rain !== null ? `, ${f.rain}% chance of rain` : "");
}
