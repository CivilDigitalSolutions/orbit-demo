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
  // A notice fading in or out is part-transparent, which axe reads as a contrast failure. Wait for
  // any that is mid-animation to finish arriving or go; one that is fully up is still checked.
  await page.waitForFunction(() => ![...document.querySelectorAll('.notice')].some((n) => !n.classList.contains('is-visible')), null, { timeout: 5000 }).catch(() => {});
  await page.addScriptTag({ content: axeSrc });
  const r = await page.evaluate(() => axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } }));
  ok(r.violations.length === 0, `axe ${label}: ${r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).slice(0, 2).join(',')).join(' | ') || 'clean'}`);
}
async function fillReferral(page) {
  await page.selectOption('#f-behaviour', 'approach');
  await page.fill('#f-fixation', 'ex m'); await page.keyboard.press('Enter');   // keyboard: first match
  await page.fill('#f-when', '2026-11-29');
  const names = await page.$$eval('section[aria-label="Content"] input[value=no], section[aria-label="Approach"] input[value=no]', (els) => [...new Set(els.map((e) => e.name))]);
  for (const n of names) await page.check(`input[name=${n}][value=no]`);
  await page.fill('#f-acount', '1'); await page.selectOption('#f-nature', 'concerning');
  await page.fill('#f-www', 'Town hall'); await page.fill('#f-summary', 'Test'); await page.check('input[name=mh][value=no]');
}
async function fillReview(page) {
  await page.check('#review-form input[name=concern][value=high]');
  await page.fill('#review-form #f-rationale', 'Escalating');
  for (const k of ['previous_communications', 'previous_approaches', 'same_focus']) await page.check(`#review-form input[name=${k}][value=no]`);
  await page.selectOption('#review-form #f-consultant', 'con');
  await page.check('#review-form input[name=deciders][value=cw]');
  await page.check('#review-form input[name=ctap][value=yes]');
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
    const waiting = '.section:has(h2:has-text("Waiting to be triaged"))';
    ok(await page.isVisible(`${waiting} button.link:has-text("REF-000233")`), 'the work file lists the referrals waiting to be triaged');
    ok((await page.textContent('h2:has-text("Waiting to be triaged")')).includes('(3)'), 'and counts them');
    ok(await page.$eval(`${waiting} tbody tr:first-child button.link`, (b) => b.textContent) === 'REF-000231', 'longest waiting first');

    // Triage: merge duplicate then accept -> reopen existing case
    await page.click('.nav-link:has-text("Referrals")');
    await page.click('button.link:has-text("REF-000231")');
    await page.click('button:has-text("Start triage")');
    await page.click('button:has-text("Same person")');
    ok(await page.isVisible('text=Turned up at an iconic site') && !(await page.isVisible('text=Mass mailing to multiple recipients')), 'referral shows the answers for its type (approach, not communication)');
    await page.click('button.button:has-text("Accept")');
    await page.waitForTimeout(400);
    ok(await page.isVisible('.notice:has-text("Missing fields")') && await page.isVisible('.notice li:has-text("Initial concern level")'), 'accept needs the review: concern level, consultant, decision makers');
    await axe(page, 'referral review with errors');
    await page.click('.notice-close');
    await fillReview(page);
    await page.click('button.button:has-text("Accept")');
    await page.waitForTimeout(300);
    ok(await page.isVisible('h1:has-text("CASE-000041")'), 'merge + accept adds to existing open case CASE-000041');

    // Accept referral for closed case -> reopened
    await page.click('.nav-link:has-text("Referrals")');
    await page.click('button.link:has-text("REF-000232")');
    await page.click('button:has-text("Start triage")');
    await fillReview(page);
    await page.click('button.button:has-text("Accept")');
    await page.waitForTimeout(300);
    ok(await page.isVisible('h1:has-text("CASE-000042")') && await page.isVisible('.meta >> text=Episode 2') && await page.isVisible('text=F10 · Mental'), 'closed case reopened as episode 2; previous closure report still shown');
    await page.screenshot({ path: `${OUT}/demo-case.png`, fullPage: true });
    await axe(page, 'case page');

    // Nominal record on the case
    await page.click('.nav-link:has-text("Cases")');
    await page.click('button.link:has-text("CASE-000041")');
    ok(await page.isVisible('text=943 476 5919'), 'nominal details: NHS number');
    await page.click('button[aria-label^="Enlarge photo"]');
    ok(await page.isVisible('dialog .photo-large img'), 'clicking the photo opens a larger view');
    await axe(page, 'photo enlarged');
    await page.keyboard.press('Escape');
    ok(!(await page.isVisible('dialog')), 'larger view closes with Escape');
    ok(await page.isVisible('text=Jay Ashworth · last used'), 'most recently used alias shown');
    await page.click('[data-ntab="aliases"]');
    ok((await page.$$('section[aria-label="Nominal record"] tbody tr')).length === 3, 'previous aliases browsable');
    await page.click('button.link:has-text("Jordan Ashe")');
    ok(await page.isVisible('dialog >> text=03 Dec 1991'), 'alias holds the same details as the nominal');
    await page.keyboard.press('Escape');
    // a value that is there but wrong keeps the dialog, and everything typed into it
    await page.click('section[aria-label="Nominal record"] .section-head .icon-button');
    await page.click('.menu-item:has-text("Add alias")');
    await page.fill('dialog #f-given', 'Jordie'); await page.fill('dialog #f-family', 'Ashworth');
    await page.fill('dialog #f-nhs', '943 476 5918');
    await page.click('dialog button[type=submit]'); await page.waitForTimeout(400);
    ok(await page.isVisible('dialog .field.is-invalid .field-error:has-text("Not a valid NHS number")'), 'an NHS number that fails the checksum is flagged on the field');
    ok(await page.inputValue('dialog #f-given') === 'Jordie', 'the dialog stays open with what was typed into it');
    await axe(page, 'dialog with a wrong value');
    await page.fill('dialog #f-nhs', '943 476 5919');
    await page.click('dialog button[type=submit]'); await page.waitForTimeout(300);
    ok((await page.$$('section[aria-label="Nominal record"] tbody tr')).length === 4, 'correcting the number adds the alias');
    await page.click('[data-ntab="identifiers"]');
    ok(await page.isVisible('td:has-text("@jash_91")') && await page.isVisible('td:has-text("Facebook")'), 'identifiers with social platform');
    await page.click('section[aria-label="Nominal record"] .section-head .icon-button');
    await page.click('.menu-item:has-text("Add identifier")');
    await page.selectOption('dialog #f-type', 'social_media'); await page.fill('dialog #f-value', '@jash_new');
    await page.click('dialog button[type=submit]'); await page.waitForTimeout(400);
    ok(await page.isVisible('dialog .field.is-invalid:has(#f-platform) .field-error:has-text("social media")'), 'a social media identifier with no platform is flagged on the platform');
    await page.selectOption('dialog #f-platform', 'Instagram');
    await page.click('dialog button[type=submit]'); await page.waitForTimeout(300);
    ok(await page.isVisible('td:has-text("@jash_new")') && await page.isVisible('td:has-text("Instagram")'), 'choosing a platform adds the identifier that was already typed');
    await page.click('[data-ntab="addresses"]');
    ok(await page.isVisible('th:has-text("Last known")'), 'addresses show last known date');
    await page.click('[data-ntab="policing"]');
    ok(await page.isVisible('td:has-text("VM-2024-118")'), 'policing records: yes/no + reference');
    await page.click('section[aria-label="Nominal record"] .section-head .icon-button');
    await page.click('.menu-item:has-text("Update policing records")');
    await page.check('dialog input[name=pi_pi4][value=yes]'); await page.fill('dialog #f-pr_pi4', 'FL-778');
    await page.click('dialog button[type=submit]'); await page.waitForTimeout(300);
    ok(await page.isVisible('td:has-text("FL-778")'), 'policing record updated');
    await page.click('[data-ntab="history"]');
    ok(await page.isVisible('text=Pushed a security officer'), 'history of: free-text detail');
    await axe(page, 'nominal record');

    // ⋯ menu + add action validation
    await page.click('.page-actions .icon-button');
    await page.click('.menu-item:has-text("Add action")');
    await page.click('dialog button[type=submit]');
    await page.waitForTimeout(400);
    ok(await page.isVisible('dialog .notice:has-text("Missing fields")'), 'dialog validation shows missing-fields notice');
    await page.screenshot({ path: `${OUT}/demo-validation.png` });
    await axe(page, 'dialog with errors');
    await page.fill('dialog #f-title', 'Call sister');
    await page.fill('dialog #f-due', new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10));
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
    await page.click('#save-group button');
    await page.waitForTimeout(400);
    ok(await page.isVisible('.notice:has-text("Missing fields")') && await page.isVisible('#save-group .field.is-invalid'), 'saving a group with no name is flagged on the name');
    ok((await page.textContent('#save-group .field-error')) === 'Required', 'a missing field reads Required under it');
    ok(await page.evaluate(() => document.activeElement.id) === 'group-name', 'and focus moves to it');
    await page.fill('#group-name', 'Old Town cluster');
    await page.click('#save-group button');
    await page.waitForTimeout(300);
    ok(await page.isVisible('td:has-text("Old Town cluster")'), 'group saved');
    await page.click('#results button.link >> nth=0');
    ok(await page.isVisible('text=Read only') && !(await page.isVisible('button:has-text("Add update")')), 'researcher opens case read-only');

    // Field operator: search, new person, validation, submit, nothing else
    await page.selectOption('#role', 'field_operator');
    await page.waitForTimeout(200);
    await page.click('button:has-text("Search")');
    await page.waitForTimeout(400);
    ok(await page.isVisible('.notice:has-text("Enter at least one detail")'), 'searching with nothing filled in says so, and the message stays');
    ok(await page.evaluate(() => document.activeElement.id) === 'f-idval', 'and focus moves into the form');
    await page.click('.notice-close');
    await page.fill('#f-idval', '2014 0187654t');
    await page.click('button:has-text("Search")');
    ok(await page.isVisible('text=1 found'), 'field op exact PNC search (format-insensitive)');
    await page.fill('#f-idval', '943 476 5919'); await page.click('button:has-text("Search")');
    ok(await page.isVisible('text=1 found'), 'field op search by NHS number');
    await page.click('button:has-text("New person")');
    await page.click('button:has-text("Submit")');
    await page.waitForTimeout(400);
    ok(await page.evaluate(() => document.activeElement.id) === 'f-ngiven', 'missing fields: focus on first');
    await page.fill('#f-ngiven', 'Test'); await page.fill('#f-nfamily', 'Person'); await page.fill('#f-ndob', '2000-02-02');
    ok(!(await page.isVisible('section[aria-label="Approach"]')) && !(await page.isVisible('section[aria-label="Communication"]')), 'sections wait for the type of behaviour');
    await page.click('button:has-text("Submit")'); await page.waitForTimeout(300);
    ok(await page.isVisible('.notice li:has-text("Object of fixation")'), 'object of fixation is required');
    await page.click('.notice-close');
    await page.selectOption('#f-behaviour', 'approach');
    ok(await page.isVisible('section[aria-label="Approach"]') && !(await page.isVisible('section[aria-label="Communication"]')), 'approach shows approach questions only');
    ok((await page.$$('#f-behaviour option')).length === 5, 'four types of inappropriate behaviour');
    await page.fill('#f-fixation', 'r');
    const shown = await page.$$eval('#lb-fixation [role=option]', (els) => els.map((e) => e.textContent.trim()));
    ok(shown.includes('Royal') && shown.includes('Local councillor') && !shown.includes('MP') && !shown.some((t) => t.startsWith('Mayor')), `object of fixation is searchable, active items only: ${shown.join(', ')}`);
    await page.click('#lb-fixation [role=option]:has-text("Royal")');
    ok((await page.$$('input[type=hidden][name=fixation]')).length === 1 && await page.isVisible('.combo-chosen li:has-text("Royal")'), 'choosing adds it to the selected list');
    await page.click('button[aria-label="Remove Royal"]');
    ok((await page.$$('input[type=hidden][name=fixation]')).length === 0, 'selected items can be removed');
    ok(!(await page.isVisible('legend:text-is("Principal")')), 'one list: object of fixation');
    await page.fill('#f-fixation', 'pol');
    await axe(page, 'field op referral form (search open)');
    await page.keyboard.press('Escape');
    await fillReferral(page);
    ok(await page.isVisible('.combo-chosen li:has-text("Ex MP")'), 'keyboard selection works');
    await page.fill('#f-when', new Date(Date.now() + 864e5).toISOString().slice(0, 10));
    await page.click('button:has-text("Submit")');
    await page.waitForTimeout(400);
    ok(await page.isVisible('.notice:has-text("Check these fields")') && await page.isVisible('.field.is-invalid .field-error:has-text("cannot be after")'), 'an incident date after the date of referral is flagged on the field');
    ok(await page.evaluate(() => document.activeElement.id) === 'f-when', 'focus moves to the date that is wrong');
    ok(!(await page.isVisible('text=Referral submitted')), 'nothing is submitted while the date is wrong');
    await axe(page, 'field op referral form (date conflict)');
    await page.fill('#f-when', '2026-11-29');
    await page.waitForTimeout(300);
    ok(!(await page.isVisible('.field.is-invalid')) && !(await page.isVisible('.notice:has-text("Check these fields")')), 'correcting the date clears the error and the notice');
    await page.click('button:has-text("Submit")');
    ok(await page.isVisible('text=Referral submitted') && (await page.$$('.nav-link')).length === 1, 'field op submits; no history views');
    await axe(page, 'field op done');

    // Case worker: creates a referral on desktop
    await page.selectOption('#role', 'case_worker');
    await page.click('.nav-link:has-text("Referrals")');
    await page.click('.page-actions button:has-text("New referral")');
    await page.fill('#f-family', 'Hassan'); await page.click('button:has-text("Search")');
    await page.click('.result button:has-text("Select")');
    await fillReferral(page);
    await page.click('button:has-text("Submit")'); await page.waitForTimeout(300);
    ok(await page.isVisible('h1:has-text("REF-")') && await page.isVisible('.meta >> text=Desktop') && await page.isVisible('.meta >> text=From Jo Smith'), 'case worker submits a referral and lands on it');
    ok(await page.isVisible('button:has-text("Start triage")'), 'their referral goes into triage like any other');
    const mine = (await page.textContent('h1')).match(/REF-\d+/)[0];
    await page.click('.nav-link:has-text("Work file")');
    ok(await page.isVisible(`${waiting} button.link:has-text("${mine}")`), 'a referral waits in the work file queue until someone picks it up');
    await page.click(`${waiting} button.link:has-text("${mine}")`);
    await page.click('button:has-text("Start triage")');
    await page.click('.nav-link:has-text("Work file")');
    ok(await page.isVisible(`.section:has(h2:has-text("In triage")) button.link:has-text("${mine}")`)
      && !(await page.isVisible(`${waiting} button.link:has-text("${mine}")`)), 'starting triage moves it out of the queue and into your own list');
    await page.click('.nav-link:has-text("Cases")'); await page.click('button.link:has-text("CASE-000043")');
    await page.click('.page-actions .icon-button'); await page.click('.menu:not([hidden]) .menu-item:has-text("New referral")');
    ok(await page.isVisible('.form-col >> text=Tyler Brennan') && await page.isVisible('#f-behaviour'), 'new referral from a case starts with that person');

    // Org admin: managed lists
    await page.selectOption('#role', 'org_admin');
    ok(await page.isVisible('h1:has-text("Lists")'), 'org admin manages lists');
    await page.click('.page-actions button:has-text("Add")'); await page.fill('dialog #f-label', 'Mayor of Northbridge');
    await page.click('dialog button[type=submit]'); await page.waitForTimeout(300);
    ok(await page.isVisible('td:has-text("Mayor of Northbridge")'), 'object of fixation added');
    await page.click('.page-actions button:has-text("Add")'); await page.fill('dialog #f-label', 'Mayor of Northbridge');
    await page.click('dialog button[type=submit]'); await page.waitForTimeout(400);
    ok(await page.isVisible('dialog .field.is-invalid .field-error:has-text("Already in the list")'), 'a name already in the list is flagged on the field');
    await page.fill('dialog #f-label', 'Mayor of Eastgate');
    await page.click('dialog button[type=submit]'); await page.waitForTimeout(300);
    ok(await page.isVisible('td:has-text("Mayor of Eastgate")'), 'changing the name adds it');
    ok(!(await page.isVisible('.segmented button:has-text("Principals")')) && (await page.$$('tbody tr:has-text("Police") .icon-button')).length === 1, 'defaults are editable like any item; no principal list');
    await page.click('tbody tr:has-text("Police") .icon-button'); await page.click('.menu:not([hidden]) .menu-item:has-text("Rename")');
    await page.fill('dialog #f-label', 'Police officers'); await page.click('dialog button[type=submit]'); await page.waitForTimeout(300);
    ok(await page.isVisible('td:has-text("Police officers")'), 'default item renamed');
    await page.click('tbody tr:has-text("Judiciary") .icon-button'); await page.click('.menu:not([hidden]) .menu-item:has-text("Retire")');
    ok(await page.isVisible('tr:has-text("Judiciary") >> text=Retired'), 'items are retired, not deleted');
    await axe(page, 'lists');

    // Mobile: nav collapses, no sideways scroll
    await page.setViewportSize({ width: 390, height: 800 });
    await page.selectOption('#role', 'supervisor');
    await page.waitForTimeout(300);
    ok(await page.$eval('.nav', (n) => n.classList.contains('is-collapsed')), 'mobile: nav collapses to Menu');
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'mobile: no sideways scroll');
    await page.screenshot({ path: `${OUT}/demo-mobile.png` });
    await page.selectOption('#role', 'researcher'); await page.waitForTimeout(400);
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'mobile research: no sideways scroll');
    await page.selectOption('#role', 'case_worker'); await page.waitForTimeout(200);
    await page.click('.nav .icon-button'); await page.click('.menu-item:has-text("Referrals")');
    await page.click('button.link:has-text("REF-000233")'); await page.click('button:has-text("Start triage")');
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'mobile referral review: no sideways scroll');
    await page.screenshot({ path: `${OUT}/demo-mobile-review.png`, fullPage: true });
    await page.click('.nav .icon-button'); await page.click('.menu-item:has-text("Cases")');
    await page.click('button.link:has-text("CASE-000041")');
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'mobile nominal record: no sideways scroll');
    await page.screenshot({ path: `${OUT}/demo-mobile-nominal.png` });
    ok(errs.length === 0, 'no JS errors ' + errs.join(' ; '));
    await page.close();
  }
  await browser.close();
  server.close();
})().catch((e) => { console.error(e); process.exitCode = 1; server.close(); });
