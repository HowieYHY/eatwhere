export const $ = (s, r = document) => r.querySelector(s);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const P = {
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  trash: '<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/>',
  pin: '<path d="M12 21s-6-5.3-6-10a6 6 0 0 1 12 0c0 4.7-6 10-6 10z"/><circle cx="12" cy="11" r="2"/>',
  out: '<path d="M9 5H5v14h14v-4M13 5h6v6M19 5l-8 8"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9" r="1" class="d"/><circle cx="15" cy="15" r="1" class="d"/><circle cx="15" cy="9" r="1" class="d"/><circle cx="9" cy="15" r="1" class="d"/>',
  cup: '<path d="M6 8h12l-1.5 11h-9zM9 8l1-4h4"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2 1-1.2 1.8M12 17h.01"/>',
  pin2: '<path d="M12 21s-6-5.3-6-10a6 6 0 0 1 12 0c0 4.7-6 10-6 10z"/><circle cx="12" cy="11" r="2"/>',
  x: '<path d="M7 7l10 10M17 7L7 17"/>',
  ban: '<circle cx="12" cy="12" r="8"/><path d="M6.5 6.5l11 11"/>',
};
export const icon = (n, fill = false) => `<svg class="icon${fill ? ' fill' : ''}" viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`;

let toastT;
export function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('on'), 2600);
}

export function openSheet(html, onMount) {
  const d = $('#sheet');
  $('#sheetBody').innerHTML = `<div class="sheet-in">${html}</div>`;
  if (!d.open) d.showModal();
  if (onMount) onMount($('#sheetBody'), () => d.close());
}
export const closeSheet = () => { const d = $('#sheet'); if (d.open) d.close(); };

// Light-dismiss: tapping the backdrop closes the sheet.
export function wireSheet() {
  const d = $('#sheet');
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
}
