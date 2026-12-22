// "Add to calendar": a Google Calendar link, and an .ics file that Apple Calendar,
// Outlook and most phone calendars open.

// 20250131T183000Z (UTC)
function utcStamp(date) {
    return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function endOf(meet) {
    return new Date(meet.startsAt.getTime() + meet.durationHours * 3600 * 1000);
}

function details(meet, link) {
    return [meet.description, link].filter(Boolean).join("\n\n");
}

export function googleCalendarUrl(meet, link) {
    const url = new URL("https://calendar.google.com/calendar/render");
    url.searchParams.set("action", "TEMPLATE");
    url.searchParams.set("text", meet.title);
    url.searchParams.set("dates", `${utcStamp(meet.startsAt)}/${utcStamp(endOf(meet))}`);
    url.searchParams.set("details", details(meet, link));
    url.searchParams.set("location", meet.location);
    return url.href;
}

// Text in an .ics file: backslashes, commas, semicolons and new lines need escaping
function icsText(value) {
    return String(value).replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");
}

// Lines in an .ics file can be at most 75 bytes long; longer ones continue after a space
function fold(line) {
    const bytes = new TextEncoder();
    const out = [];
    let current = "";
    for (const char of line) {
        if (bytes.encode(current + char).length > (out.length ? 74 : 75)) {
            out.push(current);
            current = char;
        } else {
            current += char;
        }
    }
    out.push(current);
    return out.join("\r\n ");
}

export function icsFile(meet, link) {
    const lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//NGEBUT//Car meets//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "BEGIN:VEVENT",
        `UID:${meet.id}@ngebut`,
        `DTSTAMP:${utcStamp(new Date())}`,
        `DTSTART:${utcStamp(meet.startsAt)}`,
        `DTEND:${utcStamp(endOf(meet))}`,
        `SUMMARY:${icsText(meet.title)}`,
        `LOCATION:${icsText(meet.location)}`,
        `DESCRIPTION:${icsText(details(meet, link))}`,
        `URL:${link}`
    ];
    if (meet.lat !== null) lines.push(`GEO:${meet.lat};${meet.lng}`);
    lines.push("END:VEVENT", "END:VCALENDAR");
    return lines.map(fold).join("\r\n") + "\r\n";
}

// Save the .ics file (phones offer to add it to the calendar)
export function downloadIcs(meet, link) {
    const blob = new Blob([icsFile(meet, link)], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = (meet.title.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 40) || "meet") + ".ics";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
}
