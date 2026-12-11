// Checks of the new behaviour that the baseline cannot show: several instances per type,
// mixed producers, per-instance modules and items, the picker, and saving all of it.
//
// Run with: node tests/scenarios.js   (part of npm test)
const fs = require('fs');
const path = require('path');
const lib = require('./lib.js');

const fixture = name => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name + '.json')));

let failures = 0;
function check(label, ok, detail) {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail == null ? '' : '  (' + detail + ')'}`);
    if (!ok)
        failures++;
}
const near = (a, b) => Math.abs(a - b) < 1e-6;

// helpers defined inside the page
const HELPERS = () => {
    window.T = {
        isl: () => view.islands().find(i => i.name() === 'Test'),
        get: guid => T.isl().assetsMap.get(guid),
    };
};

const G = {
    bakery: 1010291, bread: 1010213, flour: 1010235,
    charcoalKiln: 1010298, coalMine: 1010304, coal: 1010226, wood: 120008,
    grainFarm: 1010262, grain: 1010192,
};

(async () => {
    const browser = await lib.launch();

    // --- farmers and workers island
    {
        const { page, errors, context } = await lib.openCalculator(browser, 'current', fixture('1-farmers-workers').localStorage);
        await page.evaluate(HELPERS);

        // two bakery instances with different productivity
        await page.evaluate(G => {
            const bakery = T.get(G.bakery);
            bakery.addInstance({ existingBuildings: 2, percentBoost: 100 });
            bakery.addInstance({ existingBuildings: 1, percentBoost: 200 });
        }, G);
        await lib.settle(page);
        let r2;
        let r = await page.evaluate(G => {
            const bakery = T.get(G.bakery), bread = T.get(G.bread), flour = T.get(G.flour);
            return { tpmin: bakery.tpmin, supply: bread.supply(), demand: bread.demand(), shortfall: bread.shortfall(), flourDemand: flour.demand(), built: bakery.existingBuildings(), workforce: bakery.workforceDemand.amount(), perBuilding: bakery.workforceMaintenance.config.Amount };
        }, G);
        check('two instances of one type add up (2 x 100% + 1 x 200%)', near(r.supply, 4 * r.tpmin), `supply ${r.supply}, tpmin ${r.tpmin}`);
        check('shortfall of bread = demand - supply, negative when overbuilt', near(r.shortfall, r.demand - r.supply), JSON.stringify(r));
        check('built bakeries drive flour demand', near(r.flourDemand, 4 * r.tpmin), `flour demand ${r.flourDemand}`);
        check('type built count is the sum over instances', r.built === 3, r.built);
        r2 = await page.evaluate(G => {
            const entry = T.isl().overProduction().find(x => x.product === T.get(G.bread));
            return { listed: entry ? entry.amount : null, required: T.isl().requiredResources().some(x => x.product === T.get(G.bread)) };
        }, G);
        r2.click = await page.evaluate(async G => {
            const bakery = T.get(G.bakery);
            const before = bakery.instances().length;
            const idx = T.isl().overProduction().findIndex(x => x.product === T.get(G.bread));
            const tile = document.querySelectorAll('.ui-overproduction-resource')[idx];
            tile.click();
            await new Promise(r => setTimeout(r, 50));
            const added = bakery.instances()[bakery.instances().length - 1];
            return { before, after: bakery.instances().length, built: added.existingBuildings(), dialogOpen: $('#factory-config-dialog').hasClass('show') };
        }, G);
        check('clicking an Over Production tile adds a 0-built entry of its producer, no popup',
            r2.click.after === r2.click.before + 1 && r2.click.built === 0 && !r2.click.dialogOpen, JSON.stringify(r2.click));
        r2.req = await page.evaluate(async G => {
            const flour = T.get(G.flour);
            const entry = T.isl().requiredResources().find(x => x.product === flour);
            const f = entry.buildFactory;
            const before = f.instances().length;
            const idx = T.isl().requiredResources().indexOf(entry);
            const tile = document.querySelectorAll('.ui-required-resource:not(.ui-overproduction-resource)')[idx];
            tile.click();
            await new Promise(r => setTimeout(r, 50));
            const out = { name: f.name(), before, after: f.instances().length, built: f.instances()[f.instances().length - 1].existingBuildings(), dialogOpen: $('#factory-config-dialog').hasClass('show') };
            f.removeInstance(f.instances()[f.instances().length - 1]);
            return out;
        }, G);
        check('clicking a Required Resources tile adds a 0-built entry of its producer, no popup',
            r2.req.after === r2.req.before + 1 && r2.req.built === 0 && !r2.req.dialogOpen, JSON.stringify(r2.req));
        await page.evaluate(G => { const b = T.get(G.bakery); b.removeInstance(b.instances()[b.instances().length - 1]); }, G);
        check('Over Production lists the bread surplus (supply - demand)', r2.listed != null && near(r2.listed, r.supply - r.demand) && !r2.required, JSON.stringify(r2));
        check('workforce counts built buildings of all instances', near(r.workforce, 3 * r.perBuilding), JSON.stringify(r));

        // chain depth shading: flour only feeds bakeries (1 level down), grain feeds the mills (2 down),
        // goods residents need directly stay unshaded
        r2.depth = await page.evaluate(G => {
            const list = T.isl().requiredResources();
            const depthOf = guid => { const e = list.find(x => x.product === T.get(guid)); return e ? e.depth : null; };
            const tiles = Array.from(document.querySelectorAll('.ui-required-resource:not(.ui-overproduction-resource)'));
            const flourIdx = list.findIndex(x => x.product === T.get(G.flour));
            return {
                flour: depthOf(G.flour), grain: depthOf(G.grain),
                flourTile: flourIdx >= 0 ? tiles[flourIdx].className : null,
                needDepths: list.filter(x => x.product.factories.some(f => f.demands().some(d => d.amount() > 1e-6 && !d.consumer))).map(x => x.depth),
            };
        }, G);
        check('flour is shaded one level down, grain two levels down',
            r2.depth.flour === 1 && (r2.depth.grain === null || r2.depth.grain === 2) && /chain-depth-1/.test(r2.depth.flourTile), JSON.stringify(r2.depth));
        check('goods residents need directly are not shaded', r2.depth.needDepths.every(d => d === 0), JSON.stringify(r2.depth));
        // exporting some flour to another island must not hide that bakeries use it
        await page.evaluate(G => {
            view.islandManager.create('Export target', view.assetsMap.get(180023));
            const other = view.islands().find(i => i.name() === 'Export target');
            const list = T.get(G.flour).factories.find(f => f.canBeBuiltOnIsland).tradeList;
            list.selectedIsland(other); list.export(true); list.newAmount(0.2); list.create();
        }, G);
        await lib.settle(page);
        r2.exportDepth = await page.evaluate(G => {
            const e = T.isl().requiredResources().find(x => x.product === T.get(G.flour));
            const f = T.get(G.flour).factories.find(f => f.canBeBuiltOnIsland);
            const out = { depth: e ? e.depth : null, exported: f.tradeList.inputAmount() };
            for (const r of f.tradeList.routes().slice()) view.tradeManager.remove(r);
            return out;
        }, G);
        check('a good exported by trade route and used by buildings is still shaded', r2.exportDepth.depth === 1 && r2.exportDepth.exported > 0.1, JSON.stringify(r2.exportDepth));

        // items: no entry -> default inputs; an entry with an item -> the Required list follows that entry
        r2.items = await page.evaluate(async () => {
            const isl = T.isl();
            const settle = () => new Promise(r => setTimeout(r, 300));
            const STEEL = 1010219, IRON = 1010227, SEWING_FACTORY = 1010284;
            isl.populationLevels.find(l => l.guid === 15000002).residence.existingBuildings(20); // artisans need sewing machines
            const f = T.get(SEWING_FACTORY);
            const dario = f.items.find(e => e.item.guid === 191424);
            const inputs = () => { const m = f.getInputAmounts(); return { steel: m.get(STEEL) || 0, iron: m.get(IRON) || 0 }; };
            await settle();
            const out = { none: inputs() };
            dario.defaultChecked(true);
            await settle();
            out.typeDefaultNoEntry = inputs();
            dario.defaultChecked(false);
            const inst = f.addInstance({ existingBuildings: 0 });
            inst.itemChecked(dario)(true);
            await settle();
            out.entryWithItem = inputs();
            f.removeInstance(inst);
            isl.populationLevels.find(l => l.guid === 15000002).residence.existingBuildings(0);
            await settle();
            return out;
        });
        check('no sewing machine entry: Required uses default inputs (steel), even with the type-level item ticked',
            r2.items.none.steel > 0.1 && r2.items.none.iron === 0 && r2.items.typeDefaultNoEntry.steel > 0.1 && r2.items.typeDefaultNoEntry.iron === 0, JSON.stringify(r2.items));
        check('a 0-built entry with Dario: Required follows its items (iron ore instead of steel)',
            r2.items.entryWithItem.steel === 0 && r2.items.entryWithItem.iron > 0.1, JSON.stringify(r2.items));

        // per-instance module on grain farms
        r = await page.evaluate(G => {
            const farm = T.get(G.grainFarm);
            const a = farm.addInstance({ existingBuildings: 4 });
            const b = farm.addInstance({ existingBuildings: 2 });
            if (!farm.module)
                return { skip: true };
            a.moduleChecked(true);
            return { skip: false };
        }, G);
        await lib.settle(page);
        if (!r.skip) {
            r = await page.evaluate(G => {
                const farm = T.get(G.grainFarm);
                const [a, b] = farm.instances();
                return {
                    aBoost: a.percentBoost(), bBoost: b.percentBoost(), upgrade: farm.module.productivityUpgrade,
                    moduleDemand: farm.moduleDemand.amount(), moduleRate: farm.module.tpmin,
                    typeChecked: farm.moduleChecked(),
                    aOutput: a.outputAmount(), aExpected: 4 * a.boost() * farm.tpmin * a.extraGoodFactor(),
                };
            }, G);
            check('module on one instance raises only that instance\'s productivity', r.aBoost === 100 + r.upgrade && r.bBoost === 100, JSON.stringify(r));
            check('module input comes only from the instance with the module', near(r.moduleDemand, 4 * r.moduleRate), JSON.stringify(r));
            check('type-level module reads unchecked when only some instances have it', r.typeChecked === false);
            check('instance output uses its own extra good factor', near(r.aOutput, r.aExpected), JSON.stringify(r));

            r = await page.evaluate(G => {
                const farm = T.get(G.grainFarm);
                farm.moduleChecked(true); // type level: all instances, and the default for new ones
                const c = farm.addInstance({});
                return { all: farm.instances().every(i => i.moduleChecked()), newOne: c.moduleChecked() };
            }, G);
            check('type-level module applies to all instances and to new ones', r.all && r.newOne, JSON.stringify(r));
        }

        // per-instance item with extra goods
        let itemFactory = null;
        r = await page.evaluate(() => {
            const isl = T.isl();
            const item = isl.extraGoodItems.find(i => i.equipments.some(e => e.factory.region === isl.region && e.factory.available() && e.factory.canBeBuiltOnIsland && !e.extraGoods.some(x => x.product === e.factory.product)));
            if (!item)
                return { skip: true };
            const eq = item.equipments.find(e => e.factory.region === isl.region && e.factory.canBeBuiltOnIsland);
            const f = eq.factory;
            const a = f.addInstance({ existingBuildings: 3 });
            const b = f.addInstance({ existingBuildings: 5 });
            a.itemChecked(eq)(true);
            window.__item = { eq, a, b };
            return { skip: false, name: item.name(), factory: f.name(), guid: f.guid };
        });
        await lib.settle(page);
        if (!r.skip) {
            itemFactory = r.guid;
            const r2 = await page.evaluate(() => {
                const { eq, a } = window.__item;
                const e = eq.extraGoods[0];
                return { amount: e.amount(), expected: e.Amount * a.inputAmount() / e.additionalOutputCycle, typeChecked: eq.checked() };
            });
            check(`item on one instance gives extra goods from that instance only (${r.name} on ${r.factory})`, near(r2.amount, r2.expected), JSON.stringify(r2));
            check('item reads unchecked for the type when only one instance has it', r2.typeChecked === false);
        }

        // picker adds an instance; remove takes it away again
        r = await page.evaluate(G => {
            const isl = T.isl();
            const cat = isl.categories.find(c => c.buildableFactories().includes(T.get(G.bakery)));
            cat.selectedFactory(T.get(G.bakery));
            const before = T.get(G.bakery).instances().length;
            cat.addSelectedFactory();
            const after = T.get(G.bakery).instances().length;
            const added = T.get(G.bakery).instances()[after - 1];
            added.existingBuildings(7);
            return { before, after };
        }, G);
        check('picker "+" adds an instance of the chosen type', r.after === r.before + 1, JSON.stringify(r));
        await lib.settle(page);

        // settings dialog target follows the clicked instance
        r = await page.evaluate(G => {
            const bakery = T.get(G.bakery);
            const inst = bakery.instances()[1];
            view.selectedInstance(inst);
            view.selectedFactory(bakery);
            const t1 = view.settingsTarget() === inst;
            view.selectedFactory(T.get(G.grainFarm));
            const t2 = view.settingsTarget() === T.get(G.grainFarm) && view.selectedInstance() === null;
            return { t1, t2 };
        }, G);
        check('settings dialog acts on the clicked instance, and on the type otherwise', r.t1 && r.t2, JSON.stringify(r));

        // Remove button in the settings dialog removes that entry only
        r = await page.evaluate(G => {
            const bakery = T.get(G.bakery);
            const inst = bakery.addInstance({ existingBuildings: 9 });
            view.selectedInstance(inst);
            view.selectedFactory(bakery);
            return { count: bakery.instances().length, built: bakery.existingBuildings() };
        }, G);
        await lib.settle(page);
        const shown = await page.evaluate(() => $('#factory-config-remove-instance').css('display') !== 'none');
        await page.evaluate(() => $('#factory-config-remove-instance').click());
        await lib.settle(page);
        const afterRemove = await page.evaluate(G => ({ count: T.get(G.bakery).instances().length, built: T.get(G.bakery).existingBuildings(), selected: view.selectedInstance() }), G);
        check('settings dialog Remove button shows for an entry and removes only that entry',
            shown && afterRemove.count === r.count - 1 && afterRemove.built === r.built - 9 && afterRemove.selected === null, JSON.stringify({ shown, r, afterRemove }));
        await page.evaluate(G => { view.selectedFactory(T.get(G.bakery)); }, G);
        await lib.settle(page);
        const hidden = await page.evaluate(() => $('#factory-config-remove-instance').css('display') === 'none');
        check('Remove button is hidden when the dialog shows the whole type', hidden);

        // save and reload keeps every instance with its settings
        const serializeIn = ([G, itemFactory]) => {
            const f = [T.get(G.bakery), T.get(G.grainFarm)];
            if (itemFactory) f.push(T.get(itemFactory));
            return JSON.stringify(f.map(x => x.serializeInstances()));
        };
        const before = await page.evaluate(serializeIn, [G, itemFactory]);
        const saved = await lib.dumpStorage(page);
        check('no page errors', errors.length === 0, errors.join('\n'));
        await context.close();

        const re = await lib.openCalculator(browser, 'current', saved);
        await re.page.evaluate(HELPERS);
        const after = await re.page.evaluate(serializeIn, [G, itemFactory]);
        check('instances, productivity, modules and items survive save and reload', after === before, `before ${before}\nafter  ${after}`);
        check('no page errors after reload', re.errors.length === 0, re.errors.join('\n'));
        await re.context.close();
    }

    // --- UXEnhancer import goes to one imported instance per type
    {
        const { page, errors, context } = await lib.openCalculator(browser, 'current', fixture('1-farmers-workers').localStorage);
        await page.evaluate(HELPERS);
        const r = await page.evaluate(async G => {
            const bakery = T.get(G.bakery);
            const own = bakery.addInstance({ existingBuildings: 2, percentBoost: 150 });
            const run = async payload => {
                window.fetch = async () => ({ json: async () => payload });
                await window.reader.handleResponse();
            };
            await run({ islandName: 'Test', [G.bakery]: { existingBuildings: 5, percentBoost: 120 } });
            const first = bakery.instances().map(i => i.serialize());
            await run({ islandName: 'Test', [G.bakery]: { existingBuildings: 6, percentBoost: 110 } });
            const second = bakery.instances().map(i => i.serialize());
            return { first, second, own: own.serialize() };
        }, G);
        const imp = r.second.filter(i => i.imported);
        check('import creates one imported instance and leaves the hand-made one alone',
            r.first.length === 2 && r.own.existingBuildings === 2 && r.own.percentBoost === 150, JSON.stringify(r));
        check('a second import updates the same imported instance', r.second.length === 2 && imp.length === 1 && imp[0].existingBuildings === 6 && imp[0].percentBoost === 110, JSON.stringify(r.second));
        check('no page errors', errors.length === 0, errors.join('\n'));
        await context.close();
    }

    // --- All Islands view: combined totals, trade routes between islands cancel out, no building sections
    {
        const { page, errors, context } = await lib.openCalculator(browser, 'current', fixture('1-farmers-workers').localStorage);
        await page.evaluate(HELPERS);
        await page.evaluate(G => {
            view.islandManager.create('Second', view.assetsMap.get(180023));
            const b = view.islands().find(i => i.name() === 'Second');
            b.assetsMap.get(G.bakery).addInstance({ existingBuildings: 6 });
            T.get(G.grainFarm).addInstance({ existingBuildings: 1 });
        }, G);
        await lib.settle(page);
        const sumIslands = G => {
            const isls = view.islands().filter(i => !i.isAllIslands());
            const sum = g => isls.reduce((a, i) => a + i.assetsMap.get(g).shortfall(), 0);
            const all = view.islands().find(i => i.isAllIslands());
            const find = (list, g) => (list().find(x => x.product.guid === g) || {}).amount || 0;
            return {
                bread: sum(G.bread), allOver: find(all.overProduction, G.bread), allReq: find(all.requiredResources, G.bread),
                flour: sum(G.flour), allFlour: find(all.requiredResources, G.flour),
            };
        };
        const r1 = await page.evaluate(sumIslands, G);
        check('All Islands Over Production = surplus summed over islands (bread)', r1.bread < 0 && Math.abs(r1.allOver + r1.bread) < 1e-6 && r1.allReq === 0, JSON.stringify(r1));
        check('All Islands Required Resources = shortfall summed over islands (flour)', r1.flour > 0 && Math.abs(r1.allFlour - r1.flour) < 1e-6, JSON.stringify(r1));

        // a trade route Second -> Test for bread must not change the combined numbers
        await page.evaluate(G => {
            const b = view.islands().find(i => i.name() === 'Second');
            const list = T.get(G.bakery).tradeList;
            list.selectedIsland(b); list.export(false); list.newAmount(1); list.create();
        }, G);
        await lib.settle(page);
        const r2 = await page.evaluate(sumIslands, G);
        const routeDid = await page.evaluate(G => T.get(G.bread).supply(), G);
        check('a trade route between islands changes the islands but not the combined total', routeDid > 0.99 && Math.abs(r2.allOver - r1.allOver) < 1e-6, JSON.stringify({ r1, r2, routeDid }));

        await page.evaluate(() => { view.island(view.islands().find(i => i.isAllIslands())); });
        await lib.settle(page);
        const dom = await page.evaluate(() => ({
            pickers: [...document.querySelectorAll('.ui-fchain-picker')].filter(e => e.offsetParent).length,
            publicVisible: [...document.querySelectorAll('.ui-service-building-item')].filter(e => e.offsetParent).length,
            overTiles: [...document.querySelectorAll('.ui-overproduction-resource')].filter(e => e.offsetParent).length,
        }));
        const res = await page.evaluate(() => {
            const isls = view.islands().filter(i => !i.isAllIslands());
            const all = view.islands().find(i => i.isAllIslands());
            const out = {};
            for (const c of all.combinedResidents())
                out[c.level.guid] = { houses: c.houses, residents: c.residents, expected: isls.reduce((a, i) => a + i.assetsMap.get(c.level.guid).residents(), 0) };
            return { out, inputs: [...document.querySelectorAll('#residents-view input')].filter(e => e.offsetParent).length,
                tiles: [...document.querySelectorAll('.ui-combined-residents')].filter(e => e.offsetParent).length };
        });
        const ok = Object.keys(res.out).length >= 2 && Object.values(res.out).every(v => v.residents === v.expected && v.residents > 0);
        check('All Islands shows read-only resident totals summed over islands, no inputs', ok && res.inputs === 0 && res.tiles === Object.keys(res.out).length, JSON.stringify(res));
        check('All Islands view hides building sections and public buildings, shows Over Production', dom.pickers === 0 && dom.publicVisible === 0 && dom.overTiles > 0, JSON.stringify(dom));
        check('no page errors', errors.length === 0, errors.join('\n'));
        await context.close();
    }

    // --- trade routes dialog: filter by region or by the open island
    {
        const { page, errors, context } = await lib.openCalculator(browser, 'current', fixture('1-farmers-workers').localStorage);
        await page.evaluate(HELPERS);
        const r = await page.evaluate(async G => {
            view.islandManager.create('Second', view.assetsMap.get(180023)); // Old World
            view.islandManager.create('Third', view.assetsMap.get(180025));  // New World
            const byName = n => view.islands().find(i => i.name() === n);
            const route = (fromName, toName) => {
                const list = byName(toName).assetsMap.get(G.bakery).tradeList;
                list.selectedIsland(byName(fromName)); list.export(false); list.newAmount(1); list.create();
            };
            route('Second', 'Test');
            route('Third', 'Second');
            const tm = view.tradeManager;
            const names = () => tm.filteredRoutes().map(r => r.from.name() + '>' + r.to.name()).sort().join(',');
            const out = { region: T.isl().region && T.isl().region.guid };
            view.island(T.isl());
            tm.filter('all'); out.all = names();
            tm.filter('island'); out.island = names();
            view.island(byName('Third')); out.islandThird = names();
            tm.filter('5000000'); out.oldWorld = names();
            tm.filter('5000001'); out.newWorld = names();
            tm.filter('160001'); out.arctic = names();
            const summary = g => view.islandOptions().find(o => o.isRegionSummary() && o.summaryRegion.guid === g);
            tm.filter('island');
            view.island(summary(5000001)); out.nwSummary = names();
            view.island(view.islandManager.allIslands); out.allSummary = names();
            tm.filter('160001');
            $('#trade-routes-management-dialog').modal('show');
            await new Promise(r => setTimeout(r, 600));
            out.rows = document.querySelectorAll('#trade-routes-management-dialog tbody tr').length;
            out.options = document.querySelectorAll('#trade-routes-filter-select option').length;
            out.stored = localStorage.getItem('tradeRoutesFilter');
            tm.filter('all');
            return out;
        }, G);
        check('trade routes filter: all shows every route', r.all === 'Second>Test,Third>Second', JSON.stringify(r));
        check('trade routes filter: current island shows routes it sends or receives', r.island === 'Second>Test' && r.islandThird === 'Third>Second', JSON.stringify(r));
        check('trade routes filter: region shows routes with either end in it', r.region !== 5000000 || (r.oldWorld === 'Second>Test,Third>Second' && r.newWorld === 'Third>Second' && r.arctic === ''), JSON.stringify(r));
        check('trade routes filter: current island on a region page = that region, on All Islands = all', r.nwSummary === 'Third>Second' && r.allSummary === 'Second>Test,Third>Second', JSON.stringify(r));
        check('trade routes dialog shows the filter and only matching rows', r.rows === 0 && r.options === 2 + 4 && r.stored === '160001', JSON.stringify(r));
        check('no page errors', errors.length === 0, errors.join('\n'));
        await context.close();
    }

    // --- island page: "Create trade route" button at the end of Over Production
    {
        const { page, errors, context } = await lib.openCalculator(browser, 'current', fixture('1-farmers-workers').localStorage);
        await page.evaluate(HELPERS);
        await page.evaluate(G => {
            const test = T.isl();
            view.islandManager.create('Second', test.session);
            view.islandManager.create('Third', test.session);
            const second = view.islands().find(i => i.name() === 'Second');
            second.assetsMap.get(G.bakery).addInstance({ existingBuildings: 2, percentBoost: 100 });
            view.island(second);
        }, G);
        await lib.settle(page);
        const visible = sel => page.evaluate(sel => [...document.querySelectorAll(sel)].filter(e => e.offsetParent).length, sel);
        const r = { button: await visible('.ui-create-trade-route') };
        await page.click('.ui-create-trade-route');
        await new Promise(res => setTimeout(res, 700));
        Object.assign(r, await page.evaluate(G => {
            const v = view.islandTrade;
            const second = view.island();
            const sel = document.querySelector('#island-trade-good-select');
            return {
                dialogOpen: document.querySelector('#island-trade-route-dialog').classList.contains('show'),
                goods: v.goods().map(g => g.product.guid),
                options: sel ? sel.options.length : -1,
                selected: v.selectedProduct() && v.selectedProduct().guid,
                surplus: -second.assetsMap.get(G.bread).shortfall(),
                newAmount: v.tradeList() && v.tradeList().newAmount(),
                exportOn: v.tradeList() && v.tradeList().export(),
                islandSelect: !!document.querySelector('#island-trade-trade-route-island'),
            };
        }, G));
        // pick bread, ship the whole surplus to Third with the + button
        await page.evaluate(G => {
            const v = view.islandTrade;
            v.selectedProduct(view.island().assetsMap.get(G.bread));
            const list = v.tradeList();
            list.selectedIsland(view.islands().find(i => i.name() === 'Third'));
        }, G);
        await lib.settle(page);
        await page.click('#island-trade-route-dialog form button');
        await lib.settle(page);
        Object.assign(r, await page.evaluate(G => {
            const v = view.islandTrade;
            const third = view.islands().find(i => i.name() === 'Third');
            const routes = view.tradeManager.routes().map(x => x.from.name() + '>' + x.to.name() + ':' + x.fromFactory.product.guid + ':' + x.amount().toFixed(2));
            const out = { routes, rows: document.querySelectorAll('#island-trade-route-dialog tbody tr').length,
                stillListed: v.goods().some(g => g.product.guid === G.bread), secondSurplus: -view.island().assetsMap.get(G.bread).shortfall() };
            view.island(third);
            out.thirdGoods = v.goods().map(g => g.product.guid);
            return out;
        }, G));
        await page.evaluate(() => { $('#island-trade-route-dialog').modal('hide'); });
        await new Promise(res => setTimeout(res, 600));
        await page.evaluate(() => { view.island(view.islandManager.allIslands); });
        await lib.settle(page);
        r.buttonAllIslands = await visible('.ui-create-trade-route');
        // the building dialog still shows its trade routes section from the shared template
        r.factoryDialog = await page.evaluate(async G => {
            view.island(T.isl());
            view.selectedFactory(T.get(G.bakery));
            $('#factory-config-dialog').modal('show');
            await new Promise(res => setTimeout(res, 700));
            return { island: !!document.querySelector('#factory-config-trade-route-island'), plus: document.querySelectorAll('#factory-config-dialog form .fa-plus').length };
        }, G);
        const amt = r.surplus.toFixed(2);
        check('Over Production row ends with a Create trade route button', r.button === 1 && r.dialogOpen, JSON.stringify(r));
        check('picker lists only surplus goods, amount = island surplus, set to ship out', r.goods.includes(G.bread) && r.options === r.goods.length && r.newAmount > 0 && Math.abs(r.newAmount - r.surplus) < 1e-6 && r.exportOn && r.islandSelect, JSON.stringify(r));
        check('+ creates the route from this island; the good stays listed while shipped', r.routes.includes('Second>Third:' + G.bread + ':' + amt) && r.rows === 1 && r.stillListed && Math.abs(r.secondSurplus) < 1e-6, JSON.stringify(r));
        check('imported surplus can be forwarded: receiving island lists the good', r.thirdGoods.includes(G.bread), JSON.stringify(r));
        check('button hidden on All Islands', r.buttonAllIslands === 0, JSON.stringify(r));
        check('building dialog still shows its trade routes section', r.factoryDialog.island || r.factoryDialog.plus > 0, JSON.stringify(r.factoryDialog));
        check('no page errors', errors.length === 0, errors.join('\n'));
        await context.close();
    }

    // --- per-region summary pages: like All Islands but only the islands of one region
    {
        const { page, errors, context } = await lib.openCalculator(browser, 'current', fixture('1-farmers-workers').localStorage);
        await page.evaluate(HELPERS);
        const before = await page.evaluate(() => view.islandOptions().filter(o => o.isRegionSummary()).map(o => o.summaryRegion.guid));
        const testRegion = await page.evaluate(() => T.isl().region.guid);
        check('only regions that have islands get a summary page', before.length === 1 && before[0] === testRegion, JSON.stringify({ before, testRegion }));

        // a second Old World island with spare bakeries, and an island in another region
        await page.evaluate(G => {
            const test = T.isl();
            view.islandManager.create('Second', test.session);
            const other = view.sessions.find(s => s.region !== test.region && s.region);
            view.islandManager.create('Third', other);
            const b = view.islands().find(i => i.name() === 'Second');
            b.assetsMap.get(G.bakery).addInstance({ existingBuildings: 6 });
            const c = view.islands().find(i => i.name() === 'Third');
            const lvl = c.populationLevels.find(l => l.available());
            lvl.existingBuildings(50);
        }, G);
        await lib.settle(page);

        const totals = G => {
            const all = view.islandManager.allIslands;
            const test = T.isl();
            const own = view.islandOptions().find(o => o.isRegionSummary() && o.summaryRegion === test.region);
            const third = view.islands().find(i => i.name() === 'Third');
            const otherSum = view.islandOptions().find(o => o.isRegionSummary() && o.summaryRegion === third.region);
            const isls = view.islands().filter(i => !i.isAllIslands() && i.region === test.region);
            const find = (list, g) => (list().find(x => x.product.guid === g) || {}).amount || 0;
            const residents = s => s.combinedResidents().reduce((a, c) => a + c.residents, 0);
            return {
                summaries: view.islandOptions().filter(o => o.isRegionSummary()).length,
                bread: isls.reduce((a, i) => a + i.assetsMap.get(G.bread).shortfall(), 0),
                ownOver: find(own.overProduction, G.bread), allOver: find(all.overProduction, G.bread),
                ownRes: residents(own), otherRes: residents(otherSum), allRes: residents(all),
                thirdRes: third.populationLevels.reduce((b, l) => b + l.residents(), 0),
                testRes: isls.reduce((a, i) => a + i.populationLevels.reduce((b, l) => b + l.residents(), 0), 0),
                name: own.name(), otherName: otherSum.name(),
            };
        };
        const r1 = await page.evaluate(totals, G);
        check('a summary page appears for each region in use', r1.summaries === 2 && r1.name !== r1.otherName, JSON.stringify(r1));
        check('region page sums only that region (bread surplus, residents)',
            r1.bread < 0 && near(r1.ownOver, -r1.bread) && near(r1.ownRes, r1.testRes) && r1.thirdRes > 0 && near(r1.otherRes, r1.thirdRes) && near(r1.allRes, r1.testRes + r1.thirdRes), JSON.stringify(r1));

        // bread shipped from Second to Third leaves the Old World page but not All Islands
        await page.evaluate(G => {
            const b = view.islands().find(i => i.name() === 'Second');
            const c = view.islands().find(i => i.name() === 'Third');
            const list = b.assetsMap.get(G.bakery).tradeList;
            list.selectedIsland(c); list.export(true); list.newAmount(1); list.create();
        }, G);
        await lib.settle(page);
        const r2 = await page.evaluate(totals, G);
        check('trade to another region counts as export on the region page, cancels on All Islands',
            near(r2.ownOver, r1.ownOver - 1) && near(r2.allOver, r1.allOver), JSON.stringify({ r1, r2 }));

        await page.evaluate(() => {
            view.island(view.islandOptions().find(o => o.isRegionSummary() && o.summaryRegion === T.isl().region));
        });
        await lib.settle(page);
        const dom = await page.evaluate(() => ({
            pickers: [...document.querySelectorAll('.ui-fchain-picker')].filter(e => e.offsetParent).length,
            inputs: [...document.querySelectorAll('#residents-view input')].filter(e => e.offsetParent).length,
            tiles: [...document.querySelectorAll('.ui-combined-residents')].filter(e => e.offsetParent).length,
            selected: document.querySelector('#islands').selectedOptions[0].textContent,
            region: T.isl().region.name(),
        }));
        check('region page hides building sections and is selected in the drop-down',
            dom.pickers === 0 && dom.inputs === 0 && dom.tiles > 0 && dom.selected.includes(dom.region), JSON.stringify(dom));

        // deleting the only island of a region removes its page and leaves it if it was shown
        await page.evaluate(() => {
            const c = view.islands().find(i => i.name() === 'Third');
            view.island(view.islandOptions().find(o => o.isRegionSummary() && o.summaryRegion === c.region));
            view.islandManager.delete(c);
        });
        await lib.settle(page);
        const r3 = await page.evaluate(() => ({ summaries: view.islandOptions().filter(o => o.isRegionSummary()).length, current: view.island() === view.islandManager.allIslands }));
        check('deleting the last island of a region removes its page', r3.summaries === 1 && r3.current, JSON.stringify(r3));
        check('no page errors', errors.length === 0, errors.join('\n'));
        await context.close();
    }

    // --- coal from kilns and mines on one island
    {
        const { page, errors, context } = await lib.openCalculator(browser, 'current', fixture('2-old-world-all-tiers').localStorage);
        await page.evaluate(HELPERS);
        const base = await page.evaluate(G => ({ coal: T.get(G.coal).shortfall(), wood: T.get(G.wood).demand() }), G);
        await page.evaluate(G => {
            T.get(G.charcoalKiln).addInstance({ existingBuildings: 3, percentBoost: 100 });
            T.get(G.coalMine).addInstance({ existingBuildings: 2, percentBoost: 150 });
        }, G);
        await lib.settle(page);
        const r = await page.evaluate(G => {
            const kiln = T.get(G.charcoalKiln), mine = T.get(G.coalMine), coal = T.get(G.coal);
            return {
                kilnOut: kiln.builtOutputAmount(), mineOut: mine.builtOutputAmount(),
                expected: 3 * kiln.tpmin + 2 * 1.5 * mine.tpmin,
                demand: coal.demand(), supply: coal.supply(), shortfall: coal.shortfall(),
                required: (T.isl().requiredResources().find(x => x.product === coal) || {}).amount,
            };
        }, G);
        check('coal supply = kilns + mines', near(r.supply, r.expected), JSON.stringify(r));
        check('coal shortfall drops by what both producers make', near(r.shortfall, base.coal - r.expected), `before ${base.coal}, now ${r.shortfall}, made ${r.expected}`);
        check('Required Resources row shows the remaining coal gap', r.required != null && near(r.required, r.shortfall), JSON.stringify(r));
        check('no page errors', errors.length === 0, errors.join('\n'));
        await context.close();
    }

    await browser.close();
    console.log(failures ? `\n${failures} scenario checks failed` : '\nAll scenario checks pass');
    process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
