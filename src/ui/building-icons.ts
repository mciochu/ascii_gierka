// Original, purpose-specific HUD pictograms. Each path is drawn on a 24×24 grid.
// These are interface icons only, not sprites used in the ASCII world.
export const BUILDING_ICON_PATHS: Readonly<Record<string,string>> = Object.freeze({
 // Fortifications: different silhouettes, height, roof and masonry.
 keep:"M2 21V10h5V3h3v3h4V3h3v7h5v11H2Zm5 0v-7m10 7v-7m-7 7v-6a2 2 0 0 1 4 0v6M9 10h6",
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
 barracks:"M3 22V10l9-7 9 7v12ZM3 10h18m-14 9 10-7m-4 0h4v4m-10-4 10 7m-10-4v-3h4",
 "mercenary-camp":"M2 22 9 8l7 14H2Zm7-14V3l8 3-8 2m4 14 5-10 4 10M7 22l2-5 2 5",
 "engineer-guild":"M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2 2m8.8 8.8 2 2m0-12.8-2 2m-8.8 8.8-2 2M18 12a6 6 0 1 1-12 0 6 6 0 1 1 12 0ZM14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
 "diggers-guild":"M4 3l14 14m-9-9-5 5m10 0 5-5M3 22h18M15 22l1-4 3-1 2 5M3 17l3 2 2-2",
 stables:"M3 22V10l9-7 9 7v12M3 10h18M7 22V13h10v9M10 19v-3l3-2 2 3-2 2-3-1",
 armory:"M3 22V5h18v17ZM12 8v10m-4-5h8m-6 8 2-3 2 3M5 8h2m10 0h2",
 "dog-kennel":"M2 21V6h20v15ZM7 6v15m10-15v15M9 14l-2-4 4 2h2l4-2-2 4v4H9Zm2 2h2",
 "tar-pit":"M2 15c3-4 17-4 20 0s-3 6-10 6S-1 19 2 15ZM12 2c-2 4-5 6-5 9a5 5 0 0 0 10 0c0-3-3-5-5-9Z",
 "wolf-pit":"M2 9l4 12h12l4-12ZM2 9h20M7 20l1-9 4 9 3-9 2 9",
 braizer:"M5 12h14l-3 6H8Zm7 6v4m-5 0h10M12 2c-1 4-5 5-3 9 0-3 3-2 3-6 1 2 4 3 3 6 4-4-1-7-3-9",
 "oil-cauldron":"M4 11h16l-2 7q-6 5-12 0ZM4 11c0-6 16-6 16 0M8 3l1 2m7-2-1 2M6 20l-3 2m15-2 3 2",
 "moat-plan":"M2 4h20v16H2Z M5 7h3m3 0h3m3 0h2M5 17h3m3 0h3m3 0h2M4 12q4-3 8 0t8 0",
 moat:"M2 4l5 8h10l5-8M2 14q3-3 5 0t5 0 5 0 5 0M2 19q3-3 5 0t5 0 5 0 5 0",
 bridge:"M2 11h20v5H2ZM5 11V8m14 3V8M8 11v5m4-5v5m4-5v5M2 20q3-2 5 0t5 0 5 0 5 0",
 // Economy
 stockpile:"M2 11 8 8l6 3v10H2Zm12 2 4-2 4 2v8h-8M2 11l6 3 6-3M8 14v7m10-7v7M5 5l7-3 7 3v4",
 woodcutter:"M3 21l8-10m-4-7 7 5-3 5-7-5Zm11 3 4 7h-3l4 5h-9l4-5h-3Zm0 12v3",
 quarry:"M2 21V12l5-5 5 4 4-8 6 8v10ZM2 15h8l2 6m4-11-3 5 4 6M4 18h3",
 "ox-tether":"M4 8q-3-4 0-5m16 5q3-4 0-5M5 7l7 2 7-2-2 9-5 5-5-5ZM8 12h1m6 0h1m-6 5h4M12 21v2",
 "iron-mine":"M2 22V12l10-9 10 9v10M6 22v-8l6-5 6 5v8M4 22h16m-11-5 3-4 3 4-3 4Z",
 "pitch-worker":"M4 6c0-3 16-3 16 0v14c0 3-16 3-16 0ZM4 6c0 3 16 3 16 0M4 10h16M4 17h16m-8-6-2 3 2 2 2-2Z",
 market:"M2 9h20l-3-6H5ZM3 9q2 5 5 0 4 5 8 0 3 5 5 0M5 12v10m14-10v10M2 22h20M8 18h8m-4-5v5",
 granary:"M5 22V8l7-5 7 5v14ZM5 8h14M9 22v-6h6v6M12 10v4m-3-3 3 2 3-2",
 hunter:"M9 10 5 7 3 2m4 6 2-4m6 6 4-3 2-5m-4 6-2-4M7 10l5 2 5-2-1 7-4 5-4-5Zm3 5h.1m3.9 0h.1M10 19h4",
 "apple-orchard":"M12 22v-6M5 15C-1 12 4 6 7 7 7 1 17 1 17 7c7-1 7 8 2 8ZM8 10a1.5 1.5 0 1 0 0 3 1.5 1.5 0 1 0 0-3Zm8 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 1 0 0-3ZM8 22h8",
 "dairy-farm":"M3 9V5l4 3 3-4 3 4 4-3v4l3 3v7l-6 3-8-3v-6ZM7 13h1m8 0h1m-7 5h4M2 22h20",
 "wheat-farm":"M12 22V3m0 6-5-4v4l5 4m0-2 5-5v5l-5 4m0 3-5-4v4l5 3m0-3 5-4v4l-5 3M4 22h16",
 "hop-farm":"M3 22V3m18 19V3M3 5h18M12 5v4m0 0-5 3 5 3 5-3-5-3Zm-5 3 1 5 4 4 4-4 1-5m-9 5 4-2 4 2m-4-2v6",
 // Town and civic services
 hovel:"M2 11 12 3l10 8M5 10v12h14V10M9 22v-7h6v7M16 5V2h3v6M6 8h12",
 chapel:"M12 2v6M9 5h6M5 22V12l7-5 7 5v10ZM10 22v-5a2 2 0 0 1 4 0v5",
 church:"M3 22V13l8-5 10 5v9M9 22V5l3-3 3 3v17M12 2V1M10 9h4M6 16h2m8 0h2",
 cathedral:"M2 22V7l4-5 4 5v4h4V7l4-5 4 5v15ZM10 11l2-5 2 5M8 22v-5a4 4 0 0 1 8 0v5M5 9v5m14-5v5M12 12v2",
 apothecary:"M3 22V10l9-7 9 7v12ZM12 12v7m-4-3.5h8M3 10h18",
 well:"M3 22h18V15H3ZM3 15V7l9-5 9 5v8M3 7h18m-9 0v5m-3 0h6l-1 3h-4Zm-6 7h6m3 0h6",
 "water-pot":"M8 3h8v4l4 4v7q-8 8-16 0v-7l4-4ZM8 3h8M4 13q4-3 8 0t8 0",
 good:"M12 22v-8m-1 5c-5 0-7-3-7-6 5 0 7 3 7 6Zm2 0c5 0 7-3 7-6-5 0-7 3-7 6ZM12 8C5 0 5 13 12 12c7 1 7-12 0-4ZM3 22h18",
 bad:"M3 22h18M6 22V3h13v3H6m4 0-4 4m12-4v5m0 0c-4 0-4 6 0 6s4-6 0-6Z",
 // Workshops: products or tools, not generic crossed swords.
 bowyer:"M4 3q18 9 0 18l7-9Zm-2 9h20m-5-4 5 4-5 4M4 22h5",
 poleturner:"M2 20 20 2m-6 1 7-2-2 7M5 22 22 5M3 11l10 10M2 13l3-3m6 12 3-3",
 blacksmith:"M2 8h20l-5 5h-3v5h5v3H5v-3h5v-5H7ZM6 3h8v3H6Z",
 tanner:"M3 3l5 2 4-3 4 3 5-2-2 6 3 4-4 4 2 5-6-2-2 2-2-2-6 2 2-5-4-4 3-4ZM9 8l6 8m-6 0 6-8",
 armourer:"M8 3l4 3 4-3 6 6-4 4v9H6v-9L2 9ZM8 3l2 6h4l2-6M7 16h10m-10 3h10",
 mill:"M5 22h14L16 9H8ZM12 8V2m0 6 7-4m-7 4 4 7m-4-7-7 4m7-4-4-7M10 22v-4h4v4",
 bakery:"M3 17c0-5 5-8 9-8s9 3 9 8v3H3ZM7 15l3-4m2 5 3-5m1 6 3-3M6 6q-2-2 0-4m6 4q-2-2 0-4m6 4q-2-2 0-4",
 brewery:"M3 7c0-4 12-4 12 0v13c0 3-12 3-12 0ZM3 7q6 4 12 0M3 12h12m-12 5h12m0-8h5v6h-5m5 0v4h2",
 inn:"M3 22V3h12M7 3v5m6-5v5M5 8h14v11H5ZM8 11h6v5H8Zm6 1h2v3h-2M3 22h18",
 // Extensions retain the parent identity but visibly carry a plus.
 "stockpile-module":"M2 12 8 9l6 3v9H2Zm0 0 6 3 6-3M8 15v6M18 3v10m-5-5h10",
 "granary-module":"M3 22V9l6-5 6 5v13ZM6 22v-6h6v6M18 3v10m-5-5h10",
 "armory-module":"M2 22V6h12v16ZM8 9v9m-4-5h8M19 3v10m-5-5h10"
});
const aliases:Readonly<Record<string,string>>=Object.freeze({"mercenary-post":"mercenary-camp","good-things":"good","bad-things":"bad","brazier":"braizer"});
export function buildingIconPath(id:string):string|undefined {
 return BUILDING_ICON_PATHS[aliases[id]??id];
}
