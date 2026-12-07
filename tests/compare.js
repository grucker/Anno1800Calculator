// Compares the changed calculator (index.html) against the frozen baseline copy
// (baseline/index.html) on the test islands in tests/fixtures/.
//
// Also saves the changed calculator, reloads it and checks that nothing changed.
//
// Run with: npm test            (summary)
//           npm test -- -v      (also list every difference, expected or not)
//           npm test -- 3-old   (only fixtures whose name contains "3-old")
const fs = require('fs');
const path = require('path');
const lib = require('./lib.js');
const { metrics, expectedDifferences } = require('./expectations.js');

const TOLERANCE = 0.001;
const args = process.argv.slice(2);
const verbose = args.includes('-v') || args.includes('--verbose');
const filters = args.filter(a => !a.startsWith('-'));

async function applyImport(page, payload) {
    if (!payload)
        return;
    await page.evaluate(async payload => {
        window.fetch = async () => ({ json: async () => payload });
        await window.reader.handleResponse();
    }, payload);
}

async function run(browser, fixtureName) {
    const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', fixtureName + '.json')));
    const result = {};
    for (const which of ['baseline', 'current']) {
        const { page, errors, context } = await lib.openCalculator(browser, which, fixture.localStorage);
        await applyImport(page, fixture.uxImport);
        result[which] = await lib.snapshot(page, fixture.island);
        result[which].errors = errors;
        if (which === 'current')
            result.saved = await lib.dumpStorage(page);
        await context.close();
    }

    // save and reload: the changed calculator must read back exactly what it saved
    {
        const { page, errors, context } = await lib.openCalculator(browser, 'current', result.saved);
        result.reloaded = await lib.snapshot(page, fixture.island);
        result.reloaded.errors = errors;
        await context.close();
    }
    return { fixture, ...result };
}

function findExpected(fixtureName, metric, key, current) {
    for (const e of (expectedDifferences[fixtureName] || []))
        if (e.metric === metric && (e.keys === '*' || e.keys.map(String).includes(String(key))))
            // with currentEquals, the difference is only expected if the current value is the stated one
            if (e.currentEquals == null || Math.abs(current - e.currentEquals) <= TOLERANCE)
                return e;
    return null;
}

(async () => {
    const browser = await lib.launch();
    const fixtures = fs.readdirSync(path.join(__dirname, 'fixtures'))
        .filter(f => f.endsWith('.json'))
        .map(f => f.replace(/\.json$/, ''))
        .filter(f => !filters.length || filters.some(x => f.includes(x)))
        .sort();

    let unexpectedTotal = 0;
    const unusedExpectations = [];

    for (const name of fixtures) {
        const { fixture, baseline, current, reloaded } = await run(browser, name);
        const names = Object.assign({}, baseline.names, current.names);
        let compared = 0;
        const unexpected = [], expected = [];
        const usedExpectations = new Set();

        for (const metric of (metrics[name] || metrics.default)) {
            const keys = new Set([...Object.keys(baseline[metric] || {}), ...Object.keys(current[metric] || {})]);
            for (const key of keys) {
                const a = (baseline[metric] || {})[key] || 0;
                const b = (current[metric] || {})[key] || 0;
                compared++;
                if (Math.abs(a - b) <= TOLERANCE)
                    continue;
                const row = { metric, key, name: names[key] || key, baseline: a, current: b };
                const e = findExpected(name, metric, key, b);
                if (e) {
                    usedExpectations.add(e);
                    expected.push(Object.assign(row, { reason: e.reason }));
                } else
                    unexpected.push(row);
            }
        }

        // reload check: every metric, no tolerance for expected differences
        for (const metric of metrics.default) {
            const keys = new Set([...Object.keys(current[metric] || {}), ...Object.keys(reloaded[metric] || {})]);
            for (const key of keys) {
                const a = (current[metric] || {})[key] || 0;
                const b = (reloaded[metric] || {})[key] || 0;
                compared++;
                if (Math.abs(a - b) > TOLERANCE)
                    unexpected.push({ metric: metric + '*', key, name: (names[key] || key) + ' after reload', baseline: a, current: b });
            }
        }
        for (const e of reloaded.errors)
            current.errors.push('after reload: ' + e);

        for (const e of (expectedDifferences[name] || []))
            if (!usedExpectations.has(e) && !e.optional)
                unusedExpectations.push(`${name}: ${e.metric} (${e.reason})`);

        const errors = [...baseline.errors.map(e => 'baseline: ' + e), ...current.errors.map(e => 'current: ' + e)];
        const ok = unexpected.length === 0 && current.errors.length === 0;
        unexpectedTotal += unexpected.length + current.errors.length;

        console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (${fixture.description})`);
        console.log(`      ${compared} values compared, ${expected.length} expected differences, ${unexpected.length} unexpected`);
        for (const err of errors)
            console.log('      page error ' + err);
        const fmt = r => `      ${r.metric.padEnd(9)} ${String(r.name).padEnd(28)} baseline ${r.baseline.toFixed(3).padStart(10)}  current ${r.current.toFixed(3).padStart(10)}`;
        for (const r of unexpected)
            console.log('  !! ' + fmt(r).trimStart());
        if (verbose)
            for (const r of expected)
                console.log(fmt(r) + `   (expected: ${r.reason})`);
    }

    if (unusedExpectations.length) {
        console.log('\nExpected differences that did not show up (check the list in tests/expectations.js):');
        for (const u of unusedExpectations)
            console.log('  ' + u);
    }

    await browser.close();
    console.log(unexpectedTotal ? `\n${unexpectedTotal} unexpected differences` : '\nAll fixtures match the baseline (apart from listed expected differences)');
    process.exit(unexpectedTotal ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
