// Dates are typed as ДД.ММ.ГГГГ: a picker needs another native module, and most moments are "today".
export function toIso(text: string): string | null {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text.trim());
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCDate() !== d || date.getUTCMonth() !== mo - 1 || date > new Date()) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function todayText() {
  const now = new Date();
  return `${String(now.getDate()).padStart(2, '0')}.${String(now.getMonth() + 1).padStart(2, '0')}.${now.getFullYear()}`;
}

// yyyy-MM-dd from the API, as the field shows it.
export function isoToText(iso: string) {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

// Whole years, months and days from start to today (both yyyy-MM-dd), the way people say "1 год 3 месяца
// 12 дней": a month counts once the same day of the month comes round (the 31st on the month's last day).
export function spanOf(start: string, today: string): { years: number; months: number; days: number } {
  const [sy, sm, sd] = start.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  let years = ty - sy;
  let months = tm - sm;
  let days = td - sd;
  if (days < 0) {
    months -= 1;
    // Days in the month before today's month.
    days += new Date(Date.UTC(ty, tm - 1, 0)).getUTCDate();
    if (days < 0) days = 0;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  if (years < 0) return { years: 0, months: 0, days: 0 };
  return { years, months, days };
}

// yyyy-MM-dd moved by n days.
export function addDays(iso: string, n: number) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
