// @ts-check
import { ACCURACY, ALL_ISLANDS, setDefaultFixedFactories, NamedElement, Option } from './util.js'
import { texts } from './i18n.js'

import { CommuterWorkforce, Workforce, ResidenceBuilding, PopulationLevel } from './population.js'
import { ResidenceEffect, RecipeList } from './consumption.js'
import { NoFactoryProduct, Product, MetaProduct, Item, ProductCategory } from './production.js'
import { PublicConsumerBuilding, Module, Factory, Consumer, Buff, PowerPlant } from './factories.js'
import { ContractManager } from './trade.js'
import {ResidenceEffectView} from './views.js'

var ko = require("knockout");

class Storage {
    /**
     * 
     * @param {string} key
     */
    constructor(key) {
        this.key = key;
        var text = localStorage.getItem(key);
        this.json = text ? JSON.parse(text) : {};
        this.map = new Map();

        this.savingScheduled = false;

        this.length = 0;
        for (var attr in this.json) {
            this.length = this.length + 1;
            this.map.set(attr, this.json[attr]);
        }
    }

    setItem(itemKey, value) {
        this.map.set(itemKey, value);

        if (this.json[itemKey] == null)
            this.length = this.length + 1;

        this.json[itemKey] = value;
        this.save();
    }

    getItem(itemKey) {
        return this.map.get(itemKey);
    }

    removeItem(itemKey) {
        this.map.delete(itemKey);

        if (this.json[itemKey] != null)
            this.length = this.length - 1;

        delete this.json[itemKey];
        this.save();
    }

    key(index) {
        var i = 0;
        for (let attr in this.json)
            if (i++ == index)
                return attr;

        return null;
    }

    /**
     * 
     * @param {string} key
     */
    updateKey(key) {
        localStorage.removeItem(this.key);
        this.key = key;
        this.save();
    }

    clear() {
        this.json = {}
        this.map = new Map();
        this.save();
        this.length = 0;
    }

    save() {
        if (this.savingScheduled)
            return;

        this.savingScheduled = true;
        setTimeout(() => {
            this.savingScheduled = false;
            localStorage.setItem(this.key, JSON.stringify(this.json, null, 4));            
        }, 0);
    }
}

export class Region extends NamedElement { }
export class Session extends NamedElement {
    constructor(config, assetsMap) {
        super(config);

        this.region = assetsMap.get(config.region);
        this.islands = ko.observableArray([]);
        this.lockDLCIfSet(ko.pureComputed(() => this.islands().length))

        this.workforce = [];

        for (let workforce of params.workforce) {
            let w = new CommuterWorkforce(workforce, this);
            this.workforce.push(w);
        }
    }

    addIsland(isl) {
        this.islands.push(isl);
    }

    deleteIsland(isl) {
        this.islands.remove(isl);
    }
}

class Island {
    constructor(params, localStorage, isNew, session) {
        if (localStorage instanceof Storage) {
            this.name = ko.observable(localStorage.key);
            this.name.subscribe(name => this.storage.updateKey(name));
            this.isAllIslands = function () { return false; };
        } else {
            this.name = ko.computed(() => window.view.texts.allIslands.name());
            this.isAllIslands = function () { return true; };
        }
        this.storage = localStorage;
        this.summaryRegion = null; // set on the per-region summary pages, see IslandManager.createRegionSummary
        this.isRegionSummary = function () { return false; };

        this.session = session || this.storage.getItem("session");
        this.session = this.session instanceof Session ? this.session : view.assetsMap.get(this.session);
        this.region = this.session ? this.session.region : null;

        this.storage.setItem("session", this.session ? this.session.guid : null);

        var assetsMap = new Map();
        for (var key of view.assetsMap.keys())
            assetsMap.set(key, view.assetsMap.get(key));

        this.sessionExtendedName = ko.pureComputed(() => {
            if (!this.session)
                return this.name();

            return `${this.session.name()} - ${this.name()}`;
        });

        // procedures to persist inputs
        var persistBool, persistInt, persistFloat, persistString, persistInstances, watchInstances;

        if (localStorage) {
            persistBool = (obj, attributeName, storageName) => {

                var attr = obj[attributeName];
                if (attr) {
                    let id = storageName ? storageName : (obj.guid + "." + attributeName);
                    if (localStorage.getItem(id) != null)
                        attr(parseInt(localStorage.getItem(id)));

                    attr.subscribe(val => localStorage.setItem(id, val ? 1 : 0));
                }
            }

            persistInt = (obj, attributeName, storageName) => {

                var attr = obj[attributeName];
                if (attr) {
                    let id = storageName ? storageName : (obj.guid + "." + attributeName);
                    if (localStorage.getItem(id) != null)
                        attr(parseInt(localStorage.getItem(id)));

                    attr.subscribe(val => {
                        val = parseInt(val);

                        if (val == null || !isFinite(val) || isNaN(val))
                            return;

                        localStorage.setItem(id, val);
                    });
                }
            }

            persistFloat = (obj, attributeName, storageName) => {

                var attr = obj[attributeName];
                if (attr) {
                    let id = storageName ? storageName : (obj.guid + "." + attributeName);
                    if (localStorage.getItem(id) != null)
                        attr(parseFloat(localStorage.getItem(id)));

                    attr.subscribe(val => {
                        val = parseFloat(val);

                        if (val == null || !isFinite(val) || isNaN(val))
                            return;

                        localStorage.setItem(id, val);
                    });
                }
            }

            persistString = (obj, attributeName, storageName) => {

                var attr = obj[attributeName];
                if (attr) {
                    let id = storageName ? storageName : (obj.guid + "." + attributeName);
                    if (localStorage.getItem(id) != null)
                        attr(localStorage.getItem(id));

                    attr.subscribe(val => localStorage.setItem(id, val));
                }
            }

            // built instances of a factory type, saved as one JSON list per type
            // saves from v11.1 and older only have one count and one productivity per type
            persistInstances = (f) => {
                let id = `${f.guid}.instances`;
                let saved = localStorage.getItem(id);
                if (saved != null) {
                    f.loadInstances(typeof saved === "string" ? JSON.parse(saved) : saved);
                    f.instancesLoadedFromSave = true;
                } else {
                    let existing = parseInt(localStorage.getItem(`${f.guid}.existingBuildings`)) || 0;
                    let boost = localStorage.getItem(`${f.guid}.percentBoost`);
                    boost = boost != null ? parseInt(boost) : 100;
                    let workforce = localStorage.getItem(`${f.guid}.workforce.percentBoost`);
                    workforce = workforce != null ? parseInt(workforce) : 100;
                    if (existing > 0 || boost !== 100 || workforce !== 100)
                        f.loadInstances([{ existingBuildings: existing, percentBoost: boost, workforcePercentBoost: workforce }]);
                    else
                        f.loadInstances([]);
                }
            }

            // save on every change, set up after items exist because instances save their items
            watchInstances = (f) => {
                let id = `${f.guid}.instances`;
                let serialized = ko.pureComputed(() => JSON.stringify(f.serializeInstances()));
                serialized.subscribe(val => localStorage.setItem(id, val));
            }

        } else {
            persistBool = persistFloat = persistInt = persistString = persistInstances = watchInstances = () => { };
        }

        // objects

        this.populationLevels = [];
        this.residenceBuildings = [];
        this.powerPlants = [];
        this.publicServices = [];
        this.publicRecipeBuildings = [];
        this.consumers = [];
        this.factories = [];
        this.categories = [];
        this.multiFactoryProducts = [];
        this.items = [];
        this.replaceInputItems = [];
        this.extraGoodItems = [];
        this.recipeLists = [];
        this.workforce = [];

        this.commuterPier = new Option({
            name: "Commuter Pier",
            locaText: texts.commuterPier
        });
        this.commuterPier.visible(this.region && (this.region.guid === 5000000 || this.region.guid === 5000001));
        persistBool(this.commuterPier, "checked", "settings.commuterPier.checked");

        for (let workforce of params.workforce) {
            let w = new Workforce(workforce, assetsMap);
            assetsMap.set(w.guid, w);
            this.workforce.push(w);
        }

        for (let consumer of (params.powerPlants || [])) {

            let f = new PowerPlant(consumer, assetsMap, this);
            assetsMap.set(f.guid, f);
            this.consumers.push(f);
            this.powerPlants.push(f);

            persistInt(f, "percentBoost");
            // values for existingBuildings are read from localstorage later, after products are referenced
        }

        for (let consumer of (params.publicServices || [])) {

            let f = new PublicConsumerBuilding(consumer, assetsMap, this);
            assetsMap.set(f.guid, f);
            this.consumers.push(f);
            this.publicServices.push(f);

            // values for existingBuildings are read from localstorage later, after products are referenced
        }

        for (let consumer of (params.publicRecipeBuildings || [])) {

            let f = new PublicConsumerBuilding(consumer, assetsMap, this);
            assetsMap.set(f.guid, f);
            this.consumers.push(f);
            this.publicRecipeBuildings.push(f);

            // values for existingBuildings are read from localstorage later, after products are referenced
        }

        for (let list of (params.recipeLists || [])) {
            if (!list.region || !this.region || list.region === this.region.guid)
                this.recipeLists.push(new RecipeList(list, assetsMap, this));
        }

        for (let consumer of (params.modules || [])) {
            let f = new Module(consumer, assetsMap, this);
            assetsMap.set(f.guid, f);
            this.consumers.push(f);
        }

        for (let buff of (params.palaceBuffs || [])) {
            let f = new Buff(buff, assetsMap);
            assetsMap.set(f.guid, f);
        }

        for (let buff of (params.setBuffs || [])) {
            let f = new Buff(buff, assetsMap);
            assetsMap.set(f.guid, f);
        }

        for (let factory of params.factories) {
            let f = new Factory(factory, assetsMap, this);
            assetsMap.set(f.guid, f);
            this.consumers.push(f);
            this.factories.push(f);

            if (f.clipped)
                persistBool(f, "clipped", `${f.guid}.clipped.checked`)

            // set moduleChecked before boost, otherwise boost would be increased
            persistBool(f, "moduleChecked", `${f.guid}.module.checked`);
            persistBool(f, "fertilizerModuleChecked", `${f.guid}.fertilizerModule.checked`);
            persistBool(f, "palaceBuffChecked", `${f.guid}.palaceBuff.checked`);
            persistBool(f, "setBuffChecked", `${f.guid}.setBuff.checked`);
            persistInstances(f);
            persistBool(f.extraGoodProductionList, "checked", `${f.guid}.extraGoodProductionList.checked`);
        }

        let products = [];
        let noFactoryProducts = [];
        for (let product of params.products) {
            if (product.residentsInputFactor) {
                let p = new NoFactoryProduct(product, assetsMap);
                noFactoryProducts.push(p);
                assetsMap.set(p.guid, p);
            } else if (product.producers && product.producers.length) {
                let p = new Product(product, assetsMap);

                products.push(p);
                assetsMap.set(p.guid, p);

                if (p.factories.length > 1)
                    this.multiFactoryProducts.push(p);

                if (localStorage) {
                    let id = p.guid + ".fixedFactory";
                    if (localStorage.getItem(id) != null)
                        p.fixedFactory(assetsMap.get(parseInt(localStorage.getItem(id))));
                    p.fixedFactory.subscribe(
                        f => f ? localStorage.setItem(id, f.guid) : localStorage.removeItem(id));

                }
            } else {
                let p = new MetaProduct(product, assetsMap);

                assetsMap.set(p.guid, p);
            }
        }

        if (isNew)
            setDefaultFixedFactories(assetsMap);

        for (let item of (params.items || [])) {
            let i = new Item(item, assetsMap, this.region);
            if (!i.factories.length)
                continue;  // Affects no factories in this region

            assetsMap.set(i.guid, i);
            this.items.push(i);

            if (i.replacements)
                this.replaceInputItems.push(i);

            if (i.additionalOutputs)
                this.extraGoodItems.push(i);

            if (localStorage) {
                let oldId = i.guid + ".checked";
                var oldChecked = false;
                if (localStorage.getItem(oldId) != null)
                    oldChecked = !!parseInt(localStorage.getItem(oldId));

                for (var equip of i.equipments) {
                    let id = `${equip.factory.guid}[${i.guid}].checked`;

                    // saves from v11.1: one setting per factory type; instances saved since then carry their own items
                    if (!equip.factory.instancesLoadedFromSave) {
                        if (oldChecked)
                            equip.checked(true);

                        if (localStorage.getItem(id) != null)
                            equip.checked(parseInt(localStorage.getItem(id)));
                    }

                    equip.checked.subscribe(val => localStorage.setItem(id, val ? 1 : 0));
                }

                localStorage.removeItem(oldId);
            }
        }

        this.extraGoodItems.sort((a, b) => a.name().localeCompare(b.name()));
        view.settings.language.subscribe(() => {
            this.extraGoodItems.sort((a, b) => a.name().localeCompare(b.name()));
        });

        for (let f of this.factories)
            watchInstances(f);

        // must be set after items so that extraDemand is correctly handled
        this.consumers.forEach(f => {
            f.createWorkforceDemand(assetsMap);
            f.referenceProducts(assetsMap);
        });


        for (var building of (params.residenceBuildings || [])) {
            var b = new ResidenceBuilding(building, assetsMap, this);
            assetsMap.set(b.guid, b);
            this.residenceBuildings.push(b);
        }

        for (let level of params.populationLevels) {

            let l = new PopulationLevel(level, assetsMap, this);
            assetsMap.set(l.guid, l);
            this.populationLevels.push(l);
        }

        for (var b of this.residenceBuildings) {
            if (b.upgradedBuilding)
                b.upgradedBuilding = assetsMap.get(parseInt(b.upgradedBuilding));
        }

        for (let l of this.populationLevels)
            l.initBans(assetsMap);  // must be executed before loading the values for residence buildings - otherwise banned needs are activated which activate dlcs

        for (let effect of (params.residenceEffects || [])) {
            let e = new ResidenceEffect(effect, assetsMap);

            assetsMap.set(e.guid, e);
            if (localStorage)
                localStorage.removeItem(`${e.guid}.checked`);
        }


        for (let b of this.residenceBuildings) {
            {
                let id = `${b.guid}.effectCoverage`;
                if (localStorage.getItem(id) != null)
                    b.applyEffects(JSON.parse(localStorage.getItem(id)));

                b.effectCoverage.subscribe(() => {
                    localStorage.setItem(id, JSON.stringify(b.serializeEffects()));
                });
            }
            persistInt(b, "existingBuildings");
            persistFloat(b, "limitPerHouse");
            persistInt(b, "limit");
            persistBool(b, "fixLimitPerHouse");
        }

        for (let l of this.populationLevels) {
            persistInt(l, "existingBuildings");
            persistFloat(l, "limitPerHouse");
            persistFloat(l, "amountPerHouse");
            persistInt(l, "limit");
            persistInt(l, "amount");
            persistBool(l, "fixLimitPerHouse");
            persistBool(l, "fixAmountPerHouse");
            persistString(l, "notes");

            for (let n of l.needs) {
                persistBool(n, "checked", `${l.guid}[${n.guid}].checked`);
                persistFloat(n, "percentBoost", `${l.guid}[${n.guid}].percentBoost`);
                persistString(n, "notes", `${l.guid}[${n.guid}].notes`);
            }

            for (let n of l.buildingNeeds) {
                persistBool(n, "checked", `${l.guid}[${n.guid}].checked`);
            }

        }


        for (var category of params.productFilter) {
            let c = new ProductCategory(category, assetsMap);
            assetsMap.set(c.guid, c);
            this.categories.push(c);

            // picker at the start of each building section
            let factories = [];
            for (let p of c.products)
                for (let f of p.factories)
                    if (factories.indexOf(f) === -1 && f.canBeBuiltOnIsland)
                        factories.push(f);
            c.buildableFactories = ko.pureComputed(() => factories
                .filter(f => f.available())
                .sort((a, b) => a.name().localeCompare(b.name())));
            c.selectedFactory = ko.observable(null);
            c.addSelectedFactory = () => {
                let f = c.selectedFactory();
                if (f)
                    f.addInstance({});
            };
        }


        for (let p of this.categories[1].products) {
            if (p)
                for (let b of p.factories) {
                    if (b) {
                        b.editable(true);
                    }
                }
        }



        for (let b of this.publicRecipeBuildings) {
            if (b.goodConsumptionUpgrade)
                b.goodConsumptionUpgrade = assetsMap.get(b.goodConsumptionUpgrade);

            b.recipeName = ko.computed(() => {
                return b.name().split(':').slice(-1)[0].trim();
            });
        }

        for (let f of this.consumers) {
            if (!(f instanceof Factory))
                persistInt(f, "existingBuildings"); // factories save their instances instead
            persistString(f, "notes");
            if (f.workforceDemand && !(f instanceof Factory)) // factories save workforce % per instance
                persistInt(f.workforceDemand, "percentBoost", `${f.guid}.workforce.percentBoost`);
        }


        // factories create their workforce demand per built instance, so keep every workforce a factory can use
        this.workforce = this.workforce.filter(w => w.demands().length || this.factories.some(f => f.workforceMaintenance && f.workforceMaintenance.workforce === w));

        this.assetsMap = assetsMap;
        this.products = products;
        this.noFactoryProducts = noFactoryProducts;

        this.top2Population = ko.computed(() => {
            var comp = (a, b) => b.residents() - a.residents();

            return [...this.populationLevels].sort(comp).slice(0, 2).filter(l => l.residents());
        });

        // the five building types with the most built buildings
        this.top5Factories = ko.computed(() => {
            var comp = (a, b) => b.existingBuildings() - a.existingBuildings();
            return [...this.factories].sort(comp).slice(0, 5).filter(f => f.existingBuildings());
        });

        if (params.tradeContracts && (!this.region || this.region.guid == 5000000))
            this.contractManager = new ContractManager(this);

        if (this.session)
            this.session.addIsland(this);

        // products ordered like the building sections, construction materials last
        var orderedProducts = () => {
            var construction = this.categories[1];
            var order = this.categories.filter(c => c !== construction);
            if (construction)
                order.push(construction);

            var seen = new Set();
            var products = [];
            for (var c of order)
                for (var p of c.products)
                    if (!seen.has(p)) {
                        seen.add(p);
                        products.push(p);
                    }
            for (var p of this.products)
                if (!seen.has(p))
                    products.push(p);
            return products;
        };

        // building a click on a Required Resources / Over Production tile adds:
        // the preferred producer if it can be built here, else any producer that can
        var buildableProducer = (p, preferred) => {
            var ok = f => f && f.canBeBuiltOnIsland && f.available();
            if (ok(preferred))
                return preferred;
            return p.factories.find(ok) || null;
        };

        // how far down a production chain a good sits: one more than the closest good whose producer
        // uses it as an input (flour 1 under bread, grain 2). A good that also has direct demand
        // (residents, trade routes, contracts, public buildings) still counts as a child when any
        // building uses it; only goods with no building consuming them are 0.
        this.chainDepth = (p, seen) => {
            seen = seen || new Set();
            if (seen.has(p))
                return Infinity; // cycle: ignore this path
            seen.add(p);
            var best = Infinity;
            for (var f of p.factories)
                for (var d of f.demands()) {
                    if (d.amount() <= ACCURACY || !(d.consumer instanceof Factory) || !d.consumer.product)
                        continue;
                    best = Math.min(best, 1 + this.chainDepth(d.consumer.product, new Set(seen)));
                }
            return best === Infinity ? 0 : best;
        };

        // All Islands view (and the per-region summary pages built from it): each good's shortfall summed
        // over every island (of the region). An island's demand includes its exports (trade routes, docklands
        // contracts) and its supply includes its imports, so goods moved between the included islands cancel
        // out and only trade with islands outside the summary or other parties remains.
        // target is the island object the totals are attached to; region null means all islands.
        this.defineCombinedTotals = (target, region) => {
            var included = () => view.islands().filter(isl => !isl.isAllIslands() && (!region || isl.region === region));

            target.combinedShortfall = ko.pureComputed(() => {
                var sums = new Map();
                for (var isl of included())
                    for (var p of isl.products)
                        if (p.shortfall && p.available())
                            sums.set(p.guid, (sums.get(p.guid) || 0) + p.shortfall());
                return sums;
            });

            // houses and residents per population tier, summed over the included islands
            target.combinedResidents = ko.pureComputed(() => {
                var result = [];
                var isls = included();
                for (var level of this.populationLevels) {
                    var houses = 0, residents = 0;
                    for (var isl of isls) {
                        var l = isl.assetsMap.get(level.guid);
                        if (!l)
                            continue;
                        houses += l.existingBuildings();
                        residents += l.residents();
                    }
                    if (houses > 0 || residents > 0)
                        result.push({ level: level, houses: houses, residents: residents });
                }
                return result;
            });

            var combinedList = (sign) => {
                var sums = target.combinedShortfall();
                var result = [];
                for (var p of orderedProducts()) {
                    var amount = sign * (sums.get(p.guid) || 0);
                    if (amount > ACCURACY) {
                        // shallowest depth on any included island that is short of the good
                        var depth = Infinity;
                        if (sign > 0)
                            for (var isl of included()) {
                                var ip = isl.assetsMap.get(p.guid);
                                if (ip && ip.shortfall && ip.shortfall() > ACCURACY)
                                    depth = Math.min(depth, isl.chainDepth(ip));
                            }
                        result.push({ product: p, factory: null, buildFactory: null, amount: amount, isImport: false, depth: depth === Infinity ? 0 : depth });
                    }
                }
                return result;
            };

            target.requiredResources = ko.pureComputed(() => combinedList(1));
            target.overProduction = ko.pureComputed(() => combinedList(-1));
        };

        // goods whose demand is not covered by built buildings and imports, in t/min
        if (this.isAllIslands())
            this.defineCombinedTotals(this, null);
        else this.requiredResources = ko.pureComputed(() => {
            var result = [];
            for (var p of orderedProducts()) {
                if (!p.shortfall || !p.available())
                    continue;

                var amount = p.shortfall();
                if (amount <= ACCURACY)
                    continue;

                var importAmount = 0;
                var factory = null; // producer that takes the largest share of the shortfall
                for (var f of p.factories) {
                    if (!f.canBeBuiltOnIsland)
                        importAmount += f.shortfallOutputAmount();
                    if (!factory || f.shortfallOutputAmount() > factory.shortfallOutputAmount())
                        factory = f;
                }

                result.push({ product: p, factory: factory, buildFactory: buildableProducer(p, factory), amount: amount, isImport: importAmount > amount / 2, depth: this.chainDepth(p) });
            }
            return result;
        });

        // goods the island makes above its consumption (supply - demand), in t/min
        if (!this.isAllIslands()) this.overProduction = ko.pureComputed(() => {
            var result = [];
            for (var p of orderedProducts()) {
                if (!p.shortfall || !p.available())
                    continue;

                var amount = -p.shortfall();
                if (amount <= ACCURACY)
                    continue;

                var factory = null; // producer with the most built output
                for (var f of p.factories)
                    if (!factory || f.builtOutputAmount() > factory.builtOutputAmount())
                        factory = f;

                result.push({ product: p, factory: factory, buildFactory: buildableProducer(p, factory), amount: amount });
            }
            return result;
        });

        this.workforceSectionVisible = ko.pureComputed(() => {
            for (var w of this.commuterPier.checked() ? this.session.workforce : this.workforce)
                if (w.visible())
                    return true;

            return false;
        });

        this.publicBuildingsSectionVisible = ko.pureComputed(() => {
            for (var b of this.powerPlants)
                if (b.visible())
                    return true;

            for (var b of this.publicServices)
                if (b.visible())
                    return true;

            for (var b of this.noFactoryProducts)
                if (b.visible())
                    return true;

            for (var b of this.publicRecipeBuildings)
                if (b.visible())
                    return true;

            for (var b of this.recipeLists)
                if (b.visible())
                    return true;

            return false;
        });
    }

    reset() {
        if (this.commuterPier)
            this.commuterPier.checked(false);

        {
            var deletedRoutes = view.tradeManager.routes().filter(r => r.to === this || r.from === this);
            deletedRoutes.forEach(r => view.tradeManager.remove(r));
        }

        {
            var deletedRoutes = view.tradeManager.npcRoutes().filter(r => r.to === this);
            deletedRoutes.forEach(r => view.tradeManager.remove(r));
        }

        this.assetsMap.forEach(a => {
            if (a instanceof Option)
                a.checked(false);
            if (a instanceof Product)
                a.fixedFactory(null);
            if (a instanceof Consumer) {
                a.existingBuildings(0);
                if (a.workforceDemand && a.workforceDemand.percentBoost)
                    a.workforceDemand.percentBoost(100);
                if (a.percentBoost)
                    a.percentBoost(100);
            }
            if (a instanceof Factory) {
                if (a.clipped)
                    a.clipped(false);
                for (var m of ["module", "fertilizerModule"]) {
                    var checked = a[m + "Checked"];
                    if (checked)
                        checked(false);
                }
                if (a.palaceBuffChecked)
                    a.palaceBuffChecked(false);
                if (a.setBuffChecked)
                    a.setBuffChecked(false);
                a.percentBoost(100);
                a.extraGoodProductionList.checked(true);
                a.loadInstances([]); // removes all instances and their workforce
            }
            if (a instanceof ResidenceBuilding) {
                a.existingBuildings(0);
                a.applyEffects({});
            }
            if (a instanceof PopulationLevel) {
                 for (var n of (a.needs || []))
                    if (n.notes)
                        n.notes("");
            }
            if (a instanceof Item) {
                a.checked(false);
                for (var i of a.equipments)
                    i.checked(false);
            }
            if (a.notes)
                a.notes("");
        });

        setDefaultFixedFactories(this.assetsMap);

        this.populationLevels.forEach(l => l.needs.forEach(n => {
            if (n.checked)
                if (n.isBonusNeed || n.excludePopulationFromMoneyAndConsumptionCalculation)
                    n.checked(false);
                else
                    n.checked(true);
        }));

        this.populationLevels.forEach(l => l.buildingNeeds.forEach(n => {
            if (n.checked)
                if (n.isBonusNeed || n.excludePopulationFromMoneyAndConsumptionCalculation)
                    n.checked(false);
                else
                    n.checked(true);
        }));
    }

    prepareResidenceEffectView() {
        view.selectedResidenceEffectView(new ResidenceEffectView(this.residenceBuildings));
    }
}

export class IslandManager {
    constructor(params, isFirstRun = false) {
        let islandKey = "islandName";
        let islandsKey = "islandNames";

        // used for creation and renaming
        this.islandNameInput = ko.observable();
        this.availableSessions = ko.pureComputed(() => view.sessions.filter(s => s.available()))
        this.sessionInput = ko.observable(view.sessions[0]);
        this.params = params;
        this.islandCandidates = ko.observableArray();
        this.unusedNames = new Set();
        this.serverNamesMap = new Map();
        this.renameIsland = ko.observable();

        this.showIslandOnCreation = new Option({
            name: "Show Island on Creation",
            locaText: texts.showIslandOnCreation
        });
        this.showIslandOnCreation.checked(true);

        var islandNames = [];
        if (localStorage && localStorage.getItem(islandsKey))
            islandNames = JSON.parse(localStorage.getItem(islandsKey))

        var islandName = localStorage.getItem(islandKey);
        view.islands = ko.observableArray();
        view.island = ko.observable();

        view.island.subscribe(isl => window.document.title = isl.name());

        for (var name of islandNames) {
            var island = new Island(params, new Storage(name), false);
            view.islands.push(island);
            this.serverNamesMap.set(island.name(), island);

            if (name == islandName)
                view.island(island);
        }

        this.sortIslands();

        var allIslands = new Island(params, localStorage, isFirstRun);
        this.allIslands = allIslands;
        view.islands.unshift(allIslands);
        this.serverNamesMap.set(allIslands.name(), allIslands);

        // one summary page per region, shown in the island drop-down while at least one island is in that region
        this.regionSummaries = view.regions.map(r => this.createRegionSummary(r));
        view.islandOptions = ko.pureComputed(() => {
            var islands = view.islands();
            var used = new Set(islands.filter(i => !i.isAllIslands()).map(i => i.region));
            var summaries = this.regionSummaries.filter(s => used.has(s.summaryRegion));
            return [allIslands].concat(summaries, islands.filter(i => !i.isAllIslands()));
        });
        // leave a summary page whose region no longer has islands
        view.islandOptions.subscribe(options => {
            if (view.island() && options.indexOf(view.island()) == -1)
                view.island(allIslands);
        });

        if (!view.island())
            view.island(view.islandOptions().find(s => s.isRegionSummary() && s.name() == islandName) || allIslands);



        if (localStorage) {
            view.islands.subscribe(islands => {
                let islandNames = JSON.stringify(islands.filter(i => !i.isAllIslands()).map(i => i.name()));
                localStorage.setItem(islandsKey, islandNames);
            });

            this.currentIslandSubscription = ko.computed(() => {
                var name = view.island().name();
                localStorage.setItem(islandKey, name);
            });
        }

        this.islandExists = ko.computed(() => {
            var name = this.islandNameInput();
            if (!name || name == ALL_ISLANDS || name == view.texts.allIslands.name())
                return true;

            return this.serverNamesMap.has(name) && this.serverNamesMap.get(name).name() == name;
        });
    }

    // a read-only page that behaves like All Islands but only sums the islands of one region;
    // it inherits everything else from the All Islands object so the page bindings keep working
    createRegionSummary(region) {
        var summary = Object.create(this.allIslands);
        summary.summaryRegion = region;
        summary.isRegionSummary = function () { return true; };
        summary.name = ko.pureComputed(() => `${region.name()} - ${view.texts.allIslands.name()}`);
        summary.sessionExtendedName = summary.name;
        this.allIslands.defineCombinedTotals(summary, region);
        return summary;
    }

    create(name, session) {
        if (name == null) {
            if (this.islandExists())
                return;

            name = this.islandNameInput();
        }

        if (this.serverNamesMap.has(name) && this.serverNamesMap.get(name).name() == name)
            return;

        var island = new Island(this.params, new Storage(name), true, session);
        view.islands.push(island);
        this.sortIslands();

        if (this.showIslandOnCreation.checked())
            view.island(island);

        this.serverNamesMap.set(name, island);
        var removedCandidates = this.islandCandidates.remove(i => !isNaN(this.compareNames(i.name, name)));
        for (var c of removedCandidates) {
            this.unusedNames.delete(c.name);
            this.serverNamesMap.set(c.name, island);
        }

        if (name == this.islandNameInput())
            this.islandNameInput(null);
    }

    delete(island) {
        if (island == null)
            island = view.island();

        if (island.name() == ALL_ISLANDS || island.isAllIslands())
            return;

        if (view.island() == island)
            view.island(view.islands()[0]);

        if (view.tradeManager) {
            view.tradeManager.islandDeleted(island);
        }

        for (var a of island.assetsMap.values())
            if (a instanceof NamedElement)
                a.delete();

        view.islands.remove(island);
        island.session.deleteIsland(island);
        if (localStorage)
            localStorage.removeItem(island.name());

        for (var entry of this.serverNamesMap.entries()) {
            if (entry[1] == island)
                this.serverNamesMap.set(entry[0], null);
        }

        this.serverNamesMap.delete(island.name());
        this.unusedNames.add(island.name());
        this.islandCandidates.push({ name: island.name(), session: island.session });
        this.sortUnusedNames();
    }

    rename(island, name) {
        if (this.islandExists())
            return;

        if (this.serverNamesMap.has(name) && this.serverNamesMap.get(name).name() == name)
            return;

        for (var entry of this.serverNamesMap.entries()) {
            if (entry[1] == island)
                this.serverNamesMap.set(entry[0], null);
        }

        this.serverNamesMap.delete(island.name());
        this.unusedNames.add(island.name());
        this.islandCandidates.push({ name: island.name(), session: island.session });

        island.name(name);
        this.sortIslands();

        this.serverNamesMap.set(name, island);
        var removedCandidates = this.islandCandidates.remove(i => !isNaN(this.compareNames(i.name, name)));
        for (var c of removedCandidates) {
            this.unusedNames.delete(c.name);
            this.serverNamesMap.set(c.name, island);
        }

        this.islandNameInput(null);
        this.sortUnusedNames();
    }

    startRename(island) {
        if (island.isAllIslands())
            return;

        this.renameIsland(island);
        this.islandNameInput(island.name());
        $('#island-rename-dialog').modal("show");
    }

    deleteCandidate(candidate) {
        this.unusedNames.delete(candidate.name);
        this.islandCandidates.remove(candidate);
    }

    getByName(name) {
        return name == ALL_ISLANDS ? this.allIslands : this.serverNamesMap.get(name);
    }

    registerName(name, session) {
        if (name == ALL_ISLANDS || this.serverNamesMap.has(name))
            return;

        if (this.unusedNames.has(name))
            return;

        var island = null;
        var bestMatch = 0;

        for (var isl of view.islands()) {
            var match = this.compareNames(isl.name(), name);
            if (!isNaN(match) && match > bestMatch) {
                island = isl;
                bestMatch = match;
            }
        }

        if (island) {
            this.serverNamesMap.set(name, island);
            var removedCandidates = this.islandCandidates.remove(i => i.name === name);
            for (var c of removedCandidates)
                this.unusedNames.delete(c.name);
            return;
        }

        this.islandCandidates.push({ name: name, session: session });
        this.unusedNames.add(name);
        this.sortUnusedNames();
    }

    compareNames(name1, name2) {
        var totalLength = Math.max(name1.length, name2.length);
        var minLcsLength = totalLength - Math.round(-0.677 + 1.51 * Math.log(totalLength));
        var lcsLength = this.lcsLength(name1, name2);

        if (lcsLength >= minLcsLength)
            return lcsLength / totalLength;
        else
            return NaN;
    }

    sortIslands() {
        view.islands.sort((a, b) => {
            if (a.isAllIslands() || a.name() == ALL_ISLANDS)
                return -Infinity;
            else if (b.isAllIslands() || b.name() == ALL_ISLANDS)
                return Infinity;

            var sIdxA = view.sessions.indexOf(a.session);
            var sIdxB = view.sessions.indexOf(b.session);

            if (sIdxA == sIdxB) {
                return a.name().localeCompare(b.name());
            } else {
                return sIdxA - sIdxB;
            }
        });
    }

    sortUnusedNames() {
        this.islandCandidates.sort((a, b) => {
            var sIdxA = view.sessions.indexOf(a.session);
            var sIdxB = view.sessions.indexOf(b.session);

            if (sIdxA == sIdxB) {
                return a.name.localeCompare(b.name);
            } else {
                return sIdxA - sIdxB;
            }
        });
    }

    // Function to find length of Longest Common Subsequence of substring
    // X[0..m-1] and Y[0..n-1]
    // From https://www.techiedelight.com/longest-common-subsequence/
    lcsLength(X, Y) {
        var m = X.length, n = Y.length;

        // lookup table stores solution to already computed sub-problems
        // i.e. lookup[i][j] stores the length of LCS of substring
        // X[0..i-1] and Y[0..j-1]
        var lookup = [];
        for (var i = 0; i <= m; i++)
            lookup.push(new Array(n + 1).fill(0));

        // fill the lookup table in bottom-up manner
        for (var i = 1; i <= m; i++) {
            for (var j = 1; j <= n; j++) {
                // if current character of X and Y matches
                if (X[i - 1] == Y[j - 1])
                    lookup[i][j] = lookup[i - 1][j - 1] + 1;

                // else if current character of X and Y don't match
                else
                    lookup[i][j] = Math.max(lookup[i - 1][j], lookup[i][j - 1]);
            }
        }

        // LCS will be last entry in the lookup table
        return lookup[m][n];
    }
}

