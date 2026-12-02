// Original, purpose-specific HUD pictograms. Each path is drawn on a 24×24 grid.
// These are interface icons only, not sprites used in the ASCII world.
export const BUILDING_ICON_PATHS: Readonly<Record<string,string>> = Object.freeze({
 // Fortifications: different silhouettes, height, roof and masonry.
 keep:"M2 22V9h5V5h3v3h4V5h3v4h5v13ZM12 1v4m0-4h7l-2 2 2 2h-7M6 12v4m12-4v4M9 22v-6h6v6",
 watchtower:"M7 22h10M9 22V10m6 12V10M5 10h14V6L12 2 5 6v4Zm2-3h10M9 15l6 4m0-4-6 4",
 "wall-high":"M2 22V4h5v3h4V4h3v3h4V4h4v18ZM2 12h20M2 17h20M7 7v5m10-5v5m-5 0v5M7 17v5m10-5v5",
 "wall-low":"M2 19V10h20v9H2Zm0-4h20m-14-5v5m8-5v5m-4 0v4M2 22h20",
 stairs:"M2 21h20V3h-5v5h-5v5H7v5H2Zm5-3v3m5-8v8m5-13v13",
 crenellations:"M2 17V7h5v5h3V7h4v5h3V7h5v10ZM2 20h20",
 "gate-small":"M5 22V7l7-4 7 4v15M8 22V12a4 4 0 0 1 8 0v10M12 9v13m-2-5h1",
 "gate-large":"M2 22V4h6v4h8V4h6v18M6 22V15a6 6 0 0 1 12 0v7M9 11v11m6-11v11m-9-5h12M3 9h3m12 0h3",
 drawbridge:"M3 21h18M5 21V3h4v12m-4-6 14 10H9m-4-15 14 13M19 17v4",
 towers:"M7 22V8H5V4h4v3h6V4h4v4h-2v14ZM7 13h10m-5 0v4",
 "tower-defense":"M5 22V10L3 7V3h5v3h3V3h3v3h3V3h4v4l-2 3v12ZM5 11h14m-9 4h4v7",
 "tower-square":"M3 8l9-5 9 5v10l-9 5-9-5ZM3 8l9 5 9-5M12 13v10M6 6v3m6-6v4m6-1v3M6 13l3 2v3m6 0v-3l3-2",
 "tower-round":"M4 5l3-2v4l3 1V4h4v4l3-1V3l3 2v14c0 4-16 4-16 0ZM4 9q8 6 16 0M10 19v-4a2 2 0 0 1 4 0v4M7 17v2m10-2v2",
 barracks:"M3 22V10l9-6 9 6v12ZM3 10h18M7 22v-7h10v7M4 2v8m0-8h5v4H4m16-4v8m0-8h-5v4h5",
 "mercenary-camp":"M2 22 9 8l7 14H2Zm7-14V3l8 3-8 2m4 14 5-10 4 10M7 22l2-5 2 5",
 "engineer-guild":"M2 22V9l10-6 10 6v13ZM2 9h20M12 11v2m0 6v2M7 16h2m6 0h2M9 13l1 1m4 4 1 1m0-6-1 1m-4 4-1 1M9 16a3 3 0 1 0 6 0 3 3 0 1 0-6 0",
 "diggers-guild":"M2 22V14l6-7 6 7v8M5 22v-6l3-3 3 3v6M11 3l9 9m-6-6 5-4 3 3-5 4M16 18l5-5M16 22h6",
 stables:"M3 22V10l9-7 9 7v12M3 10h18M7 22V13h10v9M10 19v-3l3-2 2 3-2 2-3-1",
 armory:"M2 22V4h20v18ZM5 6v13m-2-9h4M10 6l4 4-4 8-3-8Zm7 0 4 2v7l-4 4-3-4V8Z",
 "dog-kennel":"M2 21V6h20v15ZM7 6v15m10-15v15M9 14l-2-4 4 2h2l4-2-2 4v4H9Zm2 2h2",
 "tar-pit":"M2 15c3-4 17-4 20 0s-3 6-10 6S-1 19 2 15ZM12 2c-2 4-5 6-5 9a5 5 0 0 0 10 0c0-3-3-5-5-9Z",
 "wolf-pit":"M2 9l4 12h12l4-12ZM2 9h20M7 20l1-9 4 9 3-9 2 9",
 braizer:"M5 12h14l-3 6H8Zm7 6v4m-5 0h10M12 2c-1 4-5 5-3 9 0-3 3-2 3-6 1 2 4 3 3 6 4-4-1-7-3-9",
 "oil-cauldron":"M2 22V3h20v19M2 3h20M12 3v5M5 8h14l-3 7H8ZM12 17l3 4H9Z",
 "moat-plan":"M2 4h20v16H2Z M5 7h3m3 0h3m3 0h2M5 17h3m3 0h3m3 0h2M4 12q4-3 8 0t8 0",
 moat:"M2 4l5 8h10l5-8M2 14q3-3 5 0t5 0 5 0 5 0M2 19q3-3 5 0t5 0 5 0 5 0",
 bridge:"M2 11h20v5H2ZM5 11V8m14 3V8M8 11v5m4-5v5m4-5v5M2 20q3-2 5 0t5 0 5 0 5 0",
 // Economy
 stockpile:"M2 12l5-3 5 3v9H2Zm10 0 5-3 5 3v9H12M2 12l5 3 5-3 5 3 5-3M7 15v6m10-6v6M6 8V4h12v4M12 4v4",
 woodcutter:"M2 16V8l7-5 7 5v8H2ZM6 16v-5h5v5M15 19l6-11m-7-4 8 3-2 5-8-3M2 19h11v3H2",
 quarry:"M2 22h20M3 22v-8l5-5 5 7 4-4 5 10M5 14V3h14M5 3l11 6M17 3v8l-2 3 2 2 2-2-2-3",
 "ox-tether":"M2 12V6l3 2 3-2v6h7v6H2Zm2 6v4m8-4v4M15 14h3l4 4v3h-5v-4h-2M20 21h2M5 10h1",
 "iron-mine":"M2 20V9l10-7 10 7v11M5 13V9l7-4 7 4v4M5 14h14l-2 5H7ZM8 22h1m6 0h1M8 14l2-4 3 4m2 0 2-3",
 "pitch-worker":"M2 22V12l4-5h12l4 5v10ZM8 7V2h5v5M6 22v-6h7v6M17 10l3 5-3 4-3-4Z",
 market:"M2 9h20l-3-6H5ZM3 9q2 5 5 0 4 5 8 0 3 5 5 0M5 12v10m14-10v10M2 22h20M8 18h8m-4-5v5",
 granary:"M2 13l10-10 10 10ZM5 13h14v6H5ZM7 19v3m10-3v3M9 19v-4h6v4M12 5v4",
 hunter:"M2 22V10l10-6 10 6v12ZM8 22v-7h8v7M9 10 6 7V3m0 4 3-3m6 6 3-3V3m0 4-3-3M9 10l3 4 3-4",
 "apple-orchard":"M12 22v-6M5 15C-1 12 4 6 7 7 7 1 17 1 17 7c7-1 7 8 2 8ZM8 10a1.5 1.5 0 1 0 0 3 1.5 1.5 0 1 0 0-3Zm8 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 1 0 0-3ZM8 22h8",
 "dairy-farm":"M2 5l4 2 5-2 5 2 3-2-2 7-5 3-6-3ZM7 10h1m6 0h1M4 22v-5l3-3h6l3 3v5ZM16 17h4v5h-4M5 19h9",
 "wheat-farm":"M2 22h20M6 21V3m0 5L2 5m4 8 4-4m-4 8-4-4M12 21V2m0 6-4-4m4 9 4-4m-4 8-4-4M18 21V4m0 6 4-4m-4 9-4-4",
 "hop-farm":"M3 22V3m18 19V3M3 5h18M12 5v4m0 0-5 3 5 3 5-3-5-3Zm-5 3 1 5 4 4 4-4 1-5m-9 5 4-2 4 2m-4-2v6",
 // Town and civic services
 hovel:"M2 11 12 3l10 8M5 10v12h14V10M9 22v-7h6v7M16 5V2h3v6M6 8h12",
 chapel:"M12 2v6M9 5h6M5 22V12l7-5 7 5v10ZM10 22v-5a2 2 0 0 1 4 0v5",
 church:"M3 22V13l8-5 10 5v9M9 22V5l3-3 3 3v17M12 2V1M10 9h4M6 16h2m8 0h2",
 cathedral:"M2 22V7l4-5 4 5v4h4V7l4-5 4 5v15ZM10 11l2-5 2 5M8 22v-5a4 4 0 0 1 8 0v5M5 9v5m14-5v5M12 12v2",
 apothecary:"M2 22h20M3 12h12l-3 7H6ZM10 12l6-9 3 2-6 7M17 11h3v4l2 3v4h-7v-4l2-3Z",
 well:"M3 22h18V15H3ZM3 15V7l9-5 9 5v8M3 7h18m-9 0v5m-3 0h6l-1 3h-4Zm-6 7h6m3 0h6",
 "water-pot":"M8 3h8v4l4 4v7q-8 8-16 0v-7l4-4ZM8 3h8M4 13q4-3 8 0t8 0",
 good:"M12 22v-8m-1 5c-5 0-7-3-7-6 5 0 7 3 7 6Zm2 0c5 0 7-3 7-6-5 0-7 3-7 6ZM12 8C5 0 5 13 12 12c7 1 7-12 0-4ZM3 22h18",
 bad:"M3 22h18M6 22V3h13v3H6m4 0-4 4m12-4v5m0 0c-4 0-4 6 0 6s4-6 0-6Z",
 // Workshops: products or tools, not generic crossed swords.
 bowyer:"M2 22V8l9-6 11 6v14ZM2 8h20M5 11q12 4 0 9l4-4ZM15 11h4v9h-4Zm2 0V9",
 poleturner:"M2 20h20M4 20V9h16v11M4 12h16M8 12v-3m8 3V9M7 16h10M3 7l16-4m-2-1 4 1-3 3",
 blacksmith:"M2 8h20l-5 5h-3v5h5v3H5v-3h5v-5H7ZM6 3h8v3H6Z",
 tanner:"M3 3l5 2 4-3 4 3 5-2-2 6 3 4-4 4 2 5-6-2-2 2-2-2-6 2 2-5-4-4 3-4ZM9 8l6 8m-6 0 6-8",
 armourer:"M8 3l4 3 4-3 6 6-4 4v9H6v-9L2 9ZM8 3l2 6h4l2-6M7 16h10m-10 3h10",
 mill:"M5 22h14L16 9H8ZM12 8V2m0 6 7-4m-7 4 4 7m-4-7-7 4m7-4-4-7M10 22v-4h4v4",
 bakery:"M2 22V12a10 10 0 0 1 20 0v10ZM6 22v-8a6 6 0 0 1 12 0v8M8 18q4-6 8 0v2H8ZM8 6h8",
 brewery:"M3 7c0-4 12-4 12 0v13c0 3-12 3-12 0ZM3 7q6 4 12 0M3 12h12m-12 5h12m0-8h5v6h-5m5 0v4h2",
 inn:"M3 22V3h12M7 3v5m6-5v5M5 8h14v11H5ZM8 11h6v5H8Zm6 1h2v3h-2M3 22h18",
 // Extensions retain the parent identity but visibly carry a plus.
 "stockpile-module":"M2 12 8 9l6 3v9H2Zm0 0 6 3 6-3M8 15v6M18 3v10m-5-5h10",
 "granary-module":"M3 22V9l6-5 6 5v13ZM6 22v-6h6v6M18 3v10m-5-5h10",
 "armory-module":"M2 22V6h12v16ZM8 9v9m-4-5h8M19 3v10m-5-5h10"
});
const aliases:Readonly<Record<string,string>>=Object.freeze({"mercenary-post":"mercenary-camp","good-things":"good","bad-things":"bad","brazier":"braizer"});
export function buildingIconPath(id:string):string|undefined {
 const key=Object.hasOwn(aliases,id)?aliases[id]!:id;return Object.hasOwn(BUILDING_ICON_PATHS,key)?BUILDING_ICON_PATHS[key]:undefined;
}
