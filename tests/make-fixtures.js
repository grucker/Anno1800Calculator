// Generates the test islands in tests/fixtures/ by driving the frozen baseline copy.
// The saved files are plain localStorage dumps in the format v11.1 writes, so they
// also exercise the migration of old saves in the changed calculator.
//
// Run with: node tests/make-fixtures.js
const fs = require('fs');
const path = require('path');
const lib = require('./lib.js');

const OUT = path.join(__dirname, 'fixtures');
const ISLAND = 'Test';
const OLD_WORLD = 180023;

const L = { farmers: 15000000, workers: 15000001, artisans: 15000002, engineers: 15000003, investors: 15000004 };

// functions below run inside the page
function pageSetup(args) {
    for (const d of view.dlcs) d.checked(true);
    view.settings.utilizeExistingFactories.checked(!!args.utilizeExisting);
    view.settings.missingBuildingsHighlight.checked(true);
    const session = view.assetsMap.get(args.session);
    view.islandManager.create(args.island, session);
    const isl = view.islands().find(i => i.name() === args.island);
    view.island(isl);
    for (const g in args.levels)
        isl.assetsMap.get(parseInt(g)).existingBuildings(args.levels[g]);
    for (const g in (args.residences || {}))
        isl.assetsMap.get(parseInt(g)).existingBuildings(args.residences[g]);
}

function pageBuildToRequired(island) {
    const isl = view.islands().find(i => i.name() === island);
    let changed = false;
    for (const f of isl.factories) {
        if (!f.available() || (f.region && isl.region && f.region !== isl.region))
            continue;
        const need = Math.ceil(f.buildings() - ACCURACY);
        if (need > f.existingBuildings()) {
            f.existingBuildings(need);
            changed = true;
        }
    }
    return changed;
}

async function buildToRequired(page) {
    for (let i = 0; i < 30; i++) {
        await lib.settle(page);
        if (!await page.evaluate(pageBuildToRequired, ISLAND))
            return;
    }
    throw new Error('buildToRequired did not converge');
}

async function make(browser, name, description, setupArgs, extra) {
    const { page, errors, context } = await lib.openCalculator(browser, 'baseline', { versionCalculator: 'v11.1' });
    await page.evaluate(pageSetup, Object.assign({ island: ISLAND, session: OLD_WORLD }, setupArgs));
    await lib.settle(page);
    let fixture = { description, island: ISLAND };
    if (extra)
        fixture = Object.assign(fixture, await extra(page) || {});
    await lib.settle(page);
    const storage = await lib.dumpStorage(page);
    delete storage.collapsibleStates;
    fixture.localStorage = storage;
    if (errors.length)
        throw new Error(name + ': ' + errors.join('\n'));
    fs.writeFileSync(path.join(OUT, name + '.json'), JSON.stringify(fixture, null, 1));
    await context.close();
    console.log('wrote', name);
    return fixture;
}

const allTiers = { [L.farmers]: 120, [L.workers]: 150, [L.artisans]: 120, [L.engineers]: 100, [L.investors]: 60 };
// a few skyscrapers (second residence of engineers / investors)
const skyscrapers = { 100391: 10, 100392: 5 };

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await lib.launch();

    // check the skyscraper guids
    {
        const { page, context } = await lib.openCalculator(browser, 'baseline', {});
        const sky = await page.evaluate(() => view.island().populationLevels.filter(l => l.skyscraperLevels).map(l => [l.guid, l.skyscraperLevels.map(s => s.guid)]));
        console.log('skyscraper levels', JSON.stringify(sky));
        skyscrapers[sky[0][1][1]] = 10; skyscrapers[sky[1][1][1]] = 5;
        for (const k of Object.keys(skyscrapers)) if (![sky[0][1][1], sky[1][1][1]].includes(parseInt(k))) delete skyscrapers[k];
        await context.close();
    }

    await make(browser, '1-farmers-workers', 'Farmers and workers only, nothing built',
        { levels: { [L.farmers]: 100, [L.workers]: 80 } });

    await make(browser, '2-old-world-all-tiers', 'Every Old World tier, nothing built',
        { levels: allTiers, residences: skyscrapers });

    await make(browser, '3-old-world-built', 'Every Old World tier, everything built to the rounded-up required count',
        { levels: allTiers, residences: skyscrapers, utilizeExisting: true },
        page => buildToRequired(page));

    await make(browser, '4-coal-and-charcoal', 'Coal mines and charcoal kilns built on one island (engineers need coal via steel)',
        { levels: allTiers, residences: skyscrapers, utilizeExisting: true },
        async page => {
            await page.evaluate(island => {
                const isl = view.islands().find(i => i.name() === island);
                isl.assetsMap.get(1010298).existingBuildings(6); // charcoal kiln
                isl.assetsMap.get(1010304).existingBuildings(2); // coal mine
            }, ISLAND);
        });

    await make(browser, '5-extra-bakeries', 'Farmers and workers with more bakeries built than bread demand needs',
        { levels: { [L.farmers]: 100, [L.workers]: 80 }, utilizeExisting: true },
        async page => {
            await page.evaluate(island => {
                const isl = view.islands().find(i => i.name() === island);
                const bakery = isl.assetsMap.get(1010291);
                bakery.existingBuildings(Math.ceil(bakery.buildings()) + 3);
            }, ISLAND);
        });

    await make(browser, '6-rum-coffee-old-world', 'Artisans and engineers on an Old World island: rum and coffee come from the New World',
        { levels: { [L.farmers]: 50, [L.workers]: 50, [L.artisans]: 80, [L.engineers]: 60 } });

    await make(browser, '7-items-modules-buffs', 'Everything built, with modules, a palace buff, and items equipped',
        { levels: allTiers, residences: skyscrapers, utilizeExisting: true },
        async page => {
            const picked = await page.evaluate(island => {
                const isl = view.islands().find(i => i.name() === island);
                const picked = [];
                let modules = 0;
                for (const f of isl.factories) {
                    if (f.module && f.module.available() && modules < 3 && (!f.region || f.region === isl.region)) {
                        f.moduleChecked(true); modules++; picked.push('module ' + f.name());
                    }
                }
                const palace = isl.factories.find(f => f.palaceBuff && !f.setBuff && (!f.region || f.region === isl.region));
                if (palace) { palace.palaceBuffChecked(true); picked.push('palace ' + palace.name()); }
                const repl = isl.items.find(i => i.replacements && i.factories.some(f => f.region === isl.region && !f.isAbstract));
                if (repl) { repl.equipments.filter(e => e.factory.region === isl.region)[0].checked(true); picked.push('replace ' + repl.name()); }
                const extra = isl.items.find(i => i.additionalOutputs && !i.replacements && i.factories.some(f => f.region === isl.region));
                if (extra) { extra.equipments.filter(e => e.factory.region === isl.region)[0].checked(true); picked.push('extra ' + extra.name()); }
                const wf = isl.factories.find(f => f.workforceDemand && f.region === isl.region && f.existingBuildings() === 0 && f.available());
                for (const f of isl.factories.filter(f => f.workforceDemand && f.region === isl.region).slice(0, 2)) {
                    f.workforceDemand.percentBoost(150); picked.push('workforce 150% ' + f.name());
                }
                const pb = isl.factories.filter(f => f.region === isl.region && f.available()).slice(3, 6);
                for (const f of pb) { f.percentBoost(140); picked.push('140% ' + f.name()); }
                return picked;
            }, ISLAND);
            await buildToRequired(page);
            return { notes: picked };
        });

    // late game island where buildings come from the UXEnhancer import
    {
        const built = JSON.parse(fs.readFileSync(path.join(OUT, '3-old-world-built.json'))).localStorage;
        const islandStore = JSON.parse(built[ISLAND]);
        const payload = { islandName: ISLAND };
        let i = 0;
        for (const k in islandStore) {
            const m = /^(\d+)\.existingBuildings$/.exec(k);
            if (!m || !parseInt(islandStore[k]))
                continue;
            payload[m[1]] = { existingBuildings: parseInt(islandStore[k]), percentBoost: (i++ % 3 === 0) ? 125 : 100 };
        }
        await make(browser, '8-uxenhancer-import', 'Late-game island whose buildings and productivity come from a UXEnhancer import',
            { levels: allTiers, residences: skyscrapers, utilizeExisting: true },
            async () => ({ uxImport: payload }));
    }

    await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
