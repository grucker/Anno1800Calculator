// Shared helpers for the baseline comparison tests.
// Opens a copy of the calculator in headless Chromium with a given localStorage,
// serves the CDN libraries from node_modules and blocks all other network access.
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const PAGES = {
    baseline: path.join(ROOT, 'baseline', 'index.html'),
    current: path.join(ROOT, 'index.html'),
};

const LOCAL_LIBS = [
    [/jquery\.min\.js$/, 'node_modules/jquery/dist/jquery.min.js', 'application/javascript'],
    [/popper\.min\.js$/, 'node_modules/popper.js/dist/umd/popper.min.js', 'application/javascript'],
    [/bootstrap\.min\.js$/, 'node_modules/bootstrap/dist/js/bootstrap.min.js', 'application/javascript'],
    [/bootstrap\.min\.css$/, 'node_modules/bootstrap/dist/css/bootstrap.min.css', 'text/css'],
    [/font-awesome\.min\.css$/, 'node_modules/font-awesome/css/font-awesome.min.css', 'text/css'],
];

// Uses Playwright's own Chromium (install once with: npm run test:setup).
// Set CHROMIUM_PATH to use another Chromium binary instead.
async function launch() {
    const { chromium } = require('playwright');
    if (process.env.CHROMIUM_PATH)
        return await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] });
    try {
        return await chromium.launch();
    } catch (e) {
        console.error('Could not start Chromium. Install it once with: npm run test:setup\n');
        throw e;
    }
}

/**
 * Open one copy of the calculator.
 * @param browser playwright browser
 * @param {'baseline'|'current'} which
 * @param {Object<string,string>} storage localStorage content to start with
 */
async function openCalculator(browser, which, storage) {
    const context = await browser.newContext();
    await context.route('**/*', route => {
        const url = route.request().url();
        if (url.startsWith('file:'))
            return route.continue();
        for (const [re, file, type] of LOCAL_LIBS)
            if (re.test(url))
                return route.fulfill({ body: fs.readFileSync(path.join(ROOT, file)), contentType: type });
        return route.abort();
    });
    await context.addInitScript(s => {
        if (sessionStorage.getItem('__fixtureLoaded'))
            return;
        sessionStorage.setItem('__fixtureLoaded', '1');
        localStorage.clear();
        for (const k in s)
            localStorage.setItem(k, s[k]);
    }, storage || {});

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto('file://' + PAGES[which]);
    await page.waitForFunction(() => window.view && view.islands && view.template, null, { timeout: 60000 });
    await settle(page);
    return { context, page, errors };
}

/** wait until knockout's deferred updates have run */
async function settle(page) {
    await page.waitForTimeout(300);
    await page.evaluate(() => new Promise(r => setTimeout(r, 0)));
    await page.evaluate(() => { if (window.ko && ko.tasks) ko.tasks.runEarly(); });
    await page.waitForTimeout(300);
}

/** copy of the page's localStorage */
async function dumpStorage(page) {
    await page.waitForTimeout(50); // Storage.save() writes asynchronously
    return page.evaluate(() => {
        const r = {};
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            r[k] = localStorage.getItem(k);
        }
        return r;
    });
}

/**
 * Read the numbers the comparison is based on. Runs inside the page and works for
 * both the baseline (one producer per good, required building counts) and the
 * changed calculator (built instances, per-good supply and shortfall).
 */
function snapshotInPage(islandName) {
    const isl = view.islands().find(i => i.name() === islandName) || view.island();
    const r = { residents: {}, needs: {}, demand: {}, required: {}, supply: {}, workforce: {}, names: {} };
    const round = x => Math.round(x * 1e6) / 1e6;

    for (const l of isl.populationLevels) {
        r.residents[l.guid] = l.residents();
        r.names[l.guid] = l.name();
        for (const n of l.needs) {
            if (!n.product || !n.amount || !(n.product.factories))
                continue;
            r.needs[n.product.guid] = round((r.needs[n.product.guid] || 0) + n.amount());
        }
    }

    for (const p of isl.products) {
        r.names[p.guid] = p.name();
        const fs = p.factories;
        if (p.supply) {
            // changed calculator
            r.demand[p.guid] = round(p.demand());
            r.supply[p.guid] = round(p.supply());
            r.required[p.guid] = round(Math.max(0, p.shortfall()));
        } else {
            // baseline
            let demand = 0, required = 0, built = 0, ext = 0, extra = 0;
            for (const f of fs) {
                demand += f.totalDemands();
                required += f.outputAmount();
                built += f.existingBuildings() * f.boost() * f.tpmin * f.extraGoodFactor();
                ext += f.tradeList.outputAmount() + (f.contractList ? f.contractList.outputAmount() : 0);
                extra = Math.max(extra, f.extraGoodProductionAmount());
            }
            r.demand[p.guid] = round(demand);
            r.required[p.guid] = round(required);
            r.supply[p.guid] = round(built + ext + extra);
        }
    }

    for (const w of isl.workforce) {
        r.workforce[w.guid] = w.amount();
        r.names[w.guid] = w.name();
    }
    return r;
}

async function snapshot(page, islandName) {
    await settle(page);
    return page.evaluate(snapshotInPage, islandName);
}

module.exports = { ROOT, PAGES, launch, openCalculator, settle, dumpStorage, snapshot };
