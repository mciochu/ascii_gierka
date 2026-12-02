import type {MatchSnapshot} from "../engine/game-definitions.ts";
export interface BuildingNotice {id:string;x:number;y:number;icon:string;text:string;level:"danger"|"warning"|"neutral";priority:number}
export function buildingNotices(snapshot:MatchSnapshot,tileSize=25):BuildingNotice[]{
 const player=snapshot.players[snapshot.self],sites=new Map(player?.economy?.worksites.map(w=>[w.id,w])),stores=new Map(player?.economy?.storages.map(w=>[w.id,w])),fires=new Set((snapshot.fires??[]).map(f=>f.col+","+f.row)),garrison=new Set(snapshot.entities.filter(e=>e.garrisonId).map(e=>e.garrisonId));
 const notices:BuildingNotice[]=[];
 for(const e of snapshot.entities){
  if(e.side!==snapshot.self||e.kind!=="building")continue;
  const site=sites.get(e.id),store=stores.get(e.id),width=e.width??e.size,height=e.height??e.size;
  const col=Math.round(e.x/tileSize-width/2),row=Math.round(e.y/tileSize-height/2);
  let burning=false;for(let y=row;y<row+height&&!burning;y++)for(let x=col;x<col+width;x++)if(fires.has(x+","+y)){burning=true;break;}
  let status:Omit<BuildingNotice,"id"|"x"|"y">|undefined;
  if(burning)status={icon:"cmd:fire",text:"Pożar",level:"danger",priority:0};
  else if(e.hp<e.maxHp*.5)status={icon:"ui:repair",text:"Poważne uszkodzenie",level:"danger",priority:1};
  else if(site&&!site.enabled)status={icon:"cmd:pause",text:"Wstrzymano produkcję",level:"neutral",priority:6};
  else if(site&&site.workers<site.requiredWorkers)status={icon:"ui:idle",text:"Brak pracowników: "+(site.requiredWorkers-site.workers),level:"warning",priority:3};
  else if(store&&store.usedSlots>=store.capacitySlots)status={icon:"ui:storage-full",text:"Pełny magazyn",level:"warning",priority:2};
  else if(site?.waiting&&/brak|pełn|niedost|nie ma/i.test(site.waiting))status={icon:/drog|tras/i.test(site.waiting)?"ui:blocked-route":/magazyn/i.test(site.waiting)?"ui:storage-full":"ui:missing-resource",text:site.waiting,level:"warning",priority:4};
  else if(e.hp<e.maxHp)status={icon:"ui:repair",text:"Uszkodzenie",level:"neutral",priority:7};
  else if(garrison.has(e.id))status={icon:"ui:stance-defensive",text:"Załoga na fortyfikacji",level:"neutral",priority:8};
  if(status)notices.push({id:e.id,x:e.x,y:e.y,...status});
 }
 return notices.sort((a,b)=>a.priority-b.priority||a.id.localeCompare(b.id));
}
