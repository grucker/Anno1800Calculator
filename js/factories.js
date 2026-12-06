// @ts-check
import { ACCURACY, EPSILON, createIntInput, createFloatInput, NamedElement } from './util.js'
import { Workforce, WorkforceDemand } from './population.js'
import { ExtraGoodProductionList, Demand} from './production.js'
import { TradeList, ContractList } from './trade.js'

var ko = require("knockout");

export class Consumer extends NamedElement {
    constructor(config, assetsMap, island) {
        super(config);

        this.island = island;

        if (config.region)
            this.region = assetsMap.get(config.region);

        this.items = [];
        this.inputDemandsMap = new Map();
        this.inputDemands = ko.observableArray([]);
        this.workforceDemand = null;

        this.boost = ko.observable(1);
        this.editable = ko.observable(false);
        this.initExistingBuildings();
        this.lockDLCIfSet(this.existingBuildings);

        this.initAmounts();

        this.notes = ko.observable("");
    }

    // public buildings and power plants: amounts follow the built count
    // factories override this (see Factory.initFactoryAmounts)
    initAmounts() {
        this.inputAmountByExistingBuildings = ko.computed(() => {
            return this.existingBuildings() * this.boost() * this.tpmin;
        });

        this.inputAmount = ko.pureComputed(() => this.inputAmountByExistingBuildings());

        this.buildings = ko.computed(() => this.inputAmount() / this.tpmin / this.boost()).extend({ deferred: true });
        this.lockDLCIfSet(this.buildings);
    }

    initExistingBuildings() {
        this.existingBuildings = createIntInput(0, 0).extend({ deferred: true });
    }

    getInputs() {
        return this.inputs || [];
    }

    referenceProducts(assetsMap) {
        if (this.inputs)
            this.inputs.forEach(i => i.product = assetsMap.get(i.Product));
        this.availableItems = ko.pureComputed(() => this.items.filter(i => i.available()));

        this.inputDemandsSubscription = ko.computed(() => {
            if (!this.inputs)
                return;

            var amount = this.inputAmount();

            var inputs = new Map();
            this.inputs.forEach(i => { inputs.set(i.Product, i.Amount) });
            var items = this.items.filter(item => item.replacements && item.checked()).sort((a, b) => a.item.guid - b.item.guid);
            for (var item of items) {
                for (var replacement of item.replacements) {
                    if (inputs.has(replacement[0])) {
                        var factor = inputs.get(replacement[0]);
                        inputs.delete(replacement[0]);
                        if (replacement[1])
                            inputs.set(replacement[1], factor);
                    }
                }
            }

            var map = new Map();
            var demands = [];
            for (var guid of inputs.keys()) {
                var p = assetsMap.get(guid);

                if (p.isAbstract)
                    continue;

                var d = this.inputDemandsMap.get(guid)
                if (d) {
                    map.set(guid, d);
                    demands.push(d)
                    this.inputDemandsMap.delete(guid);
                    d.updateAmount(amount);
                } else {
                    d = new Demand({
                        guid: guid,
                        consumer: this,
                        factor: inputs.get(guid),
                    }, assetsMap);
                    d.updateAmount(amount);
                    demands.push(d);
                    map.set(guid, d);
                }
            }

            for (var d of this.inputDemandsMap.values())
                d.factory().remove(d);

            this.inputDemandsMap = map;
            this.inputDemands(demands);
        });
    }


    createWorkforceDemand(assetsMap) {
        for (let m of this.maintenances || []) {
            let a = assetsMap.get(m.Product);
            if (a instanceof Workforce) {
                this.workforceDemand = new WorkforceDemand($.extend({ factory: this, workforce: a }, m));


                this.workforceDemandSubscription = ko.computed(() => {

                // for workforce replacement, the last applied item matters
                let items = this.items.filter(item => item.replacingWorkforce && item.replacingWorkforce != a && item.checked()).sort((a, b) => b.item.guid - a.item.guid);
                if(items.length)
                    this.workforceDemand.updateWorkforce(items[0].replacingWorkforce)
                else
                    this.workforceDemand.updateWorkforce(null);
                    

                
                });
                this.buildings.subscribe(val => this.workforceDemand.updateAmount(Math.max(val, this.buildings())));
            }
        }
        return null;
    }

    getRegionExtendedName() {
        if (!this.forceRegionExtendedName && (!this.region || !this.product || this.product.factories.length <= 1))
            return this.name();

        return `${this.name()} (${this.region.name()})`;
    }

    getIcon() {
        return this.icon;
    }

    updateAmount() {

    }

    applyConfigGlobally() {
        for (var isl of view.islands()) {
            if (this.region && isl.region && this.region != isl.region)
                continue;

            var other = isl.assetsMap.get(this.guid);

            for (var i = 0; i < this.items.length; i++)
                other.items[i].checked(this.items[i].checked());

            if (this.workforceDemand && this.workforceDemand.percentBoost)
                other.workforceDemand.percentBoost(this.workforceDemand.percentBoost());
        }
    }
}

export class Module extends Consumer {
    constructor(config, assetsMap, island) {
        super(config, assetsMap, island);
        this.checked = ko.observable(false);
        this.lockDLCIfSet(this.checked);
        this.visible = ko.pureComputed(() => !!config && this.available());
    }
}

export class PublicConsumerBuilding extends Consumer {
    constructor(config, assetsMap, island) {
        super(config, assetsMap, island);

        this.needs = [];

        this.visible = ko.computed(() => {
            if (!this.available())
                return false;

            if (this.region && this.island.region && this.region != this.island.region)
                return false;

            return true;
        });
    }
}

export class PowerPlant extends PublicConsumerBuilding {
    constructor(config, assetsMap, island) {
        super(config, assetsMap, island);

        this.percentBoost = createIntInput(100, 1);
        this.percentBoost.subscribe((val) => {
            this.boost(val / 100);
        });
    }

    applyConfigGlobally() {
        super.applyConfigGlobally();

        for (var isl of view.islands()) {
            if (this.region && isl.region && this.region != isl.region)
                continue;

            var other = isl.assetsMap.get(this.guid);

            // only update new attributes of this child classe
            other.percentBoost(this.percentBoost());
        }
    }
}

export class Buff extends NamedElement {
    constructor(config, assetsMap) {
        super(config);

        this.visible = ko.pureComputed(() => this.available());
    }
}

/**
 * One entry in a building section, e.g. "Charcoal Kiln, 4 built, 150%".
 * A building type (Factory) can have several instances.
 */
export class FactoryInstance {
    /**
     * @param {Factory} factory
     * @param {{id?: number, existingBuildings?: number, percentBoost?: number}} config
     */
    constructor(factory, config = {}) {
        this.factory = factory;
        this.id = config.id != null ? config.id : factory.nextInstanceId();
        this.existingBuildings = createIntInput(parseInt(config.existingBuildings) || 0, 0);
        this.percentBoost = createIntInput(config.percentBoost != null ? parseInt(config.percentBoost) : 100, 1);
        this.boost = ko.pureComputed(() => parseInt(this.percentBoost()) / 100);
        this.workforcePercentBoost = createIntInput(config.workforcePercentBoost != null ? parseInt(config.workforcePercentBoost) : 100, 0);

        // t/min of the main product without extra goods, from built buildings only
        this.inputAmount = ko.pureComputed(() => (parseInt(this.existingBuildings()) || 0) * this.boost() * factory.tpmin);
        this.outputAmount = ko.pureComputed(() => this.inputAmount() * factory.extraGoodFactor());

        /** @type {WorkforceDemand|null} */
        this.workforceDemand = null;
        if (factory.workforceMaintenance)
            this.attachWorkforce(factory.workforceMaintenance);
    }

    /**
     * Workforce of this instance = built x workforce per building x workforce %
     */
    attachWorkforce(maintenance) {
        if (this.workforceDemand)
            return;

        this.workforceDemand = new WorkforceDemand($.extend({ factory: this.factory, instance: this, workforce: maintenance.workforce }, maintenance.config));
        this.workforceSubscription = ko.computed(() => {
            this.workforceDemand.percentBoost(this.workforcePercentBoost());
            this.workforceDemand.updateAmount(parseInt(this.existingBuildings()) || 0);
            this.workforceDemand.updateWorkforce(this.factory.replacingWorkforce());
        });
    }

    dispose() {
        if (this.workforceSubscription)
            this.workforceSubscription.dispose();
        if (this.workforceDemand) {
            this.workforceDemand.amount(0);
            this.workforceDemand.workforce().remove(this.workforceDemand);
        }
    }

    serialize() {
        return {
            id: this.id,
            existingBuildings: parseInt(this.existingBuildings()),
            percentBoost: parseInt(this.percentBoost()),
            workforcePercentBoost: parseInt(this.workforcePercentBoost())
        };
    }
}

export class Factory extends Consumer {
    constructor(config, assetsMap, island) {
        super(config, assetsMap, island);
        this.isFactory = true;

        this.demands = ko.observableArray([]);

        this.tradeList = new TradeList(island, this);

        if (params.tradeContracts && (!this.island.region || this.island.region.guid == 5000000))
            this.contractList = new ContractList(island, this);

        this.extraGoodProductionList = new ExtraGoodProductionList(this);

        // use the history to break the cycle: extra good (lumberjack) -> building materials need (timber) -> production (sawmill) -> production (lumberjack)
        // that cycles between two values by adding a damper
        // [[prev val, timestamp], [prev prev val, timestamp]]
        this.extraGoodProductionHistory = [];
        this.extraGoodProductionAmount = ko.pureComputed(() => {
            var val = this.extraGoodProductionList.checked() ? this.extraGoodProductionList.amount() : 0;


            if (this.extraGoodProductionHistory.length && Math.abs(val - this.extraGoodProductionHistory[0][0]) < ACCURACY)
                return this.extraGoodProductionHistory[0][0];

            var time = new Date();

            if (this.extraGoodProductionHistory.length >= 2) {
                // after initialization, we have this.extraGoodProductionHistory = [val, 0]
                // when the user manually sets it to 0, the wrong value is propagated
                // restrict to cycles triggered by automatic updates, i.e. update interval < 200 ms
                if (Math.abs(this.extraGoodProductionHistory[1][0] - val) < ACCURACY && this.extraGoodProductionHistory[1][0] !== 0 && time - this.extraGoodProductionHistory[1][1] < 200)
                    val = (val + this.extraGoodProductionHistory[0][0]) / 2;
            }

            this.extraGoodProductionHistory.unshift([val, time]);
            if (this.extraGoodProductionHistory.length > 2)
                this.extraGoodProductionHistory.pop();
            return val;
        }).extend({ deferred: true });

        this.totalDemands = ko.pureComputed(() => {
            var sum = 0;
            this.demands().forEach(d => {
                sum += d.amount();
            });

            sum += this.tradeList.inputAmount();

            if (this.contractList)
                sum += this.contractList.inputAmount();

            return sum;
        });

        this.externalProduction = ko.pureComputed(() => {
            var sum = 0;

            sum += this.tradeList.outputAmount();
            sum += this.extraGoodProductionAmount();

            if (this.contractList)
                sum += this.contractList.outputAmount();

            return sum;
        });

        this.inputAmountByExtraGoods = ko.observable(0);

        // productivity of the type = productivity of its first instance
        this.percentBoost = ko.pureComputed({
            read: () => {
                var inst = this.instances()[0];
                return inst ? inst.percentBoost() : 100;
            },
            write: val => {
                var inst = this.instances()[0];
                if (inst)
                    inst.percentBoost(val);
                else if (isFinite(parseInt(val)) && parseInt(val) !== 100)
                    this.addInstance({ percentBoost: val });
            }
        });
        this.percentBoost.subscribe((val) => {
            this.boost(val / 100);
        });

        if (config.canClip)
            this.clipped = ko.observable(false);

        if (this.module) {
            this.module = assetsMap.get(this.module);
            this.moduleChecked = ko.observable(false);
            this.module.lockDLCIfSet(this.moduleChecked);
            var workforceUpgrade = this.module.workforceAmountUpgrade ? this.module.workforceAmountUpgrade.Value : 0;
            this.moduleChecked.subscribe(checked => {
                if (checked) {
                    this.percentBoost(parseInt(this.percentBoost()) + this.module.productivityUpgrade);
                    if (this.workforceDemand)
                        this.workforceDemand.percentBoost(this.workforceDemand.percentBoost() + workforceUpgrade);
                } else {
                    var val = Math.max(1, parseInt(this.percentBoost()) - this.module.productivityUpgrade);
                    this.percentBoost(val);

                    if (this.workforceDemand)
                        this.workforceDemand.percentBoost(Math.max(0, this.workforceDemand.percentBoost() - workforceUpgrade));
                }
            });
            this.moduleExtraGoods = ko.pureComputed(() => this.moduleChecked() ? this.builtInputAmount() / this.module.additionalOutputCycle : 0);
            //moduleDemand created in this.referenceProducts
        }

        if (this.fertilizerModule) {
            this.fertilizerModule = assetsMap.get(this.fertilizerModule);
            this.fertilizerModuleChecked = ko.observable(false);
            this.fertilizerModule.lockDLCIfSet(this.fertilizerModuleChecked);
            this.fertilizerModuleChecked.subscribe(checked => {
                if (checked) {
                    this.percentBoost(parseInt(this.percentBoost()) + this.fertilizerModule.productivityUpgrade);
                } else {
                    var val = Math.max(1, parseInt(this.percentBoost()) - this.fertilizerModule.productivityUpgrade);
                    this.percentBoost(val);
                }
            });
            this.fertilizerModuleExtraGoods = ko.pureComputed(() => this.fertilizerModuleChecked() ? this.builtInputAmount() / this.fertilizerModule.additionalOutputCycle : 0);
            //fertilizerModuleDemand created in this.referenceProducts
        }

        if (config.palaceBuff) {
            this.palaceBuff = assetsMap.get(config.palaceBuff);
            this.palaceBuffChecked = ko.observable(false);
            this.palaceBuff.lockDLCIfSet(this.palaceBuffChecked);

            this.palaceBuffExtraGoods = ko.pureComputed(() => {
                if (!this.palaceBuffChecked())
                    return 0;
                var f = this.clipped && this.clipped() ? 2 : 1;
                return f * this.builtInputAmount() / this.palaceBuff.additionalOutputCycle;
            });
        }

        if (config.setBuff) {
            this.setBuff = assetsMap.get(config.setBuff);
            this.setBuffChecked = ko.observable(false);
            this.setBuff.lockDLCIfSet(this.setBuffChecked);

            this.setBuffExtraGoods = ko.pureComputed(() => {
                if (!this.setBuffChecked())
                    return 0;
                return this.builtInputAmount() / this.setBuff.additionalOutputCycle;
            });
        }

        this.extraGoodFactor = ko.computed(() => {
            var factor = 1;

            for (var m of ["module", "fertilizerModule"]) {
                var module = this[m];
                var checked = this[m + "Checked"];

                if (module && checked() && module.additionalOutputCycle)
                    factor += 1 / module.additionalOutputCycle;
            }

            if (this.palaceBuff && this.palaceBuffChecked())
                factor += (this.clipped && this.clipped() ? 2 : 1) / this.palaceBuff.additionalOutputCycle;

            if (this.setBuff && this.setBuffChecked())
                factor += 1 / this.setBuff.additionalOutputCycle;

            if (this.extraGoodProductionList && this.extraGoodProductionList.selfEffecting && this.extraGoodProductionList.checked())
                for (var e of this.extraGoodProductionList.selfEffecting())
                    if (e.item.checked())
                        factor += (this.clipped && this.clipped() ? 2 : 1) * (e.Amount || 1) / e.additionalOutputCycle;

            return factor;
        });

        this.initFactoryAmounts();

        this.isHighlightedAsMissing = ko.pureComputed(() => {
            if (!view.settings.missingBuildingsHighlight.checked())
                return false;

            return this.buildings() > this.existingBuildings() + ACCURACY;
        });
        if(this.extraGoodProductionList)
            this.extraGoodsDisplayAmount = ko.pureComputed(() => this.extraGoodProductionList.checked() ? this.extraGoodProductionList.nonZero().reduce((a, b) => a + b.amount(), 0) : 0)

        this.visible = ko.computed(() => {
            if (!this.available())
                return false;

            if (Math.abs(this.inputAmount()) > EPSILON ||
                this.totalDemands() > EPSILON ||
                this.externalProduction() > EPSILON ||
                this.existingBuildings() > 0 ||
                this.extraGoodProductionList.amount() > EPSILON)
                return true;

            if (this.region && this.island.region && this.region != this.island.region)
                return false;

            if (view.settings.showAllConstructableFactories.checked())
                return true;

            if (this.editable()) {
                if (this.region && this.island.region)
                    return this.region === this.island.region;

                if (!this.region || this.region.guid === 5000000)
                    return true;

                return false;
            }

            return false;
        });
    }


    initAmounts() {
        // defined in initFactoryAmounts, after the extra good factor and demands exist
    }

    /**
     * Built buildings drive production. Each good's shortfall (demand - supply, see Product)
     * is split among its producers by the demand routed to them, and only a producer that can
     * be built on this island turns its share into demand for its inputs.
     */
    initFactoryAmounts() {
        // output of built instances, t/min
        this.builtInputAmount = ko.pureComputed(() => {
            var sum = 0;
            for (var inst of this.instances())
                sum += inst.inputAmount();
            return sum;
        });
        this.builtOutputAmount = ko.pureComputed(() => this.builtInputAmount() * this.extraGoodFactor());

        this.canBeBuiltOnIsland = !(this.region && this.island.region && this.region !== this.island.region);

        // set in referenceProducts; computeds evaluated before that must still notice when the product is known
        this.productReferenced = ko.observable(false);

        // this producer's share of the good's shortfall, t/min
        this.shortfallOutputAmount = ko.pureComputed(() => {
            if (!this.productReferenced())
                return 0;
            var product = this.product;
            if (!product || !product.shortfall)
                return 0;

            var gap = product.shortfall();
            var demand = product.demand();
            if (gap <= EPSILON || demand <= EPSILON)
                return 0;

            return gap * this.totalDemands() / demand;
        });

        // the shortfall is chained to the inputs through the default producer
        // goods from another region are imported and not chained
        this.shortfallInputAmount = ko.pureComputed(() => this.canBeBuiltOnIsland ? this.shortfallOutputAmount() / this.extraGoodFactor() : 0);

        this.inputAmount = ko.pureComputed(() => this.builtInputAmount() + this.shortfallInputAmount());
        this.outputAmount = ko.pureComputed(() => this.builtOutputAmount() + this.shortfallOutputAmount());

        // built buildings plus the buildings at the first instance's productivity it would take to close the shortfall
        this.buildings = ko.computed(() => this.existingBuildings() + this.shortfallInputAmount() / this.tpmin / this.boost()).extend({ deferred: true });
        this.lockDLCIfSet(this.buildings);

        this.overProduction = ko.pureComputed(() => this.productReferenced() && this.product.shortfall ? Math.max(0, -this.product.shortfall()) : 0);
        this.substitutableOutputAmount = ko.pureComputed(() => this.productReferenced() && this.product.shortfall ? Math.max(0, this.product.shortfall()) : 0);
    }

    createWorkforceDemand(assetsMap) {
        for (let m of this.maintenances || []) {
            let a = assetsMap.get(m.Product);
            if (a instanceof Workforce) {
                this.workforceMaintenance = { workforce: a, config: m };

                // for workforce replacement, the last applied item matters
                this.replacingWorkforce = ko.pureComputed(() => {
                    let items = this.items.filter(item => item.replacingWorkforce && item.replacingWorkforce != a && item.checked()).sort((a, b) => b.item.guid - a.item.guid);
                    return items.length ? items[0].replacingWorkforce : null;
                });

                // settings shown in the dialog act on the first instance
                var factory = this;
                this.workforceDemand = {
                    factory: this,
                    defaultWorkforce: a,
                    Amount: m.Amount,
                    percentBoost: ko.pureComputed({
                        read: () => {
                            var inst = factory.instances()[0];
                            return inst ? inst.workforcePercentBoost() : 100;
                        },
                        write: val => {
                            var inst = factory.instances()[0];
                            if (inst)
                                inst.workforcePercentBoost(val);
                            else if (isFinite(parseInt(val)) && parseInt(val) !== 100)
                                factory.addInstance({ workforcePercentBoost: val });
                        }
                    }),
                    amount: ko.pureComputed(() => {
                        var sum = 0;
                        for (var inst of factory.instances())
                            if (inst.workforceDemand)
                                sum += inst.workforceDemand.amount();
                        return sum;
                    }),
                    workforce: ko.pureComputed(() => factory.replacingWorkforce() || a)
                };

                for (var inst of this.instances())
                    inst.attachWorkforce(this.workforceMaintenance);
            }
        }
        return null;
    }

    initExistingBuildings() {
        /** @type {KnockoutObservableArray<FactoryInstance>} */
        this.instances = ko.observableArray([]);
        this.instanceIdCounter = 0;

        // built buildings of the type = sum over its instances
        // writing sets the total by changing the first instance
        this.existingBuildings = ko.pureComputed({
            read: () => {
                var sum = 0;
                for (var inst of this.instances())
                    sum += parseInt(inst.existingBuildings()) || 0;
                return sum;
            },
            write: val => {
                val = parseInt(val);
                if (!isFinite(val))
                    return;

                var insts = this.instances();
                if (!insts.length) {
                    if (val > 0)
                        this.addInstance({ existingBuildings: val });
                    return;
                }

                var others = 0;
                for (var i = 1; i < insts.length; i++)
                    others += parseInt(insts[i].existingBuildings()) || 0;
                insts[0].existingBuildings(Math.max(0, val - others));
            }
        }).extend({ deferred: true });
    }

    nextInstanceId() {
        return ++this.instanceIdCounter;
    }

    /**
     * @param {{id?: number, existingBuildings?: number, percentBoost?: number}} config
     * @returns {FactoryInstance}
     */
    addInstance(config = {}) {
        var inst = new FactoryInstance(this, config);
        this.instanceIdCounter = Math.max(this.instanceIdCounter, inst.id);
        this.instances.push(inst);
        return inst;
    }

    removeInstance(inst) {
        this.instances.remove(inst);
        inst.dispose();
    }

    /**
     * Replace all instances, e.g. when loading a save
     * @param {Array<{id?: number, existingBuildings?: number, percentBoost?: number}>} configs
     */
    loadInstances(configs) {
        for (var old of this.instances())
            old.dispose();
        var insts = [];
        for (var c of (configs || [])) {
            var inst = new FactoryInstance(this, c);
            this.instanceIdCounter = Math.max(this.instanceIdCounter, inst.id);
            insts.push(inst);
        }
        this.instances(insts);
    }

    serializeInstances() {
        return this.instances().map(i => i.serialize());
    }

    getOutputs() {
        return this.outputs || [];
    }

    referenceProducts(assetsMap) {
        // product first: the input demands created in super.referenceProducts depend on its shortfall
        this.getOutputs().forEach(i => i.product = assetsMap.get(i.Product));
        this.product = this.getProduct();
        this.productReferenced(!!this.product);
        super.referenceProducts(assetsMap);
        if (!this.icon)
            this.icon = this.product.icon;

        for (var m of ["module", "fertilizerModule"]) {
            var module = this[m];

            if (module) {
                this[m + "Demand"] = new Demand({ guid: module.getInputs()[0].Product, consumer: this, module: module }, assetsMap);
            }
        }

        // module inputs (e.g. fertilizer) come from built buildings only
        this.buildingSubscription = ko.computed(() => {
            var b = this.existingBuildings();

            for (var m of ["module", "fertilizerModule"]) {
                var module = this[m];
                var checked = this[m + "Checked"];
                var demand = this[m + "Demand"];

                if (module)
                    if (checked())
                        demand.updateAmount(b * module.tpmin);
                    else
                        demand.updateAmount(0);
            }
        });

    }

    getProduct() {
        return this.getOutputs()[0] ? this.getOutputs()[0].product : null;
    }

    getIcon() {
        return this.getProduct() ? this.getProduct().icon : super.getIcon();
    }

    incrementBuildings() {
        if (this.buildings() <= 0 || parseInt(this.percentBoost()) <= 1)
            return;

        var minBuildings = Math.ceil(this.buildings() * parseInt(this.percentBoost()) / (parseInt(this.percentBoost()) - 1));
        let nextBoost = Math.ceil(parseInt(this.percentBoost()) * this.buildings() / minBuildings)
        this.percentBoost(Math.min(nextBoost, parseInt(this.percentBoost()) - 1));
    }

    decrementBuildings() {
        let currentBuildings = Math.ceil(this.buildings() * 100) / 100;
        var nextBuildings = Math.floor(currentBuildings);
        if (nextBuildings <= 0)
            return;

        if (currentBuildings - nextBuildings < 0.01)
            nextBuildings = Math.floor(nextBuildings - 0.01);
        var nextBoost = Math.ceil(100 * this.boost() * this.buildings() / nextBuildings);
        if (nextBoost - parseInt(this.percentBoost()) < 1)
            nextBoost = parseInt(this.percentBoost()) + 1;
        this.percentBoost(nextBoost);
    }

    incrementPercentBoost() {
        this.percentBoost(parseInt(this.percentBoost()) + 1);
    }

    decrementPercentBoost() {
        this.percentBoost(parseInt(this.percentBoost()) - 1);
    }

    add(demand) {
        this.demands.push(demand);
        this.updateAmount();
    }

    remove(demand) {
        this.demands.remove(demand);
        this.updateAmount();
    }

    applyConfigGlobally() {
        for (var isl of view.islands()) {
            if (this.region && isl.region && this.region != isl.region)
                continue;

            var other = isl.assetsMap.get(this.guid);

            for (var i = 0; i < this.items.length; i++)
                other.items[i].checked(this.items[i].checked());

            if (this.clipped)
                other.clipped(this.clipped());

            for (var m of ["module", "fertilizerModule"]) {
                var checked = this[m + "Checked"];
                if (checked())
                    other[m + "Checked"](checked());
            }

            if (this.palaceBuffChecked)
                other.palaceBuffChecked(this.palaceBuffChecked());

            if (this.setBuffChecked)
                other.setBuffChecked(this.setBuffChecked());

            if (this.workforceDemand && this.workforceDemand.percentBoost)
                other.workforceDemand.percentBoost(this.workforceDemand.percentBoost());

            // set boost after modules
            other.percentBoost(this.percentBoost());
        }
    }
}
