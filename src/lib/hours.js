// Google regularOpeningHours.periods: day 0 = Sunday. open/close = {day, hour, minute}.
export function isOpenAt(periods, date) {
  if (!periods || !periods.length) return null; // unknown
  const t = date.getDay() * 1440 + date.getHours() * 60 + date.getMinutes();
  const WEEK = 7 * 1440;
  for (const p of periods) {
    if (!p.open) continue;
    const o = p.open.day * 1440 + (p.open.hour || 0) * 60 + (p.open.minute || 0);
    if (!p.close) return true; // open 24 hours
    let c = p.close.day * 1440 + (p.close.hour || 0) * 60 + (p.close.minute || 0);
    if (c <= o) c += WEEK;
    for (const shift of [0, WEEK]) {
      if (t + shift >= o && t + shift < c) return true;
    }
  }
  return false;
}

export function simpleHours(openH, closeH) {
  // helper for demo data: same hours every day, close may pass midnight (e.g. 27 = 03:00).
  const periods = [];
  for (let d = 0; d < 7; d++) {
    const closeDay = closeH >= 24 ? (d + 1) % 7 : d;
    periods.push({ open: { day: d, hour: openH, minute: 0 }, close: { day: closeDay, hour: closeH % 24, minute: 0 } });
  }
  return periods;
}
