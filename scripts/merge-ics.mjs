import fs from "node:fs";
import path from "node:path";

const SOURCES = [
  { code: "ENG", file: "eng.ics" },
  { code: "SCT", file: "sct.ics" },
  { code: "WLS", file: "wls.ics" },
  { code: "NIR", file: "nir.ics" },
];

function unfoldLines(icsText) {
  return icsText.replace(/\r?\n[ \t]/g, "");
}

function extractEvents(icsText, nationCode) {
  const unfolded = unfoldLines(icsText);
  const matches = [...unfolded.matchAll(/BEGIN:VEVENT[\s\S]*?END:VEVENT/g)];
  return matches.map((m) => ({ nationCode, block: m[0] }));
}

function getField(block, name) {
  const match = block.match(new RegExp(`^${name}(?:;[^:\\r\\n]+)?:([^\\r\\n]+)`, "m"));
  return match ? match[1].trim() : "";
}

function cleanSummary(summary) {
  return summary
    .replace(/^(GB-(ENG|SCT|WLS|NIR)|England|Scotland|Wales|Northern Ireland)(?:\s*[-–:]\s*|\s+)/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normaliseDate(dtStart) {
  return dtStart.replace(/[^0-9]/g, "").slice(0, 8);
}

const merged = new Map();

for (const src of SOURCES) {
  const filePath = path.resolve(src.file);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing source file for ${src.code}: ${src.file}`);
  }

  const content = fs.readFileSync(filePath, "utf8");
  const sourceEvents = extractEvents(content, src.code);
  if (sourceEvents.length === 0) {
    throw new Error(`No events found for ${src.code} in ${src.file}`);
  }

  for (const { nationCode, block } of sourceEvents) {
    const dtStart = getField(block, "DTSTART");
    const summary = cleanSummary(getField(block, "SUMMARY"));
    const key = `${normaliseDate(dtStart)}|${summary.toLowerCase()}`;

    if (!merged.has(key)) {
      merged.set(key, {
        dtStart,
        summary,
        nations: new Set([nationCode]),
        block,
      });
    } else {
      merged.get(key).nations.add(nationCode);
    }
  }
}

const events = [...merged.values()]
  .sort((a, b) => normaliseDate(a.dtStart).localeCompare(normaliseDate(b.dtStart)))
  .map((item, idx) => {
    const nationsLabel = [...item.nations].sort().join(", ");
    const uid = `uk-holiday-${normaliseDate(item.dtStart)}-${idx}@uk-holidays-ics`;
    let block = item.block;

    if (/^UID:/m.test(block)) {
      block = block.replace(/^UID:.*$/m, `UID:${uid}`);
    } else {
      block = block.replace("END:VEVENT", `UID:${uid}\r\nEND:VEVENT`);
    }

    if (/^SUMMARY:/m.test(block)) {
      block = block.replace(/^SUMMARY:.*$/m, `SUMMARY:${item.summary} (${nationsLabel})`);
    }

    return block;
  });

const calendar = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//obrb21//uk-holidays-ics//EN",
  "CALSCALE:GREGORIAN",
  "METHOD:PUBLISH",
  "X-WR-CALNAME:UK Holidays (Merged)",
  ...events,
  "END:VCALENDAR",
  "",
].join("\r\n");

fs.writeFileSync(path.resolve("holidays.ics"), calendar, "utf8");
console.log(`Wrote holidays.ics with ${events.length} deduplicated events.`);
