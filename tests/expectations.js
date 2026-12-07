// What the comparison checks per test island, and which differences from the
// baseline are expected because the calculation model changed on purpose.
//
// Metrics (all in t/min unless noted):
//   residents  residents per population tier (count)
//   needs      demand per good coming from residents
//   demand     total demand per good (residents + inputs of factories + exports)
//   required   baseline: output the calculator asks for per good
//              current:  shortfall per good (demand - supply, never negative)
//   supply     output of built buildings + imports + extra goods per good
//   workforce  workers per workforce type (count)
//
// Each expected difference: { metric, keys: '*' or [guid, ...], reason }
//   currentEquals: n   the difference is only expected if the current value is n
//   optional: true     the difference may or may not show up

const metrics = {
    default: ['residents', 'needs', 'demand', 'required', 'supply', 'workforce'],
};

const G = {
    wood: 120008, coffeeBeans: 120031, cinnamon: 133093, sugar: 1010239, woodVeneers: 1010242,
    sugarCane: 1010251, tobacco: 1010252, cotton: 1010253, cocoa: 1010254, caoutchouc: 1010255,
    coal: 1010226, bread: 1010213,
    jornaleroWorkforce: 1010366, obreroWorkforce: 1010367,
};

// Rum, coffee, chocolate, cigars and cotton fabric on an Old World island come from New World
// factories. Their shortfall is now marked as an import and not chained into New World inputs.
const otherRegionInputs = [G.wood, G.coffeeBeans, G.cinnamon, G.sugar, G.woodVeneers, G.sugarCane, G.tobacco, G.cotton, G.cocoa, G.caoutchouc];
const otherRegion = [
    { metric: 'demand', keys: otherRegionInputs, reason: 'inputs of New World factories are no longer chained on an Old World island' },
    { metric: 'required', keys: otherRegionInputs, reason: 'inputs of New World factories are no longer chained on an Old World island' },
];
const otherRegionWorkforce = { metric: 'workforce', keys: [G.jornaleroWorkforce, G.obreroWorkforce], reason: 'New World factories that cannot be built here no longer count workforce' };

const workforceFromBuilt = { metric: 'workforce', keys: '*', reason: 'workforce counts built buildings only, the baseline counted rounded-up required buildings' };
const builtIsNotRequired = { metric: 'required', keys: '*', currentEquals: 0, reason: 'everything is built: the baseline shows built output as required, the shortfall is 0' };

const expectedDifferences = {
    '1-farmers-workers': [workforceFromBuilt],
    '2-old-world-all-tiers': [workforceFromBuilt, ...otherRegion],
    '3-old-world-built': [...otherRegion, builtIsNotRequired, otherRegionWorkforce],
    '4-coal-and-charcoal': [
        workforceFromBuilt, ...otherRegion,
        { metric: 'required', keys: [G.coal], currentEquals: 4.015277, reason: 'the baseline double counts coal: kilns and mines are both built, only the 4 t/min gap is missing' },
    ],
    '5-extra-bakeries': [
        workforceFromBuilt,
        { metric: 'required', keys: [G.bread], currentEquals: 0, reason: 'bakeries are overbuilt: the baseline shows their output as required, the new version shows overproduction' },
    ],
    '6-rum-coffee-old-world': [workforceFromBuilt, ...otherRegion],
    '7-items-modules-buffs': [...otherRegion, builtIsNotRequired, otherRegionWorkforce],
    '8-uxenhancer-import': [
        workforceFromBuilt, ...otherRegion,
        { metric: 'required', keys: '*', reason: 'buildings come from the import: the baseline shows max(built output, demand) as required, the new version shows the shortfall' },
    ],
};

module.exports = { metrics, expectedDifferences };
