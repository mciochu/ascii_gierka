export type StorageType = "stockpile" | "granary" | "armory";
export type ResourceId =
  | "wood" | "stone" | "iron" | "pitch" | "wheat" | "flour" | "hops" | "beer" | "cows"
  | "apples" | "cheese" | "meat" | "bread"
  | "bow" | "crossbow" | "spear" | "pike" | "mace" | "sword" | "leatherArmor" | "plateArmor";

export interface ResourceDefinition {
  name: string;
  storage: StorageType;
  stackSize: number;
  buyPrice: number;
  sellPrice: number;
  food?: boolean;
}

export const RESOURCE_DEFINITIONS: Record<ResourceId, ResourceDefinition> = {
  wood: { name: "Drewno", storage: "stockpile", stackSize: 10, buyPrice: 12, sellPrice: 6 },
  stone: { name: "Kamień", storage: "stockpile", stackSize: 10, buyPrice: 20, sellPrice: 10 },
  iron: { name: "Żelazo", storage: "stockpile", stackSize: 10, buyPrice: 24, sellPrice: 12 },
  pitch: { name: "Smoła", storage: "stockpile", stackSize: 5, buyPrice: 12, sellPrice: 6 },
  wheat: { name: "Pszenica", storage: "stockpile", stackSize: 10, buyPrice: 6, sellPrice: 3 },
  flour: { name: "Mąka", storage: "stockpile", stackSize: 10, buyPrice: 8, sellPrice: 4 },
  hops: { name: "Chmiel", storage: "stockpile", stackSize: 10, buyPrice: 6, sellPrice: 3 },
  beer: { name: "Piwo", storage: "stockpile", stackSize: 5, buyPrice: 8, sellPrice: 4 },
  cows: { name: "Bydło", storage: "granary", stackSize: 5, buyPrice: 0, sellPrice: 0 },
  apples: { name: "Jabłka", storage: "granary", stackSize: 10, buyPrice: 8, sellPrice: 4, food: true },
  cheese: { name: "Ser", storage: "granary", stackSize: 10, buyPrice: 10, sellPrice: 5, food: true },
  meat: { name: "Mięso", storage: "granary", stackSize: 10, buyPrice: 10, sellPrice: 5, food: true },
  bread: { name: "Chleb", storage: "granary", stackSize: 10, buyPrice: 8, sellPrice: 4, food: true },
  bow: { name: "Łuk", storage: "armory", stackSize: 5, buyPrice: 16, sellPrice: 8 },
  crossbow: { name: "Kusza", storage: "armory", stackSize: 5, buyPrice: 28, sellPrice: 14 },
  spear: { name: "Włócznia", storage: "armory", stackSize: 5, buyPrice: 12, sellPrice: 6 },
  pike: { name: "Pika", storage: "armory", stackSize: 5, buyPrice: 18, sellPrice: 9 },
  mace: { name: "Buzdygan", storage: "armory", stackSize: 5, buyPrice: 20, sellPrice: 10 },
  sword: { name: "Miecz", storage: "armory", stackSize: 5, buyPrice: 32, sellPrice: 16 },
  leatherArmor: { name: "Skórzana zbroja", storage: "armory", stackSize: 5, buyPrice: 24, sellPrice: 12 },
  plateArmor: { name: "Zbroja płytowa", storage: "armory", stackSize: 5, buyPrice: 40, sellPrice: 20 }
};

/** Tunable starting balance values; the source specification defines recipes, not construction prices. */
export const STAGE4_BUILD_COSTS: Record<string, { wood: number; stone: number; gold: number }> = {
  stockpile: { wood: 60, stone: 20, gold: 0 }, granary: { wood: 60, stone: 10, gold: 0 }, armory: { wood: 70, stone: 25, gold: 0 },
  woodcutter: { wood: 30, stone: 0, gold: 0 }, quarry: { wood: 50, stone: 10, gold: 0 }, "ox-tether": { wood: 20, stone: 0, gold: 0 },
  "iron-mine": { wood: 45, stone: 15, gold: 0 }, "pitch-worker": { wood: 35, stone: 5, gold: 0 }, market: { wood: 80, stone: 15, gold: 0 },
  hunter: { wood: 25, stone: 0, gold: 0 }, "apple-orchard": { wood: 25, stone: 0, gold: 0 }, "dairy-farm": { wood: 40, stone: 0, gold: 0 },
  "wheat-farm": { wood: 25, stone: 0, gold: 0 }, "hop-farm": { wood: 25, stone: 0, gold: 0 },
  mill: { wood: 60, stone: 15, gold: 0 }, bakery: { wood: 30, stone: 0, gold: 0 }, brewery: { wood: 40, stone: 0, gold: 0 },
  bowyer: { wood: 35, stone: 0, gold: 0 }, poleturner: { wood: 30, stone: 0, gold: 0 }, blacksmith: { wood: 35, stone: 10, gold: 0 },
  tanner: { wood: 35, stone: 0, gold: 0 }, armourer: { wood: 35, stone: 10, gold: 0 }
};

export interface ProductionRecipe {
  name: string;
  workers: number;
  cycleSeconds: number;
  input?: { resource: ResourceId; amount: number };
  output: { resource: ResourceId; amount: number; storage: StorageType };
  byproduct?: { resource: ResourceId; amount: number; everyCycles: number };
  source: "forest" | "stone" | "iron" | "tar" | "oasis" | "deer" | "none";
  sourceRange: number;
  requiresOx?: boolean;
}

export type ProductionType =
  | "woodcutter" | "quarry" | "iron-mine" | "pitch-worker" | "apple-orchard" | "hunter"
  | "dairy-farm" | "wheat-farm" | "mill" | "bakery" | "hop-farm" | "brewery"
  | "bowyer" | "poleturner" | "blacksmith" | "tanner" | "armourer";

export const PRODUCTION_RECIPES: Record<ProductionType, ProductionRecipe> = {
  woodcutter: { name: "Chata drwala", workers: 1, cycleSeconds: 22, output: { resource: "wood", amount: 4, storage: "stockpile" }, source: "forest", sourceRange: 220 },
  quarry: { name: "Kamieniołom", workers: 3, cycleSeconds: 34, output: { resource: "stone", amount: 8, storage: "stockpile" }, source: "stone", sourceRange: 90, requiresOx: true },
  "iron-mine": { name: "Kopalnia żelaza", workers: 2, cycleSeconds: 32, output: { resource: "iron", amount: 4, storage: "stockpile" }, source: "iron", sourceRange: 90 },
  "pitch-worker": { name: "Warsztat smolarza", workers: 1, cycleSeconds: 26, output: { resource: "pitch", amount: 2, storage: "stockpile" }, source: "tar", sourceRange: 90 },
  "apple-orchard": { name: "Sad jabłoni", workers: 1, cycleSeconds: 20, output: { resource: "apples", amount: 4, storage: "granary" }, source: "oasis", sourceRange: 12 },
  hunter: { name: "Chata myśliwego", workers: 1, cycleSeconds: 28, output: { resource: "meat", amount: 3, storage: "granary" }, source: "deer", sourceRange: 230 },
  "dairy-farm": { name: "Farma mleczna", workers: 1, cycleSeconds: 26, output: { resource: "cheese", amount: 2, storage: "granary" }, byproduct: { resource: "cows", amount: 1, everyCycles: 3 }, source: "oasis", sourceRange: 12 },
  "wheat-farm": { name: "Farma pszenicy", workers: 1, cycleSeconds: 30, output: { resource: "wheat", amount: 4, storage: "stockpile" }, source: "oasis", sourceRange: 12 },
  mill: { name: "Młyn", workers: 3, cycleSeconds: 16, input: { resource: "wheat", amount: 1 }, output: { resource: "flour", amount: 1, storage: "stockpile" }, source: "none", sourceRange: 0 },
  bakery: { name: "Piekarnia", workers: 1, cycleSeconds: 12, input: { resource: "flour", amount: 1 }, output: { resource: "bread", amount: 8, storage: "granary" }, source: "none", sourceRange: 0 },
  "hop-farm": { name: "Farma chmielu", workers: 1, cycleSeconds: 30, output: { resource: "hops", amount: 2, storage: "stockpile" }, source: "oasis", sourceRange: 12 },
  brewery: { name: "Browar", workers: 1, cycleSeconds: 18, input: { resource: "hops", amount: 1 }, output: { resource: "beer", amount: 2, storage: "stockpile" }, source: "none", sourceRange: 0 },
  bowyer: { name: "Łuczarz", workers: 1, cycleSeconds: 26, input: { resource: "wood", amount: 2 }, output: { resource: "bow", amount: 1, storage: "armory" }, source: "none", sourceRange: 0 },
  poleturner: { name: "Drzewcarz", workers: 1, cycleSeconds: 20, input: { resource: "wood", amount: 1 }, output: { resource: "spear", amount: 1, storage: "armory" }, source: "none", sourceRange: 0 },
  blacksmith: { name: "Kowal", workers: 1, cycleSeconds: 34, input: { resource: "iron", amount: 1 }, output: { resource: "mace", amount: 1, storage: "armory" }, source: "none", sourceRange: 0 },
  tanner: { name: "Garbarz", workers: 1, cycleSeconds: 28, input: { resource: "cows", amount: 1 }, output: { resource: "leatherArmor", amount: 1, storage: "armory" }, source: "none", sourceRange: 0 },
  armourer: { name: "Płatnerz", workers: 1, cycleSeconds: 34, input: { resource: "iron", amount: 2 }, output: { resource: "plateArmor", amount: 1, storage: "armory" }, source: "none", sourceRange: 0 }
};

export const PRODUCTION_VARIANTS:Partial<Record<ProductionType,readonly ResourceId[]>>={bowyer:["bow","crossbow"],poleturner:["spear","pike"],blacksmith:["mace","sword"]};
export function productionOutput(type:ProductionType,variant?:ResourceId):ResourceId{
 const recipe=PRODUCTION_RECIPES[type];return variant&&PRODUCTION_VARIANTS[type]?.includes(variant)?variant:recipe.output.resource;
}
export function productionCycle(type:ProductionType,variant?:ResourceId){
 const recipe=PRODUCTION_RECIPES[type];return {...recipe,output:{...recipe.output,resource:productionOutput(type,variant)}};
}

/** A completed batch has identical quantities in both runtimes. Transport is an adapter. */
export function productionBatch(type:ProductionType,cycle:number,variant?:ResourceId):{resource:ResourceId;amount:number}[]{
 const recipe=productionCycle(type,variant);
 const outputs=[{resource:recipe.output.resource,amount:recipe.output.amount}];
 if(recipe.byproduct&&cycle%recipe.byproduct.everyCycles===0)outputs.push({resource:recipe.byproduct.resource,amount:recipe.byproduct.amount});
 return outputs;
}
export function marketQuote(resource:ResourceId,quantity:number,direction:"buy"|"sell"):number|undefined{
 if(![1,5].includes(quantity)||!["buy","sell"].includes(direction)||!Object.hasOwn(RESOURCE_DEFINITIONS,resource))return;
 const r=RESOURCE_DEFINITIONS[resource];if(!r.buyPrice||!r.sellPrice)return;
 return quantity*(direction==="buy"?r.buyPrice:r.sellPrice);
}
