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

## Building and testing this fork

The page loads the committed bundle `dist/calculator.bundle.js`, so any change in `js/` or `templates/` only shows up after a rebuild:

```
npm install
npm run build      # rebuilds dist/calculator.bundle.js from js/ and templates/
npm test           # compares this calculator against the frozen baseline copy
```

The rebuilt bundle is not byte-identical to the one NiHoel committed (newer webpack), but it computes the same numbers: `npm test` passes on it with no differences.

`baseline/` is a frozen copy of v11.1 (git tag `baseline-v11.1`). Nobody edits it. `npm test` opens both copies in headless Chromium with the test islands from `tests/fixtures/`, reads residents, demand, shortfall, supply and workforce per good from `window.view`, and flags any difference above 0.001. Differences that come from the intended model change are listed with a reason in `tests/expectations.js`. `npm test -- -v` lists them too, and `npm test -- 3-old` runs only matching fixtures.

The fixtures are localStorage dumps in the v11.1 save format. `npm run fixtures` regenerates them from the baseline copy.
