// Going live at a set time. Times are kept in UTC, and always shown and typed in UK time.
const UK = { timeZone: 'Europe/London' };
export const stamp = t => new Date(t).toISOString().replace(/\.\d+/, '');
export const isTime = t => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(t) && !Number.isNaN(Date.parse(t));

// To and from what a date and time box holds, such as 2027-01-05T08:00, wherever the person's phone thinks it is.
export const toUk = iso => new Date(iso).toLocaleString('sv-SE', { ...UK, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(' ', 'T');
export function fromUk(typed) {
  const t = Date.parse(`${typed}Z`);
  return Number.isNaN(t) ? '' : stamp(t - (Date.parse(`${toUk(t)}Z`) - Math.floor(t / 60e3) * 60e3));
}
export const day = iso => new Date(iso).toLocaleDateString('en-GB', { ...UK, day: 'numeric', month: 'long', year: 'numeric' });
export const inWords = iso => `${new Date(iso).toLocaleDateString('en-GB', { ...UK, weekday: 'long' })} ${day(iso)} at ${toUk(iso).slice(11)}`;
export const dueWords = at => (Date.now() - Date.parse(at) > 15 * 60e3 ? `Was due to go live on ${inWords(at)}. Reload to check` : `Goes live on ${inWords(at)}`);

// 8 in the morning on the next day that fits.
export function nextMorning(fits = () => true) {
  for (let d = 1; ; d++) {
    const at = fromUk(`${toUk(Date.now() + d * 86400e3).slice(0, 10)}T08:00`);
    if (fits(at)) return at;
  }
}
export const badTime = at => (!isTime(at || '') ? ['Choose the date and time it goes live.'] : Date.parse(at) <= Date.now() ? ['The time it goes live has already passed. Choose a later one.'] : []);
