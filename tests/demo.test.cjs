// Journey + axe (WCAG 2.2 AA) test for the demo site, adapted from Orbit's prototypes/demo/demo.test.cjs.
// Serves site/ on a local port and drives every role through its main journey.
//   npm test                 (screenshots go to test-output/)
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const SITE = path.resolve(__dirname, '../site');
const OUT = path.resolve(process.argv[2] || path.join(__dirname, '../test-output'));
fs.mkdirSync(OUT, { recursive: true });
const axeSrc = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const p = path.join(SITE, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!p.startsWith(SITE) || !fs.existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
let URL;
const ok = (c, l) => { console.log((c ? 'PASS ' : 'FAIL ') + l); if (!c) process.exitCode = 1; };
async function axe(page, label) {
  await page.addScriptTag({ content: axeSrc });
  const r = await page.evaluate(() => axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } }));
  ok(r.violations.length === 0, `axe ${label}: ${r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).slice(0, 2).join(',')).join(' | ') || 'clean'}`);
}
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  URL = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  for (const scheme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, colorScheme: scheme });
    const errs = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
    await page.goto(URL); await page.waitForTimeout(800);
    ok(await page.isVisible('text=Work file'), `${scheme}: loads as case worker`);
    await page.screenshot({ path: `${OUT}/demo-${scheme}-workfile.png` });
    if (scheme === 'dark') { await axe(page, 'dark work file'); ok(errs.length === 0, 'dark: no errors ' + errs.join(';')); await page.close(); continue; }
    await axe(page, 'work file');

    // Triage: merge duplicate then accept -> reopen existing case
    await page.click('.nav-link:has-text("Referrals")');
    await page.click('button.link:has-text("REF-000231")');
    await page.click('button:has-text("Start triage")');
    await page.click('button:has-text("Same person")');
    await page.click('button.button:has-text("Accept")');
    await page.waitForTimeout(300);
    ok(await page.isVisible('h1:has-text("CASE-000041")'), 'merge + accept adds to existing open case CASE-000041');

    // Accept referral for closed case -> reopened
    await page.click('.nav-link:has-text("Referrals")');
    await page.click('button.link:has-text("REF-000232")');
    await page.click('button:has-text("Start triage")');
    await page.click('button.button:has-text("Accept")');
    await page.waitForTimeout(300);
    ok(await page.isVisible('h1:has-text("CASE-000042")') && await page.isVisible('.meta >> text=Episode 2') && await page.isVisible('text=F10 · Mental'), 'closed case reopened as episode 2; previous closure report still shown');
    await page.screenshot({ path: `${OUT}/demo-case.png`, fullPage: true });
    await axe(page, 'case page');

    // ⋯ menu + add action validation
    await page.click('.page-actions .icon-button');
    await page.click('.menu-item:has-text("Add action")');
    await page.click('dialog button[type=submit]');
    await page.waitForTimeout(400);
    ok(await page.isVisible('dialog .notice:has-text("Missing fields")'), 'dialog validation shows missing-fields notice');
    await page.screenshot({ path: `${OUT}/demo-validation.png` });
    await axe(page, 'dialog with errors');
    await page.fill('dialog #f-title', 'Call sister');
    await page.fill('dialog #f-due', '2026-12-10');
    await page.click('dialog button[type=submit]');
    await page.waitForTimeout(300);
    ok(await page.isVisible('td:has-text("Call sister")'), 'action added');

    // Consultant closes with ICD-10
    await page.selectOption('#role', 'consultant');
    await page.click('.nav-link:has-text("Cases")');
    await page.click('button.link:has-text("CASE-000046")');
    await page.click('.page-actions .icon-button');
    await page.click('.menu-item:has-text("Close case")');
    await page.selectOption('dialog #f-outcome', 'ENG');
    await page.selectOption('dialog #f-icd', 'F41');
    await page.fill('dialog #f-why', 'Engaged with talking therapies.');
    await page.click('dialog button[type=submit]');
    await page.waitForTimeout(300);
    ok(await page.isVisible('text=F41 · Other anxiety disorders'), 'consultant closes case with ICD-10 closure report');

    // Supervisor: export + hold + team
    await page.selectOption('#role', 'supervisor');
    await page.click('.nav-link:has-text("Cases")');
    await page.click('button.link:has-text("CASE-000043")');
    await page.click('.page-actions .icon-button');
    await page.click('.menu-item:has-text("Export PDF")');
    await page.check('dialog input[value=FOI]');
    await page.fill('dialog #f-rref', 'FOI-2026-0057');
    await page.fill('dialog #f-why', 'FOI disclosure');
    await page.click('dialog button[type=submit]');
    await page.waitForTimeout(2000);
    await page.click('.nav-link:has-text("Exports")');
    ok(await page.isVisible('td:has-text("EXP-000007")') && await page.isVisible('text=Ready ·'), 'export generated and in register');
    await page.click('tbody tr:first-child .icon-button');
    await page.click('.menu-item:has-text("Preview")');
    ok(await page.isVisible('.pdf-page .pdf-mark:has-text("OFFICIAL-SENSITIVE")'), 'PDF preview marked OFFICIAL-SENSITIVE');
    await page.screenshot({ path: `${OUT}/demo-export.png` });
    await page.keyboard.press('Escape');
    await page.click('.nav-link:has-text("Team")');
    await page.click('button.link:has-text("Ali Khan")');
    ok(await page.isVisible('h1:has-text("Ali Khan · work file")'), 'supervisor views team member work file');

    // Researcher: filter + lasso
    await page.selectOption('#role', 'researcher');
    await page.waitForTimeout(500);
    const before = await page.textContent('#count');
    await page.selectOption('#q-status', 'accepted');
    await page.waitForTimeout(200);
    await page.click('#draw');
    const box = await page.locator('#map').boundingBox();
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    await page.mouse.move(cx - 160, cy - 110); await page.mouse.down();
    for (const [dx, dy] of [[60, -120], [160, -110], [170, 40], [80, 130], [-60, 120], [-170, 60], [-160, -110]]) await page.mouse.move(cx + dx, cy + dy, { steps: 6 });
    await page.mouse.up(); await page.waitForTimeout(300);
    const after = await page.textContent('#count');
    ok(/in area/.test(after), `lasso narrows results: "${before}" -> "${after}"`);
    await page.screenshot({ path: `${OUT}/demo-research.png` });
    await axe(page, 'research with lasso');
    await page.fill('#group-name', 'Old Town cluster');
    await page.click('#save-group button');
    await page.waitForTimeout(300);
    ok(await page.isVisible('td:has-text("Old Town cluster")'), 'group saved');
    await page.click('#results button.link >> nth=0');
    ok(await page.isVisible('text=Read only') && !(await page.isVisible('button:has-text("Add update")')), 'researcher opens case read-only');

    // Field operator: search, new person, validation, submit, nothing else
    await page.selectOption('#role', 'field_operator');
    await page.fill('#f-idval', '2014 0187654t');
    await page.click('button:has-text("Search")');
    ok(await page.isVisible('text=1 found'), 'field op exact PNC search (format-insensitive)');
    await page.click('button:has-text("New person")');
    await page.click('button:has-text("Submit")');
    await page.waitForTimeout(400);
    ok(await page.evaluate(() => document.activeElement.id) === 'f-ngiven', 'missing fields: focus on first');
    await page.fill('#f-ngiven', 'Test'); await page.fill('#f-nfamily', 'Person'); await page.fill('#f-ndob', '2000-02-02');
    await page.selectOption('#f-concern', 'Other'); await page.fill('#f-reason', 'Test'); await page.check('input[name=risk][value=No]');
    await page.click('button:has-text("Submit")');
    ok(await page.isVisible('text=Referral submitted') && (await page.$$('.nav-link')).length === 1, 'field op submits; no history views');
    await axe(page, 'field op done');

    // Mobile: nav collapses, no sideways scroll
    await page.setViewportSize({ width: 390, height: 800 });
    await page.selectOption('#role', 'supervisor');
    await page.waitForTimeout(300);
    ok(await page.$eval('.nav', (n) => n.classList.contains('is-collapsed')), 'mobile: nav collapses to Menu');
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'mobile: no sideways scroll');
    await page.screenshot({ path: `${OUT}/demo-mobile.png` });
    await page.selectOption('#role', 'researcher'); await page.waitForTimeout(400);
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'mobile research: no sideways scroll');
    ok(errs.length === 0, 'no JS errors ' + errs.join(' ; '));
    await page.close();
  }
  await browser.close();
  server.close();
})().catch((e) => { console.error(e); process.exitCode = 1; server.close(); });
