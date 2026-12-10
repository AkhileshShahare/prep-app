// Builds a 4-week recurring calendar file. Floating local times (no timezone) so the
// event follows the device timezone and DST. Stable UID + incrementing SEQUENCE means
// re-importing updates the same series instead of duplicating it.
const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

function pad(n) { return String(n).padStart(2, '0'); }
function fmtLocal(d) {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
}
function fmtUtc(d) {
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}
function fold(line) {
  const out = [];
  let rest = line;
  while (rest.length > 74) { out.push(rest.slice(0, 74)); rest = ' ' + rest.slice(74); }
  out.push(rest);
  return out.join('\r\n');
}

export function buildIcs({ weekdays, hour, minute = 0, durationMin = 30, weeks = 4, url, sequence = 0, now = new Date() }) {
  const days = [...new Set(weekdays)].sort();
  if (!days.length) throw new Error('Pick at least one weekday');
  const start = new Date(now);
  start.setHours(hour, minute, 0, 0);
  // first occurrence on or after today on the earliest chosen weekday
  for (let i = 0; i < 8; i++) {
    if (days.includes(start.getDay()) && start > now) break;
    start.setDate(start.getDate() + 1);
  }
  const end = new Date(start.getTime() + durationMin * 60000);
  const count = days.length * weeks;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//prep-app//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    'UID:prep-app-study-slot@AkhileshShahare.github.io',
    `SEQUENCE:${sequence}`,
    `DTSTAMP:${fmtUtc(now)}`,
    `DTSTART:${fmtLocal(start)}`,
    `DTEND:${fmtLocal(end)}`,
    `RRULE:FREQ=WEEKLY;BYDAY=${days.map((d) => DAYS[d]).join(',')};COUNT=${count}`,
    'SUMMARY:Study session',
    `DESCRIPTION:${url ? 'Open ' + url : 'Open the prep app'}`,
    ...(url ? [`URL:${url}`] : []),
    'TRANSP:TRANSPARENT',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}
