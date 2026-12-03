// dates.js: the user's local calendar date of an instant, in their time zone (Intl, no dependencies). A cutoff the user
// gives ("December 13") is a local date: a chat started late that evening is the next day in UTC.
const localDate = (instant, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(instant));
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const day = s => { if (!DAY.test(String(s))) throw new Error(`not a YYYY-MM-DD date: ${s}`); return String(s); };
// span(from, to) — UTC instants a day wider than the local dates, for the list; the catalog then keeps only chats
// whose local date falls within from..to
const span = (from, to) => ({ from: `${shift(day(from), -1)}T00:00:00Z`, to: `${shift(day(to), 2)}T00:00:00Z` });
function shift(d, n) { const t = new Date(`${d}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }
const checkTz = tz => { try { localDate(Date.now(), tz); return tz; } catch { throw new Error(`not a time zone: ${tz}`); } };
module.exports = { localDate, day, span, shift, checkTz };
