import { createServer } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { readFile, writeFile, mkdir, access, cp, mkdtemp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

// Browser checks use installed Chromium and Node's CDP WebSocket, no packages.
const root = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const artifacts = path.join(root, '.ignore', 'field-notes-qa');
await mkdir(artifacts, { recursive: true });
// Exercise a second issue in an isolated copy, leaving editorial sources intact.
const fixture = await mkdtemp(path.join(artifacts, 'build-fixture-'));
await mkdir(path.join(fixture, 'tools'));
await cp(path.join(root, 'tools', 'build-field-notes.mjs'), path.join(fixture, 'tools', 'build-field-notes.mjs'));
await cp(path.join(root, 'tools', 'field-notes'), path.join(fixture, 'tools', 'field-notes'), { recursive: true });
const fixtureContent = path.join(fixture, 'tools', 'field-notes', 'content');
const second = JSON.parse(await readFile(path.join(fixtureContent, '001-financing-gap.json'), 'utf8'));
Object.assign(second, { issue: 2, slug: '002-build-check', title: 'Second issue build check', date: '2026-12-01' });
await writeFile(path.join(fixtureContent, '002-build-check.json'), JSON.stringify(second));
await writeFile(path.join(fixtureContent, '002-build-check.html'), '<p>Isolated build fixture.</p>');
const runBuild = () => spawnSync(process.execPath, [path.join(fixture, 'tools', 'build-field-notes.mjs')], { encoding: 'utf8', windowsHide: true });
assert.equal(runBuild().status, 0);
const firstOutput = await readFile(path.join(fixture, 'field-notes', '001-financing-gap.html'), 'utf8');
const secondOutput = await readFile(path.join(fixture, 'field-notes', '002-build-check.html'), 'utf8');
const indexOutput = await readFile(path.join(fixture, 'field-notes', 'index.html'), 'utf8');
assert.ok(firstOutput.includes('rel="next">Next: Field Notes 002'));
assert.ok(secondOutput.includes('rel="prev">Previous: Field Notes 001'));
assert.ok(indexOutput.indexOf('002-build-check.html') < indexOutput.indexOf('001-financing-gap.html'));
assert.equal(JSON.parse(firstOutput.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1]).datePublished, '2026-11-18');
assert.equal(JSON.parse(secondOutput.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1]).datePublished, '2026-12-01');
assert.ok(firstOutput.includes('<time datetime="2026-11-18">November 18, 2026</time>'));
assert.ok(indexOutput.includes('<time datetime="2026-11-18">November 18, 2026</time>'));
assert.ok(!firstOutput.includes('<dt>Author</dt>'));
assert.ok(!firstOutput.includes('DD lens'));
assert.ok(runBuild().stdout.includes('0 file(s) changed'));
for (const invalidDate of ['2026-12', '2026-02-30']) {
  await writeFile(path.join(fixtureContent, '002-build-check.json'), JSON.stringify({ ...second, date: invalidDate }));
  const invalidBuild = runBuild();
  assert.notEqual(invalidBuild.status, 0, `${invalidDate} must fail`);
  assert.ok(invalidBuild.stderr.includes('valid YYYY-MM-DD calendar date'));
  assert.equal(await readFile(path.join(fixture, 'field-notes', '001-financing-gap.html'), 'utf8'), firstOutput);
}
await writeFile(path.join(fixtureContent, '002-build-check.json'), JSON.stringify({ ...second, issue: 1 }));
assert.notEqual(runBuild().status, 0, 'Duplicate issue must fail');
assert.equal(await readFile(path.join(fixture, 'field-notes', '001-financing-gap.html'), 'utf8'), firstOutput);
assert.ok(fixture.startsWith(artifacts + path.sep));
await rm(fixture, { recursive: true, force: true });
const candidates = process.env.FIELD_NOTES_BROWSER ? [process.env.FIELD_NOTES_BROWSER] : [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
];
let executable;
for (const candidate of candidates) { try { await access(candidate); executable = candidate; break; } catch {} }
if (!executable) throw new Error('Set FIELD_NOTES_BROWSER to an installed Chromium executable.');
const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const server = createServer(async (request, response) => {
  try {
    let pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (pathname.endsWith('/')) pathname += 'index.html';
    const file = path.resolve(root, `.${pathname}`);
    if (!file.startsWith(root + path.sep)) throw new Error('Outside preview root');
    const body = await readFile(file);
    response.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' });
    response.end(body);
  } catch { response.writeHead(404); response.end('Not found'); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const profile = path.join(artifacts, `browser-${Date.now()}`);
const browser = spawn(executable, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'
], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
let browserLog = '';
browser.stderr.on('data', chunk => { browserLog += chunk.toString(); });
let socket;
const pending = new Map();
let sequence = 0;
const failures = [];
const results = [];
const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
try {
  let port;
  for (let attempt = 0; attempt < 100; attempt++) {
    try { port = Number((await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); break; } catch { await pause(100); }
  }
  if (!port) throw new Error(`Chromium did not expose its debugging port (exit ${browser.exitCode}). ${browserLog}`);
  let target;
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT', signal: AbortSignal.timeout(2000) });
      if (response.ok) { target = await response.json(); break; }
    } catch { /* The port file may appear before the debugging server is ready. */ }
    await pause(150);
  }
  if (!target?.webSocketDebuggerUrl) throw new Error(`Chromium debugging endpoint unavailable. ${browserLog}`);
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const call = pending.get(message.id);
      if (!call) return;
      pending.delete(message.id);
      clearTimeout(call.timeout);
      if (message.error) call.reject(new Error(JSON.stringify(message.error))); else call.resolve(message.result);
    } else if (message.method === 'Runtime.exceptionThrown') failures.push(message.params.exceptionDetails.text);
    else if (message.method === 'Network.responseReceived' && message.params.response.url.startsWith(origin) && message.params.response.status >= 400 && !message.params.response.url.endsWith('/favicon.ico')) failures.push(`${message.params.response.status}: ${message.params.response.url}`);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timeout = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 15000);
    pending.set(id, { resolve, reject, timeout });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression, userGesture = false) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  // Preview checks should not generate production analytics visits.
  await send('Network.setBlockedURLs', { urls: ['https://a.mitchlangley.us/*'] });
  // Full-page capture hides scrollbars; match that geometry during layout checks.
  await send('Emulation.setScrollbarsHidden', { hidden: true });
  const navigate = async pathname => {
    await send('Page.navigate', { url: `${origin}${pathname}` });
    for (let i = 0; i < 100; i++) {
      if (await evaluate(`location.pathname === ${JSON.stringify(pathname)} && document.readyState === 'complete'`)) break;
      await pause(50);
    }
    await evaluate('document.fonts.ready.then(() => true)');
    assert.equal(await evaluate('document.querySelectorAll("main").length'), 1, `Preview did not load ${pathname}`);
  };
  const pages = ['/field-notes/001-financing-gap.html', '/field-notes/index.html', '/index.html', '/espanol.html'];
  for (const width of [320, 390, 768, 1440, 1920]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
    for (const page of pages) {
      await navigate(page);
      const metrics = await evaluate(`(() => {
        const main = document.querySelector('main');
        const rect = main.getBoundingClientRect();
        const ids = [...document.querySelectorAll('[id]')].map(node => node.id);
        const broken = [...document.querySelectorAll('[aria-labelledby], [aria-describedby]')].flatMap(node => [node.getAttribute('aria-labelledby'), node.getAttribute('aria-describedby')].filter(Boolean).flatMap(value => value.split(/\\s+/)).filter(id => !document.getElementById(id)));
        const fragmentErrors = [...document.querySelectorAll('a[href^="#"]')].filter(node => !document.getElementById(node.hash.slice(1))).map(node => node.hash);
        const outside = [...document.querySelectorAll('main *, header.fn-site-header, body > footer')].filter(node => {
          // SVG geometry is intentionally clipped to its map frame; labels have a separate bounds check.
          if (node.namespaceURI === 'http://www.w3.org/2000/svg' && node.tagName.toLowerCase() !== 'svg') return false;
          const box = node.getBoundingClientRect(); const style = getComputedStyle(node);
          return style.display !== 'none' && style.position !== 'absolute' && (box.left < -1 || box.right > innerWidth + 1);
        }).map(node => node.tagName + '.' + node.className);
        return { overflow: document.documentElement.scrollWidth > innerWidth, outside, mainWidth: rect.width,
          centered: Math.abs(rect.left - (document.documentElement.clientWidth - rect.right)) < 1, bodyFont: getComputedStyle(document.body).fontFamily,
          fontSize: getComputedStyle(document.body).fontSize, h1Count: document.querySelectorAll('h1').length,
          idsUnique: new Set(ids).size === ids.length, broken, fragmentErrors,
          figures: document.querySelectorAll('figure').length, sections: document.querySelectorAll('.fn-section').length,
          textAlign: getComputedStyle(document.querySelector('p')).textAlign,
          localLinks: [...document.querySelectorAll('a[href],link[href],script[src]')].map(node => node.href || node.src).filter(url => url.startsWith(location.origin)) };
      })()`);
      assert.equal(metrics.overflow, false, `${page} overflow at ${width}`);
      assert.deepEqual(metrics.outside, [], `${page} clipped elements at ${width}`);
      assert.equal(metrics.centered, true, `${page} off-center at ${width}: ${JSON.stringify(metrics)}`);
      const maxWidth = page.startsWith('/field-notes/') ? 768 : 640;
      assert.ok(metrics.mainWidth <= maxWidth + .1);
      if (width >= 1440) assert.ok(Math.abs(metrics.mainWidth - maxWidth) < 1, `${page} desktop column width`);
      assert.equal(metrics.h1Count, 1); assert.equal(metrics.idsUnique, true);
      assert.deepEqual(metrics.broken, []); assert.deepEqual(metrics.fragmentErrors, []);
      if (page.includes('001-')) {
        assert.equal(metrics.figures, 4); assert.equal(metrics.sections, 5);
        const map = await evaluate(`(() => {
          const img = document.querySelector('.fn-map-static-image');
          const box = img.getBoundingClientRect();
          return { loaded: img.complete && img.naturalWidth > 0, width: box.width, height: box.height,
            ratio: img.naturalWidth / img.naturalHeight, description: img.alt,
            controls: document.querySelectorAll('[data-map], [data-map-area], .fn-map-controls').length,
            scripts: [...document.scripts].some(script => script.src.endsWith('field-notes-maps.js')) };
        })()`);
        assert.equal(map.loaded, true); assert.equal(map.controls, 0); assert.equal(map.scripts, false);
        assert.ok(Math.abs(map.width / map.height - map.ratio) < .01, 'Static map preserves aspect ratio');
        assert.ok(map.description.includes('municipal limits') && map.description.includes('approximately digitized'));
        await evaluate(`document.querySelector('.fn-technical-note > summary').click()`);
        const expanded = await evaluate(`(() => {
          const note = document.querySelector('.fn-technical-note');
          const figure = note.querySelector('figure');
          return { open: note.open, visible: figure.checkVisibility(),
            overflow: document.documentElement.scrollWidth > innerWidth,
            outside: [...figure.querySelectorAll('*')].filter(node => { const box = node.getBoundingClientRect(); return box.left < -1 || box.right > innerWidth + 1; }).map(node => node.className) };
        })()`);
        assert.equal(expanded.open, true); assert.equal(expanded.visible, true);
        assert.equal(expanded.overflow, false); assert.deepEqual(expanded.outside, [], `Expanded cost note at ${width}`);
        if ([390, 1440].includes(width)) {
          const clip = await evaluate(`(() => { const rect = document.querySelector('.fn-technical-note').getBoundingClientRect(); return { x: rect.x, y: rect.y + scrollY, width: rect.width, height: rect.height, scale: 1 }; })()`);
          const layout = await send('Page.getLayoutMetrics');
          const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: layout.cssContentSize.height, scale: 1 } });
          await writeFile(path.join(artifacts, `cost-expanded-${width}.png`), Buffer.from(shot.data, 'base64'));
          await writeFile(path.join(artifacts, `cost-expanded-${width}.json`), JSON.stringify(clip));
        }
        await evaluate(`document.querySelector('.fn-technical-note > summary').click()`);
        await evaluate('scrollTo(0, 0)');
      }
      if (page === '/espanol.html') assert.equal(metrics.textAlign, 'justify');
      for (const link of new Set(metrics.localLinks)) assert.equal((await fetch(link)).status, 200, `Broken local URL ${link}`);
      results.push({ page, width, ...metrics, localLinks: undefined });
      if (page.includes('001-') && [390, 768, 1440].includes(width)) {
        const layout = await send('Page.getLayoutMetrics');
        const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: layout.cssContentSize.height, scale: 1 } });
        await writeFile(path.join(artifacts, `article-${width}.png`), Buffer.from(shot.data, 'base64'));
        const figure = await evaluate(`(() => { const rect = document.querySelector('.fn-map-static-image').closest('figure').getBoundingClientRect(); return { x: rect.x, y: rect.y + scrollY, width: rect.width, height: rect.height, scale: 1 }; })()`);
        const mapShot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: figure });
        await writeFile(path.join(artifacts, `map-${width}.png`), Buffer.from(mapShot.data, 'base64'));
        const risk = await evaluate(`(() => { const rect = document.getElementById('fig-3-title').closest('figure').getBoundingClientRect(); return { x: rect.x, y: rect.y + scrollY, width: rect.width, height: rect.height, scale: 1 }; })()`);
        const riskShot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: risk });
        await writeFile(path.join(artifacts, `risk-${width}.png`), Buffer.from(riskShot.data, 'base64'));
      }
      if (page === '/field-notes/index.html' && width === 1440) {
        const shot = await send('Page.captureScreenshot', { format: 'png' });
        await writeFile(path.join(artifacts, 'index-1440.png'), Buffer.from(shot.data, 'base64'));
      }
    }
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: true });
  await navigate(pages[0]);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  assert.equal(await evaluate('document.activeElement.className'), 'fn-skip');
  const ax = await send('Accessibility.getFullAXTree');
  const roles = ax.nodes.filter(node => !node.ignored).map(node => node.role?.value);
  for (const role of ['main', 'navigation', 'figure', 'heading']) assert.ok(roles.includes(role), `Missing AX role ${role}`);
  await writeFile(path.join(artifacts, 'accessibility.json'), JSON.stringify(ax, null, 2));
  await evaluate(`document.querySelector('.fn-contents summary').click()`);
  assert.equal(await evaluate(`document.querySelector('.fn-contents').open`), true);
  await evaluate(`document.querySelector('.fn-technical-note > summary').focus()`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  assert.equal(await evaluate(`document.querySelector('.fn-technical-note').open`), true, 'Keyboard opens cost note');
  await evaluate(`document.querySelector('.fn-technical-note > summary').click()`);
  await evaluate(`Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { window.__copied = value; } } }); document.querySelector('[data-copy-link]').click()`);
  await pause(50);
  assert.equal(await evaluate('window.__copied'), 'https://mitchlangley.us/field-notes/001-financing-gap.html');
  assert.equal(await evaluate(`document.querySelector('[data-copy-status]').textContent`), 'Article link copied.');
  await evaluate(`Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('Denied for fallback check'); } } }); document.querySelector('[data-copy-link]').click()`);
  await pause(50);
  assert.equal(await evaluate(`document.querySelector('[data-link-fallback]').value`), 'https://mitchlangley.us/field-notes/001-financing-gap.html');
  await send('Emulation.setScriptExecutionDisabled', { value: true });
  await navigate(pages[0]);
  assert.equal(await evaluate(`document.querySelector('[data-copy-link]').hidden`), true);
  assert.equal(await evaluate(`document.querySelector('[data-article-link]').textContent`), 'Permanent link');
  assert.equal(await evaluate(`document.querySelector('.fn-map-static-image').complete && document.querySelector('.fn-map-static-image').naturalWidth > 0`), true);
  assert.ok((await evaluate(`document.querySelector('.fn-map-static-image').alt`)).includes('2,017'));
  await evaluate(`document.querySelector('.fn-technical-note > summary').focus()`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  assert.equal(await evaluate(`document.querySelector('.fn-technical-note').open`), true, 'Cost note works without JavaScript');
  await send('Emulation.setScriptExecutionDisabled', { value: false });
  await navigate(pages[0]);
  await send('Emulation.setEmulatedMedia', { media: 'print' });
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('.fn-actions')).display`), 'none');
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('.fn-site-header')).display`), 'none');
  assert.equal(await evaluate(`document.querySelector('.fn-map-static-image').checkVisibility()`), true, 'Static map remains visible in print');
  assert.equal(await evaluate(`document.querySelector('.fn-technical-note').open`), false, 'Print starts with cost disclosure closed');
  assert.equal(await evaluate(`document.querySelector('.fn-technical-note figure').checkVisibility()`), true, 'Print exposes cost figure without opening disclosure');
  const pdf = await send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true, paperWidth: 8.5, paperHeight: 11 });
  await writeFile(path.join(artifacts, 'field-notes-001.pdf'), Buffer.from(pdf.data, 'base64'));
  await send('Emulation.setEmulatedMedia', { media: 'screen' });
  for (const width of [280, 350, 544, 1000]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 1050, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: `${origin}/assets/field-notes/maps/001-context.svg` });
    for (let i = 0; i < 100; i++) { if (await evaluate(`location.pathname.endsWith('001-context.svg') && document.readyState === 'complete'`)) break; await pause(50); }
    assert.equal(await evaluate(`document.querySelectorAll('parsererror').length`), 0);
    const mapText = await evaluate(`(() => {
      const svg = document.documentElement, frame = svg.getBoundingClientRect();
      const labels = [...svg.querySelectorAll('.map-label')];
      return { outside: [...svg.querySelectorAll('text')].filter(label => { const r = label.getBoundingClientRect(); return r.left < frame.left - 1 || r.right > frame.right + 1 || r.top < frame.top - 1 || r.bottom > frame.bottom + 1; }).map(label => label.textContent),
        overlap: labels.flatMap((a, i) => labels.slice(i + 1).filter(b => { const x = a.getBoundingClientRect(), y = b.getBoundingClientRect(); return x.left < y.right && x.right > y.left && x.top < y.bottom && x.bottom > y.top; }).map(b => [a.textContent,b.textContent])) };
    })()`);
    assert.deepEqual(mapText.outside, [], `Static SVG text fits at ${width}`);
    assert.deepEqual(mapText.overlap, [], `Static SVG labels do not overlap at ${width}`);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(path.join(artifacts, `map-static-${width}.png`), Buffer.from(shot.data, 'base64'));
  }
  assert.deepEqual(failures, [], 'Browser errors or missing preview resources');
  const report = { browser: executable, results, buildChecks: 'second issue, previous/next, index order, date precision, unchanged rebuild, duplicate issue rejection', accessibilityRoles: [...new Set(roles)], keyboardSkipLink: true, contentsDisclosure: true,
    mapChecks: 'static SVG loads without map JavaScript or controls, fixed aspect ratio, readable alternative, no-JS and print, valid SVG, fitting text and nonoverlapping labels at four SVG widths',
    copyLinkBranches: 'success and permission-failure branches tested with injected clipboard adapters', technicalNote: 'expanded layout at five widths, native Enter, no-JS opening, complete print content from closed disclosure', noJavaScript: true, printPDF: true, failures };
  await writeFile(path.join(artifacts, 'results.json'), JSON.stringify(report, null, 2));
  console.log(`Passed ${results.length} viewport/page checks, navigation, semantics, keyboard, copy branches, no-JS, and print generation. Artifacts: ${artifacts}`);
} finally {
  if (socket) socket.close();
  browser.kill();
  server.close();
  // Delete only this run's generated browser profile inside the QA directory.
  assert.ok(profile.startsWith(artifacts + path.sep));
  try { await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Browser helpers may still hold the profile briefly. */ }
}
