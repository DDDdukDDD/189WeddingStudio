const MONTHS: Array<[string, ...string[]]> = [
  ["jan", "มกรา", "ม.ค."],
  ["feb", "กุมภา", "ก.พ."],
  ["mar", "มีนา", "มี.ค."],
  ["apr", "เมษา", "เม.ย."],
  ["may", "พฤษภา", "พ.ค."],
  ["jun", "มิถุนา", "มิ.ย."],
  ["jul", "กรกฎา", "ก.ค."],
  ["aug", "สิงหา", "ส.ค."],
  ["sep", "กันยา", "ก.ย."],
  ["oct", "ตุลา", "ต.ค."],
  ["nov", "พฤศจิกา", "พ.ย."],
  ["dec", "ธันวา", "ธ.ค."],
];
const DAY = 864e5;

/** Reads the free-text event date printed on the card, in either era. Returns the end of that day in Thailand. */
export function parseEventDate(text: string): number | null {
  const t = text.toLowerCase().replace(/[๐-๙]/g, (c) => String(c.charCodeAt(0) - 0x0e50));
  let y = 0;
  let m = 0;
  let d = 0;
  const iso = t.match(/(?<!\d)(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/);
  const num = t.match(/(?<!\d)(\d{1,2})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{4}|\d{2})(?!\d)/);
  if (iso) [y, m, d] = [+iso[1], +iso[2], +iso[3]];
  else if (num) [d, m, y] = [+num[1], +num[2], +num[3]];
  else {
    const at = MONTHS.map((names) => Math.max(...names.map((n) => t.indexOf(n))));
    m = at.findIndex((i) => i >= 0) + 1;
    if (!m) return null;
    const year = t.slice(at[m - 1]).match(/(?<!\d)(\d{4})(?!\d)/) || t.slice(at[m - 1]).match(/(\d{2})\s*$/);
    const day =
      t.slice(0, at[m - 1]).match(/(\d{1,2})(?:st|nd|rd|th)?\s*$/) ||
      t.slice(at[m - 1]).match(/^\D*(\d{1,2})(?!\d)/);
    if (!year || !day) return null;
    [d, y] = [+day[1], +year[1]];
  }
  if (y < 100) y += y >= 50 ? 2500 : 2000;
  if (y > 2400) y -= 543;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.getTime() + 17 * 36e5 - 1;
}

/** Photos are kept for `days` after the event day, or after today if the day has passed or cannot be read. */
export function expiryFor(dateText: string, days: number, now = Date.now()): string | null {
  if (!days || days <= 0) return null;
  const day = parseEventDate(dateText);
  // A date years away is a typing slip; do not keep photos for decades because of it.
  const from = day && day < now + 3 * 365 * DAY ? Math.max(day, now) : now;
  return new Date(from + days * DAY).toISOString();
}
