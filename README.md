# Anno 1800 Calculator

[![Tutorial](CalculatorScreenshot.png?raw=true "Calculator Screenshot")](https://youtu.be/4ZJYZ5GBc60)

* A calculator for the computer game [Anno 1800](https://www.ubisoft.com/de-de/game/anno-1800/) to compute the required production depending on the population 
* [YouTube-Tutorial](https://youtu.be/YxU-8YCzpec)
* To use the calculator go to the following website: https://nihoel.github.io/Anno1800Calculator/
* To use it offline, download, unzip and open index.html with a browser: https://github.com/NiHoel/Anno1800Calculator/archive/v11.1.zip


[![Tutorial](CalculatorExtractionScreenshot.png?raw=true "Calculator Extraction Screenshot")](https://youtu.be/k4WmgEIkp4s)

An application to read population, productivities and factory count from the game and enter it into the calculator. 
* Download link of UXEnhancer: https://github.com/NiHoel/Anno1800UXEnhancer 
* [YouTube-Tutorial](https://youtu.be/k4WmgEIkp4s)

* License: MIT except for params.js
* All the assets from Anno 1800 game are © by Ubisoft
* Author: Nico Höllerich

## What this fork changes

Built buildings drive the calculation instead of demand driving building counts:

* Each building section starts with a picker: choose a building type and press **+**. Every entry ("instance") has its own built count, productivity, workforce %, modules, buffs and items, so one type can have several entries (e.g. 4 kilns at 150% and 2 at 100%), and different types can make the same good (charcoal kilns and coal mines together).
* The output of every built instance counts as supply for its good. **Required Resources** (above the workforce) shows each good's remaining shortfall in t/min: demand minus built output, imports and extra goods. A shortfall is chained into its inputs through the good's default producer (the game's main producer, or your choice in "Modify Production Chains"). Goods from another region are marked with a ship and not chained. Overbuilt goods show their overproduction on the building tile.
* Workforce counts built buildings only.
* The UXEnhancer import writes into one "imported" instance per type and leaves hand-made instances alone.
* The settings "Show all factories constructable", "Fully utilize existing factories" and "Highlight missing buildings" are gone, since they no longer apply.
* Saves from v11.1 are migrated on first load: each type with buildings or changed settings becomes one instance.

## Building and testing this fork

The page loads the committed bundle `dist/calculator.bundle.js`, so any change in `js/` or `templates/` only shows up after a rebuild:

```
npm install
npm run test:setup # once: downloads the Chromium build the tests use
npm run build      # rebuilds dist/calculator.bundle.js from js/ and templates/
npm test           # compares this calculator against the frozen baseline copy
```

This works the same on Windows, macOS and Linux. To use a Chromium you already have, set `CHROMIUM_PATH` to its executable instead of running `test:setup`.

The rebuilt bundle is not byte-identical to the one NiHoel committed (newer webpack), but it computes the same numbers: `npm test` passes on it with no differences.

`npm test` also runs `tests/scenarios.js`, which checks the new behaviour the baseline cannot show (several instances, mixed producers, per-instance modules and items, the picker, the import, save and reload).

`baseline/` is a frozen copy of v11.1 (commit 61ab6df, the last upstream commit). Nobody edits it. `npm test` opens both copies in headless Chromium with the test islands from `tests/fixtures/`, reads residents, demand, shortfall, supply and workforce per good from `window.view`, and flags any difference above 0.001. Differences that come from the intended model change are listed with a reason in `tests/expectations.js`. `npm test -- -v` lists them too, and `npm test -- 3-old` runs only matching fixtures.

The fixtures are localStorage dumps in the v11.1 save format. `npm run fixtures` regenerates them from the baseline copy.
