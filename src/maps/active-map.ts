import { MAP_ONE } from "./map-01-layout.ts";
export const LEGACY_MAP = {
  id: 0, name:"Zamek graniczny", side:200,
  start: {
    keep:{x:1190,y:915}, barracks:{x:930,y:760}, mill:{x:1455,y:1100},
    storehouse:{x:875,y:1100}, stockpile:{x:715,y:1080},
    campfire:{x:1228,y:1015}, guard:{x:1090,y:660}, archers:{x:1515,y:825},
    riders:{x:775,y:1300}, lord:{x:1240,y:890}, enemyKeep:{x:2250,y:520},
    enemyStockpile:{x:2400,y:650}, enemyBarracks:{x:2135,y:700},
    enemyLord:{x:2310,y:930}, raiders:{x:2150,y:1050}
  },
  hunting:[{x:887.5,y:509.5},{x:1862.5,y:934.5},{x:1187.5,y:1159.5},{x:912.5,y:534.5}]
} as const;
export type DemoMapId = 0 | 1;
export const DEMO_MAPS = [MAP_ONE, LEGACY_MAP] as const;
export let activeMap: typeof MAP_ONE | typeof LEGACY_MAP = LEGACY_MAP;
export function selectDemoMap(id:DemoMapId):void { activeMap=id===1?MAP_ONE:LEGACY_MAP; }
export function mapSaveKey(id:DemoMapId):string {return id===1?"dominium.save.map1.terrain2.v1":"dominium.save.v1";}
