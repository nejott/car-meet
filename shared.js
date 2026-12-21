// Helpers shared by the page scripts (home.js, profile.js, edit-profile.js, ...).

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
// Meets don't ask for a duration any more; new ones are saved with this, so they stay
// listed until 3 hours after they start (firestore.rules still checks durationHours).
export const DEFAULT_DURATION_HOURS = 3;

// Photos are shrunk in the browser and saved inside the meet as a JPEG "data:" URL.
// firestore.rules allows at most 300,000 characters (about 220 KB), so keep these in step.
export const PHOTO_PREFIX = "data:image/jpeg;base64,";
export const MAX_PHOTO_CHARS = 300000;

// Profile pictures: square, shrunk the same way. firestore.rules allows at most 60,000 characters.
export const MAX_AVATAR_CHARS = 60000;
export const MAX_BIO_CHARS = 300;

export function isPhotoUrl(value) {
    return typeof value === "string" && value.startsWith(PHOTO_PREFIX);
}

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

// Pieces of a date for the card's calendar block: { month: "DEC", day: "21", when: "Mon · 21:45" }
export function dateParts(date) {
    const time = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    return {
        month: date.toLocaleDateString(undefined, { month: "short" }).replace(".", "").toUpperCase(),
        day: String(date.getDate()),
        when: date.toLocaleDateString(undefined, { weekday: "short" }) + " · " + time
    };
}

// Turn a Firestore meet document into a plain object
export function meetFromDoc(d) {
    const data = d.data({ serverTimestamps: "estimate" });
    const photo = isPhotoUrl(data.photo) ? data.photo : null;
    // Map pin, saved when the host picks a suggested place (older meets don't have one)
    const pinned = typeof data.lat === "number" && typeof data.lng === "number";
    return {
        id: d.id,
        title: data.title || "Untitled meet",
        type: data.type || "All Cars",
        location: data.location || "",
        lat: pinned ? data.lat : null,
        lng: pinned ? data.lng : null,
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

// Draw (part of) an image onto a canvas and return it as a JPEG data URL
function toJpeg(image, source, width, height, quality) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#0A1428"; // background for transparent images (--main)
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, source.x, source.y, source.w, source.h, 0, 0, width, height);
    return canvas.toDataURL("image/jpeg", quality);
}

// Shrink a picked photo to a JPEG data URL small enough to save with the meet
export async function resizePhoto(file) {
    if (!file.type.startsWith("image/")) throw new Error("not-an-image");
    const image = await loadImage(file);
    const whole = { x: 0, y: 0, w: image.width, h: image.height };

    for (const [maxSide, quality] of [[1200, 0.75], [1000, 0.7], [800, 0.65], [640, 0.6], [480, 0.55]]) {
        const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
        const dataUrl = toJpeg(image, whole, Math.round(image.width * scale), Math.round(image.height * scale), quality);
        if (dataUrl.length <= MAX_PHOTO_CHARS) return dataUrl;
    }
    throw new Error("too-big");
}

// Crop a picked photo to a centred square and shrink it for a profile picture
export async function resizeAvatar(file) {
    if (!file.type.startsWith("image/")) throw new Error("not-an-image");
    const image = await loadImage(file);
    const side = Math.min(image.width, image.height);
    const square = { x: (image.width - side) / 2, y: (image.height - side) / 2, w: side, h: side };

    for (const [size, quality] of [[320, 0.8], [256, 0.75], [200, 0.7], [160, 0.65]]) {
        const target = Math.min(size, side);
        const dataUrl = toJpeg(image, square, target, target, quality);
        if (dataUrl.length <= MAX_AVATAR_CHARS) return dataUrl;
    }
    throw new Error("too-big");
}

// A round profile picture, or the person's initials when they have none
export function avatarElement(profile, className) {
    const name = (profile && profile.name) || "Member";
    if (profile && isPhotoUrl(profile.photo)) {
        const img = el("img", className + " has-photo");
        img.src = profile.photo;
        img.alt = "";
        img.decoding = "async";
        return img;
    }
    return el("span", className, initials(name));
}

// One meet as a row (profile and My meets pages); upcoming meets link to their popup on the home page.
// badge: the label on the right (the type, or "Ended" once it's over, unless given)
export function meetRow(meet, badge = null) {
    const ended = hasEnded(meet);
    const row = el(ended ? "div" : "a", "meet-row" + (ended ? " is-ended" : ""));
    if (!ended) row.href = "index.html#meet=" + encodeURIComponent(meet.id);

    const info = el("span", "meet-row-info");
    info.append(
        el("span", "meet-row-title", meet.title),
        el("span", "meet-row-meta", formatWhen(meet.startsAt)),
        el("span", "meet-row-meta", meet.location)
    );

    row.append(meetPicture(meet, "meet-row-picture"), info, el("span", "meet-row-badge", badge || (ended ? "Ended" : meet.type)));
    return row;
}

// Grey placeholder rows (a circle and two lines) shown while a list loads
export function skeletonRows(count, circleSize = 36) {
    const rows = [];
    for (let i = 0; i < count; i++) {
        const row = el("div", "skeleton-row");
        row.setAttribute("aria-hidden", "true");
        const circle = el("span", "skeleton skeleton-circle");
        circle.style.width = circle.style.height = circleSize + "px";
        const lines = el("span", "skeleton-lines");
        lines.append(el("span", "skeleton skeleton-line " + (i % 2 ? "w-40" : "w-60")), el("span", "skeleton skeleton-line w-30"));
        row.append(circle, lines);
        rows.push(row);
    }
    return rows;
}

// Address of someone's public profile page
export function profileUrl(uid) {
    return "profile.html?uid=" + encodeURIComponent(uid);
}
