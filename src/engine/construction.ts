import {stockpileBaySize} from "./storage-layout.ts";
/** Physical construction and registration rules shared by every game controller. */
import type {GameEntity} from "./world.ts";
type EntityState=Pick<GameEntity,"id"|"kind"|"x"|"y"|"health"|"team"|"fortificationKind"|"gridCol"|"gridRow"|"crenellated"|"structureType"|"footprintCol"|"footprintRow"|"footprintWidth"|"footprintHeight"|"storageParentId">;
import {isDiggableTerrain,tileAt,worldToCell,worldPositionForCell,type WorldGrid,type WorldPoint} from "./grid.ts";
import {buildingAllowedTerrainForId,buildingPlacementSpec,resolveFootprintPlacement,type FootprintPlacement} from "./placement.ts";
import {PRODUCTION_RECIPES,storageModuleCapacity,storageBuildCost,removeStorage,withdrawResource,getAvailableResourceTotal,type ResourceId,type StorageType,type ProductionType} from "./logistics.ts";
import {addStorageBuilding,addWorksite,removeWorksite,setHovelCapacity,calculateFearFactor,syncPopulationCounters,syncResourceCounters,type SimulationState} from "./simulation.ts";
import {MATCH_BUILDINGS,canonicalBuildingId,type Stock} from "./game-definitions.ts";
import {buildingCost,costRows,shortageMessage} from "./action-costs.ts";
import {constructionShortage,constructionAllowed,type BuildAllowance} from "./construction-rules.ts";
import {canPlaceFortification,type FortificationKind} from "./fortifications.ts";
export const FORTIFICATION_BUILDING_IDS=["wall-high","wall-low","crenellations","gate-small","gate-large","moat-plan","bridge","drawbridge"] as const;
const STORAGE_TYPES:Record<string,StorageType>={stockpile:"stockpile",granary:"granary",armory:"armory"};
export interface ConstructionRecord {wood:number;stone:number;gold:number;housing?:number;worksiteId?:string;fearObjectId?:string;storageId?:string;storageModuleId?:string;storageModuleSlots?:number}
export function attachConstruction(simulation:SimulationState,building:EntityState,type:string,source?:WorldPoint):Partial<ConstructionRecord>{
 const record:Partial<ConstructionRecord>={};
 const storage=STORAGE_TYPES[type];
 if(storage){
  if(!simulation.logistics.storages.some(s=>s.id===building.id)&&!addStorageBuilding(simulation,{id:building.id,type:storage,x:building.x,y:building.y,capacitySlots:storageModuleCapacity(storage),layoutVersion:2,moduleCount:0,inventory:{}}))throw Error("Nie udało się utworzyć magazynu.");
  record.storageId=building.id;
 }else if(type==="ox-tether"){
  const quarry=simulation.worksites.filter(s=>s.productionType==="quarry").sort((a,b)=>Math.hypot(a.x-building.x,a.y-building.y)-Math.hypot(b.x-building.x,b.y-building.y))[0];
  if(!quarry)throw Error("Najpierw postaw kamieniołom.");
  addWorksite(simulation,{id:building.id,kind:"production",requiredWorkers:1,workerIds:[],x:building.x,y:building.y,oxTetherFor:quarry.id});record.worksiteId=building.id;
 }else if(Object.hasOwn(PRODUCTION_RECIPES,type)){
  const productionType=type as ProductionType,recipe=PRODUCTION_RECIPES[productionType];
  addWorksite(simulation,{id:building.id,kind:"production",requiredWorkers:recipe.workers,workerIds:[],enabled:true,x:building.x,y:building.y,productionType,productionProgress:0,inputBuffer:{},sourceRequired:["forest","deer"].includes(recipe.source),sourceX:source?.x,sourceY:source?.y});record.worksiteId=building.id;
 }else if(type==="hovel"){setHovelCapacity(simulation,1);record.housing=8;}
 else if(type==="stables"){
  addWorksite(simulation,{id:building.id,kind:"stable",requiredWorkers:0,workerIds:[],x:building.x,y:building.y});record.worksiteId=building.id;
 }
 else if(type==="chapel"||type==="church"||type==="cathedral"){
  addWorksite(simulation,{id:building.id,kind:"religion",requiredWorkers:1,workerIds:[],x:building.x,y:building.y,buildingType:type});record.worksiteId=building.id;
 }else if(type==="inn"){
  addWorksite(simulation,{id:building.id,kind:"inn",requiredWorkers:1,workerIds:[],x:building.x,y:building.y});record.worksiteId=building.id;
 }else if(type==="well"||type==="water-pot"||type==="apothecary"){
  addWorksite(simulation,{id:building.id,kind:"service",requiredWorkers:1,workerIds:[],x:building.x,y:building.y,serviceType:type});record.worksiteId=building.id;
 }else if(type==="good"||type==="bad"){
  simulation.fearObjects.push({id:building.id,kind:type,x:building.x,y:building.y});simulation.fear=calculateFearFactor(simulation.fearObjects,simulation.population);record.fearObjectId=building.id;
 }
 syncPopulationCounters(simulation);syncResourceCounters(simulation);return record;
}
export function detachConstruction(simulation:SimulationState,record:Partial<ConstructionRecord>):void{
 if(record.housing)setHovelCapacity(simulation,-1);
 if(record.worksiteId)removeWorksite(simulation,record.worksiteId);
 if(record.storageId)removeStorage(simulation.logistics,record.storageId);
 if(record.fearObjectId){simulation.fearObjects=simulation.fearObjects.filter(o=>o.id!==record.fearObjectId);simulation.fear=calculateFearFactor(simulation.fearObjects,simulation.population);}
 syncPopulationCounters(simulation);syncResourceCounters(simulation);
}
export function spendConstruction(simulation:SimulationState,cost:{wood:number;stone:number;gold:number;pitch?:number}):boolean{
 const resources:[ResourceId,number][]=[["wood",cost.wood],["stone",cost.stone],["pitch",cost.pitch??0]];
 if(simulation.gold<cost.gold||resources.some(([r,n])=>getAvailableResourceTotal(simulation.logistics,r)<n))return false;
 const plan=structuredClone(simulation.logistics);
 for(const [resource,amount] of resources){let remaining=amount;for(const storage of plan.storages){if(remaining<=0)break;remaining-=withdrawResource(storage,resource,remaining);}if(remaining>1e-8)return false;}
 for(const storage of plan.storages){const live=simulation.logistics.storages.find(s=>s.id===storage.id)!;live.inventory=storage.inventory;}
 simulation.gold-=cost.gold;syncResourceCounters(simulation);return true;
}
export function unitInsideFootprint(grid:WorldGrid,entities:readonly EntityState[],placement: FootprintPlacement): boolean {
  const occupied = new Set(placement.cells.map((cell) => cell.row * grid.columns + cell.col));
  return entities.some((entity) => {
    if (entity.kind !== "unit" || entity.health <= 0) return false;
    const tile = worldToCell(grid, entity);
    return !!tile && occupied.has(tile.row * grid.columns + tile.col);
  });
}

export function findProductionSource(grid:WorldGrid,hunting:readonly WorldPoint[],type: ProductionType, point: WorldPoint, usable: (source:WorldPoint)=>boolean=()=>true): WorldPoint | null {
  const recipe = PRODUCTION_RECIPES[type];
  if (recipe.source === "none") return point;
  if (recipe.source === "deer") {
    const nearest = hunting.filter(p=>worldToCell(grid,p)?.walkable&&usable(p)).sort((a, b) => Math.hypot(a.x - point.x, a.y - point.y) - Math.hypot(b.x - point.x, b.y - point.y))[0];
    return nearest && Math.hypot(nearest.x - point.x, nearest.y - point.y) <= recipe.sourceRange ? nearest : null;
  }
  if (recipe.source === "forest") {
    const minCol=Math.max(0,Math.floor((point.x-recipe.sourceRange)/grid.tileWidth)),maxCol=Math.min(grid.columns-1,Math.floor((point.x+recipe.sourceRange)/grid.tileWidth));
    const minRow=Math.max(0,Math.floor((point.y-recipe.sourceRange)/grid.tileHeight)),maxRow=Math.min(grid.rows-1,Math.floor((point.y+recipe.sourceRange)/grid.tileHeight));
    let nearest:WorldPoint|null=null,best=recipe.sourceRange;
    for(let row=minRow;row<=maxRow;row++)for(let col=minCol;col<=maxCol;col++){
      const tile=tileAt(grid,col,row);if(tile?.terrain!=="forest"||!tile.walkable)continue;
      const p=worldPositionForCell(grid,col,row);if(!p||!usable(p))continue;
      const d=Math.hypot(p.x-point.x,p.y-point.y);if(d<=best&&(nearest===null||d<best)){nearest=p;best=d;}
    }
    return nearest;
  }
  const tile = worldToCell(grid, point);
  if (!tile || tile.terrain !== recipe.source) return null;
  return worldPositionForCell(grid, tile.col, tile.row);
}

export function resolveProductionPlacement(grid:WorldGrid,entities:readonly EntityState[],simulation:{worksites:readonly {productionType?:ProductionType;x:number;y:number}[]},hunting:readonly WorldPoint[],itemId: string, x: number, y: number): { point: { x: number; y: number }; source?: { x: number; y: number }; footprint: FootprintPlacement } | null {
  if (x < 40 || y < 40 || x > grid.columns*grid.tileWidth - 40 || y > grid.rows*grid.tileHeight - 40) return null;
  const tile = worldToCell(grid, { x, y });
  const probe = tile ? worldPositionForCell(grid, tile.col, tile.row) : null;
  if (!tile || !probe || !tile.walkable) return null;

  const storageType = STORAGE_TYPES[itemId];
  let source: { x: number; y: number } | undefined;
  let allowedTerrain = buildingAllowedTerrainForId(itemId);
  if (storageType || itemId === "market" || itemId === "ox-tether") {
    if (!tile.buildable) return null;
  } else {
    const productionType = itemId as ProductionType;
    if (!(productionType in PRODUCTION_RECIPES)) return null;
    const foundSource = findProductionSource(grid,hunting,productionType, probe);
    if (!foundSource) return null;
    source = foundSource;
    const sourceKind = PRODUCTION_RECIPES[productionType].source;
    if (["stone", "iron", "tar", "oasis"].includes(sourceKind) && tile.terrain !== sourceKind) return null;
    if (!["stone", "iron", "tar", "oasis"].includes(sourceKind) && !tile.buildable) return null;
    if (sourceKind === "stone" || sourceKind === "iron" || sourceKind === "tar" || sourceKind === "oasis") {
      allowedTerrain = sourceKind;
    }
  }

  if (itemId === "ox-tether" && !simulation.worksites.some((site) =>
    site.productionType === "quarry" && Math.hypot(site.x - probe.x, site.y - probe.y) <= 150
  )) return null;

  const footprint = resolveFootprintPlacement(
    grid, tile.col, tile.row, buildingPlacementSpec(itemId), allowedTerrain
  );
  if (!footprint || unitInsideFootprint(grid,entities,footprint)) return null;
  if(itemId==="ox-tether"&&!simulation.worksites.some(site=>site.productionType==="quarry"&&Math.hypot(site.x-footprint.center.x,site.y-footprint.center.y)<=150))return null;
  return { point: footprint.center, source, footprint };
}


type PlacementResult={ok:false;reason:string}|{ok:true;point:WorldPoint;footprint?:FootprintPlacement;source?:WorldPoint;upgradeId?:string};
export type BuildValidation=PlacementResult&{cost:ReturnType<typeof costRows>;reasons:string[]};
function validatePlacement(grid:WorldGrid,entities:readonly EntityState[],own:{team:EntityState["team"];stock:Stock;worksites:readonly {productionType?:ProductionType;x:number;y:number}[];paused?:boolean;civilians?:readonly WorldPoint[]}&BuildAllowance,hunting:readonly WorldPoint[],type:string,x:number,y:number):PlacementResult{
 const no=(reason:string):PlacementResult=>({ok:false,reason});
 if(own.paused)return no("Gra jest wstrzymana.");
 if(!Number.isFinite(x)||!Number.isFinite(y))return no("Nieprawidłowe współrzędne.");
 const tile=worldToCell(grid,{x,y}),point=tile&&worldPositionForCell(grid,tile.col,tile.row);
 if(!tile||!point)return no("Cel poza mapą.");
 const live=entities.filter(e=>e.health>0),buildings=live.filter(e=>e.kind==="building"&&e.team===own.team);
 const keep=buildings.find(e=>e.structureType==="keep");
 if(!keep||!constructionAllowed(grid,own.territory,own.side??0,keep,point))return no("Teren poza obszarem budowy lorda.");
 const onTile=(e:EntityState)=>e.gridCol===tile.col&&e.gridRow===tile.row;
 if(!Object.hasOwn(MATCH_BUILDINGS,type)||type==="keep"||type==="moat"||type.endsWith("-module"))return no("Nieprawidłowa budowla.");
 const rule=MATCH_BUILDINGS[type]!;


 if((FORTIFICATION_BUILDING_IDS as readonly string[]).includes(type)){
  if(type==="crenellations"){
   const wall=buildings.find(e=>e.fortificationKind==="wall-high"&&onTile(e));
   if(wall)return wall.crenellated?no("Mur ma już blanki."):{ok:true,point,upgradeId:wall.id};
  }
  const limit=constructionShortage(own,buildings.map(b=>b.structureType??""),type);
  if(limit)return no(limit);
  const bridge=type==="bridge"||type==="drawbridge";
  if(bridge&&!live.some(e=>onTile(e)&&e.fortificationKind==="moat"))return no("Most wymaga wykopanej fosy.");
  if(!canPlaceFortification(grid,tile.col,tile.row,type as FortificationKind)||type==="moat-plan"&&!isDiggableTerrain(tile.terrain))return no("Niedostępny teren.");
  if(live.some(e=>e.kind==="unit"&&Math.hypot(e.x-point.x,e.y-point.y)<38||e.fortificationKind&&onTile(e)&&!(bridge&&e.fortificationKind==="moat")))return no("Pole zajęte.");
  return {ok:true,point};
 }
 const limit=constructionShortage(own,buildings.map(b=>b.structureType??""),type);
 if(limit)return no(limit);
 if(type==="stairs"&&!buildings.some(e=>["wall-high","wall-low"].includes(e.fortificationKind??"")&&Math.hypot(e.x-point.x,e.y-point.y)<=grid.tileWidth*1.1))return no("Schody wymagają sąsiadującego własnego muru.");
 if(type==="ox-tether"&&!own.worksites.some(w=>w.productionType==="quarry"&&Math.hypot(w.x-point.x,w.y-point.y)<=150))return no("Wymagany kamieniołom w pobliżu.");
 if(rule.production||rule.storage||type==="market"||type==="ox-tether"){
  const placement=resolveProductionPlacement(grid,live,own,hunting,type,point.x,point.y);
  if(placement)return {ok:true,...placement,point};
  const sourceKind=rule.production?PRODUCTION_RECIPES[rule.production].source:"none";
  if(sourceKind!=="none"&&!findProductionSource(grid,hunting,rule.production!,point))return no("Brak wymaganego źródła: "+({"forest":"las","deer":"zwierzyna","stone":"kamień","iron":"żelazo","tar":"smoła","oasis":"oaza"} as Record<string,string>)[sourceKind]+".");
  const fp=resolveFootprintPlacement(grid,tile.col,tile.row,rule,sourceKind==="oasis"?"oasis":buildingAllowedTerrainForId(type));
  if(fp&&unitInsideFootprint(grid,live,fp))return no("Jednostka zajmuje teren budowy.");
  return no("Pole zajęte lub niedostępne.");

 }
 const footprint=resolveFootprintPlacement(grid,tile.col,tile.row,rule,buildingAllowedTerrainForId(type));
 if(footprint&&unitInsideFootprint(grid,live,footprint))return no("Jednostka zajmuje teren budowy.");
 return footprint?{ok:true,point,footprint}:no("Pole zajęte lub niedostępne.");
}

export function validateBuild(grid:WorldGrid,entities:readonly EntityState[],own:Parameters<typeof validatePlacement>[2],hunting:readonly WorldPoint[],type:string,x:number,y:number):BuildValidation{
 type=canonicalBuildingId(type);
 const price=buildingCost(type),cost=costRows(price??{},own.stock),shortage=price?shortageMessage(price,own.stock):"";
 const placement=validatePlacement(grid,entities,own,hunting,type,x,y),reasons=[...(shortage?[shortage]:[]),...(!placement.ok?[placement.reason]:[])];
 if(placement.ok&&placement.footprint&&own.territory?.mode==="scenario"&&placement.footprint.cells.some(cell=>
  !constructionAllowed(grid,own.territory,own.side??0,placement.point,worldPositionForCell(grid,cell.col,cell.row)!))){
  reasons.push("Obrys wychodzi poza obszar budowy lorda.");
 }
 if(placement.ok&&!placement.upgradeId&&type!=="moat-plan"&&!MATCH_BUILDINGS[type]?.passable&&own.civilians?.length){
  const cells=new Set(placement.footprint?.cells.map(cell=>cell.row*grid.columns+cell.col)??[]);
  const center=worldToCell(grid,placement.point);
  if(!cells.size&&center)cells.add(center.row*grid.columns+center.col);
  if(own.civilians.some(v=>{const cell=worldToCell(grid,v);return cell&&cells.has(cell.row*grid.columns+cell.col);}))reasons.push("Mieszkaniec zajmuje teren budowy.");
 }
 if(reasons.length)return {ok:false,reason:reasons.join(" · "),reasons,cost};
 return {...placement,reasons,cost};
}

/** Contiguous 4-connected line, capped at the command queue capacity. */
export function wallLine(grid:WorldGrid,start:WorldPoint,end:WorldPoint,max=64):WorldPoint[]{
 if(![start?.x,start?.y,end?.x,end?.y].every(Number.isFinite))return [];
 const a=worldToCell(grid,start),b=worldToCell(grid,end);if(!a||!b)return [];
 let x=a.col,y=a.row;const dx=Math.abs(b.col-x),dy=Math.abs(b.row-y),sx=Math.sign(b.col-x),sy=Math.sign(b.row-y);
 let ix=0,iy=0;const points:WorldPoint[]=[];
 while(points.length<max){const p=worldPositionForCell(grid,x,y);if(!p)break;points.push(p);if(x===b.col&&y===b.row)break;
  if(ix<dx&&(iy>=dy||(1+2*ix)*dy<=(1+2*iy)*dx)){x+=sx;ix++;}else{y+=sy;iy++;}
 }
 return points;
}

/** Warehouse expansion uses the root's actual dimensions, including legacy roots.
 * Only shared edges connect a complex. Corner contact alone is not sufficient. */
export function footprintsTouch(a:{footprintCol?:number;footprintRow?:number;footprintWidth?:number;footprintHeight?:number},b:typeof a):boolean{
 const x=a.footprintCol,y=a.footprintRow,w=a.footprintWidth,h=a.footprintHeight,X=b.footprintCol,Y=b.footprintRow,W=b.footprintWidth,H=b.footprintHeight;
 if(x===undefined||y===undefined||w===undefined||h===undefined||X===undefined||Y===undefined||W===undefined||H===undefined)return false;
 return (x+w===X||X+W===x)&&Math.max(y,Y)<Math.min(y+h,Y+H)||(y+h===Y||Y+H===y)&&Math.max(x,X)<Math.min(x+w,X+W);
}
/** Stockpile modules must have at least one matching aisle cell on the
 * common side, not just two blocked corner bays touching each other. */
export function stockpilePassagesTouch(a:{footprintCol?:number;footprintRow?:number;footprintWidth?:number;footprintHeight?:number},b:typeof a):boolean{
 if(!footprintsTouch(a,b))return false;
 const x=a.footprintCol!,y=a.footprintRow!,w=a.footprintWidth!,h=a.footprintHeight!,X=b.footprintCol!,Y=b.footprintRow!,W=b.footprintWidth!,H=b.footprintHeight!;
 if(Math.min(w,h,W,H)<3)return true; // legacy small module, external access
 const A=stockpileBaySize(w,h),B=stockpileBaySize(W,H);
 if(x+w===X||X+W===x)return Math.max(y+A.height,Y+B.height)<Math.min(y+h-A.height,Y+H-B.height);
 return Math.max(x+A.width,X+B.width)<Math.min(x+w-A.width,X+W-B.width);
}
export function validateStorageExpansion(grid:WorldGrid,entities:readonly EntityState[],own:Parameters<typeof validatePlacement>[2],parentId:string,x:number,y:number):BuildValidation{
 const parent=entities.find(e=>e.id===parentId&&e.kind==="building"&&e.health>0&&e.team===own.team&&!!MATCH_BUILDINGS[e.structureType??""]?.storage);
 const price=storageBuildCost(MATCH_BUILDINGS[parent?.structureType??""]?.storage??"stockpile"),cost=costRows(price,own.stock),no=(reason:string):BuildValidation=>({ok:false,reason,reasons:[reason],cost});
 if(!parent)return no("Wymagany własny magazyn.");
 if(own.paused)return no("Gra jest wstrzymana.");
 if(!Number.isFinite(x)||!Number.isFinite(y))return no("Wskaż miejsce rozbudowy na mapie.");
 const tile=worldToCell(grid,{x,y});if(!tile)return no("Cel poza mapą.");
 const live=entities.filter(e=>e.health>0),buildings=live.filter(e=>e.kind==="building"&&e.team===own.team);

 const keep=buildings.find(e=>e.structureType==="keep");
 if(!keep||!constructionAllowed(grid,own.territory,own.side??0,keep,{x,y}))return no("Teren poza obszarem budowy lorda.");
 const limit=constructionShortage(own,buildings.map(b=>b.structureType??""),parent.structureType!+"-module");
 if(limit)return no(limit);
 const rule=MATCH_BUILDINGS[parent.structureType!]!,width=parent.footprintWidth??rule.width,height=parent.footprintHeight??rule.height;
 const footprint=resolveFootprintPlacement(grid,tile.col,tile.row,{width,height});
 if(!footprint)return no("Pole zajęte lub niedostępne.");
 if(own.territory?.mode==="scenario"&&footprint.cells.some(cell=>!constructionAllowed(grid,own.territory,own.side??0,keep,worldPositionForCell(grid,cell.col,cell.row)!))){
  return no("Obrys wychodzi poza obszar budowy lorda.");
 }
 const bounds={footprintCol:footprint.col,footprintRow:footprint.row,footprintWidth:width,footprintHeight:height};
 if(!buildings.some(e=>(e.id===parentId||e.storageParentId===parentId)&&(rule.storage==="stockpile"?stockpilePassagesTouch(e,bounds):footprintsTouch(e,bounds))))return no("Dostaw magazyn do wspólnej krawędzi istniejącego modułu.");
 if(unitInsideFootprint(grid,live,footprint))return no("Jednostka zajmuje teren budowy.");
 const cells=new Set(footprint.cells.map(c=>c.row*grid.columns+c.col));
 if(own.civilians?.some(v=>{const t=worldToCell(grid,v);return t&&cells.has(t.row*grid.columns+t.col);}))return no("Mieszkaniec zajmuje teren budowy.");
 const shortage=shortageMessage(price,own.stock);if(shortage)return no(shortage);
 return {ok:true,point:{x,y},footprint,cost,reasons:[]};
}
/** Explicit candidate click positions for AI and automated tests, never used to
 * silently relocate a human player's requested placement. */
export function storageExpansionPoints(parent:{x:number;y:number;width?:number;height?:number;size:number},anchors:readonly (typeof parent)[]):WorldPoint[]{
 const width=parent.width??parent.size,height=parent.height??parent.size,points:WorldPoint[]=[],seen=new Set<string>();
 const add=(col:number,row:number)=>{const x=(col+Math.floor((width-1)/2)+.5)*25,y=(row+Math.floor((height-1)/2)+.5)*25,k=x+":"+y;if(!seen.has(k)){seen.add(k);points.push({x,y});}};
 for(const a of anchors){
  const w=a.width??a.size,h=a.height??a.size,col=Math.round(a.x/25-w/2),row=Math.round(a.y/25-h/2);
  // Full aligned edges first, then staggered candidates.
  add(col-width,row);add(col+w,row);add(col,row-height);add(col,row+h);
  for(let dy=1-height;dy<h;dy++){add(col-width,row+dy);add(col+w,row+dy);}
  for(let dx=1-width;dx<w;dx++){add(col+dx,row-height);add(col+dx,row+h);}
 }
 return points;
}

export const BUILD_BATCH_LIMIT=256;
export type BuildPattern="line"|"perimeter"|"double-perimeter"|"area";

export function constructionPattern(grid:WorldGrid,start:WorldPoint,end:WorldPoint,pattern:BuildPattern="line"):WorldPoint[]{
 if(pattern==="line")return wallLine(grid,start,end,BUILD_BATCH_LIMIT+1);
 if(![start?.x,start?.y,end?.x,end?.y].every(Number.isFinite))return [];
 const a=worldToCell(grid,start),b=worldToCell(grid,end);
 if(!a||!b)return [];
 const left=Math.min(a.col,b.col),right=Math.max(a.col,b.col),top=Math.min(a.row,b.row),bottom=Math.max(a.row,b.row);
 const depth=pattern==="double-perimeter"?2:1,points:WorldPoint[]=[];
 // Emit whole edges before the interior of a second layer.
 const add=(col:number,row:number)=>{
  if(points.length<=BUILD_BATCH_LIMIT)points.push(worldPositionForCell(grid,col,row)!);
 };
 if(pattern==="area"){
  for(let row=top;row<=bottom&&points.length<=BUILD_BATCH_LIMIT;row++){
   for(let col=left;col<=right&&points.length<=BUILD_BATCH_LIMIT;col++)add(col,row);
  }
  return points;
 }
 for(let layer=0;layer<depth;layer++){
  const x=left+layer,y=top+layer,X=right-layer,Y=bottom-layer;
  if(x>X||y>Y)break;
  for(let col=x;col<=X;col++)add(col,y);
  for(let row=y+1;row<=Y;row++)add(X,row);
  if(Y>y)for(let col=X-1;col>=x;col--)add(col,Y);
  if(X>x)for(let row=Y-1;row>y;row--)add(x,row);
 }
 return points;
}
