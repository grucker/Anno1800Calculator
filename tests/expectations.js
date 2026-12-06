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

const metrics = {
    default: ['residents', 'needs', 'demand', 'required', 'supply', 'workforce'],
};

// Each entry: { metric, keys: '*' or [guid, ...], reason }
// optional: true means the difference may or may not show up.
const expectedDifferences = {};

module.exports = { metrics, expectedDifferences };
