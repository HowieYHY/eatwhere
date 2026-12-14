// Renders the app icon (same mark as the favicon) to PNGs in public/icons. Run: node scripts/make-icons.mjs
import puppeteer from 'puppeteer-core';
import { writeFileSync } from 'node:fs';
const BROWSER = process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const mark = (pad) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="100%" height="100%">
<rect width="32" height="32" fill="#c8402c" ${pad ? '' : 'rx="7"'}/>
<g transform="translate(16 16) scale(${pad ? 0.62 : 1}) translate(-16 -16)">
<path d="M9 8v6a3 3 0 0 0 3 3v7M12 8v6M15 8v6a3 3 0 0 1-3 3M22 8c-2 1.5-3 4-3 8h3v8" fill="none" stroke="#f6f0e4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`;
const jobs = [['icon-192.png', 192, false], ['icon-512.png', 512, false], ['maskable-512.png', 512, true]];
const browser = await puppeteer.launch({ executablePath: BROWSER, headless: 'shell', args: ['--no-first-run', '--disable-gpu'] });
const pid = browser.process()?.pid;
try {
  const page = await browser.newPage();
  for (const [name, size, pad] of jobs) {
    await page.setViewport({ width: size, height: size });
    await page.setContent(`<body style="margin:0;background:transparent">${mark(pad)}</body>`);
    const buf = await page.screenshot({ omitBackground: true, type: 'png' });
    writeFileSync(`public/icons/${name}`, buf);
    console.log(name, buf.length);
  }
} finally { await browser.close().catch(() => {}); if (pid) try { process.kill(pid); } catch {} }
