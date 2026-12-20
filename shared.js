// Helpers shared by home.js, profile.js and settings.js.

// Meet types and their fallback icons. The same list is in firestore.rules and in the
// Type options in index.html: change all three together.
export const MEET_TYPES = {
    "JDM": "🏎️",
    "Euro": "🚗",
    "Muscle": "💨",
    "Exotic": "✨",
    "Classic": "🚙",
    "Off-road": "🛻",
    "Bikes": "🏍️",
    "All Cars": "🏁"
};

export const MAX_DURATION_HOURS = 12;

// Photos are shrunk in the browser and saved inside the meet as a JPEG "data:" URL.
// firestore.rules allows at most 300,000 characters (about 220 KB), so keep these in step.
export const PHOTO_PREFIX = "data:image/jpeg;base64,";
export const MAX_PHOTO_CHARS = 300000;

export function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

export function initials(name) {
    const words = (name || "").trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return "?";
    const first = Array.from(words[0])[0];
    const last = words.length > 1 ? Array.from(words[words.length - 1])[0] : (Array.from(words[0])[1] || "");
    return (first + last).toUpperCase();
}

export function formatWhen(date) {
    return date.toLocaleString(undefined, {
        weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit"
    });
}

export function formatDuration(hours) {
    return hours === 1 ? "1 hour" : hours + " hours";
}

// Turn a Firestore meet document into a plain object
export function meetFromDoc(d) {
    const data = d.data({ serverTimestamps: "estimate" });
    const photo = typeof data.photo === "string" && data.photo.startsWith(PHOTO_PREFIX) ? data.photo : null;
    return {
        id: d.id,
        title: data.title || "Untitled meet",
        type: data.type || "All Cars",
        location: data.location || "",
        startsAt: data.startsAt ? data.startsAt.toDate() : new Date(),
        durationHours: data.durationHours || 1,
        description: data.description || "",
        createdBy: data.createdBy,
        creatorName: data.creatorName || "Member",
        photo
    };
}

export function hasEnded(meet) {
    return meet.startsAt.getTime() + meet.durationHours * 3600 * 1000 <= Date.now();
}

// The meet's photo, or a banner for its type when there is no photo
export function meetPicture(meet, className) {
    if (meet.photo) {
        const img = el("img", className + " meet-photo");
        img.src = meet.photo;
        img.alt = "";
        img.loading = "lazy";
        img.decoding = "async";
        return img;
    }
    const banner = el("span", className + " meet-banner");
    banner.dataset.type = meet.type;
    const icon = el("span", "meet-banner-icon", MEET_TYPES[meet.type] || "🏁");
    icon.setAttribute("aria-hidden", "true");
    banner.append(icon);
    return banner;
}

async function loadImage(file) {
    if ("createImageBitmap" in window) {
        try {
            return await createImageBitmap(file);
        } catch {
            // fall through to <img>
        }
    }
    const url = URL.createObjectURL(file);
    try {
        const img = new Image();
        img.src = url;
        await img.decode();
        return img;
    } finally {
        URL.revokeObjectURL(url);
    }
}

// Shrink a picked photo to a JPEG data URL small enough to save with the meet
export async function resizePhoto(file) {
    if (!file.type.startsWith("image/")) throw new Error("not-an-image");
    const image = await loadImage(file);
    const width = image.width;
    const height = image.height;

    for (const [maxSide, quality] of [[1200, 0.75], [1000, 0.7], [800, 0.65], [640, 0.6], [480, 0.55]]) {
        const scale = Math.min(1, maxSide / Math.max(width, height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#1a1a2e"; // background for transparent images
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        if (dataUrl.length <= MAX_PHOTO_CHARS) return dataUrl;
    }
    throw new Error("too-big");
}
