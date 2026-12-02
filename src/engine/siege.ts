/** Canonical siege equipment definitions. Engineers become the crew after construction. */
export const SIEGE_MACHINES={
 catapult:{label:"Katapulta",glyph:"⌑",wood:60,stone:0,gold:100,health:120,damage:65,range:575,speed:45,seconds:12,interval:3.5,crew:1},
 trebuchet:{label:"Trebusz",glyph:"⟟",wood:100,stone:0,gold:150,health:140,damage:95,range:750,speed:22,seconds:18,interval:5,crew:2},
 ram:{label:"Taran",glyph:"▰",wood:50,stone:0,gold:80,health:220,damage:55,range:35,speed:38,seconds:10,interval:1.6,crew:2},
 "siege-tower":{label:"Wieża oblężnicza",glyph:"▣",wood:80,stone:0,gold:100,health:200,damage:0,range:0,speed:32,seconds:15,interval:1,crew:2}
} as const;
export type SiegeMachine=keyof typeof SIEGE_MACHINES;
export function isSiegeMachine(value:unknown):value is SiegeMachine{return typeof value==="string"&&Object.hasOwn(SIEGE_MACHINES,value);}
