/** Source coordinates are mapped from the 80,400-cell staggered diamond to
 * the 200×200 square logical grid. No generated noise or procedural overlays. */
export const MAP_ONE = {
  id: 1,
  name: "A piece of Heaven",
  sourceSize: 400,
  sourceCells: 80400,
  sourceSections: 122,
  sourceSha256: "0d44b9e75d4bda0435f98ea2e420d0ac1522290c9ad43d8fe16b7aba1bc5f4b6",
  side: 200,
  // Source building clusters retained as metadata. Two sites are occupied
  // in the current two-faction scenario; the other sites remain open.
  sourceSites: [{col:117,row:152},{col:63,row:30},{col:161,row:28},{col:168,row:104},{col:143,row:134},{col:21,row:149}],
  start: {
    keep:{x:2987.5,y:3812.5}, barracks:{x:2737.5,y:3612.5}, mill:{x:3187.5,y:3987.5},
    storehouse:{x:2662.5,y:3962.5}, stockpile:{x:2512.5,y:3962.5},
    campfire:{x:2962.5,y:4012.5}, guard:{x:2837.5,y:3512.5}, archers:{x:3312.5,y:3637.5},
    riders:{x:2587.5,y:4137.5}, lord:{x:3062.5,y:3812.5},
    enemyKeep:{x:1587.5,y:762.5}, enemyStockpile:{x:1737.5,y:887.5}, enemyBarracks:{x:1437.5,y:937.5},
    enemyLord:{x:1637.5,y:962.5}, raiders:{x:1762.5,y:1212.5}
  },
  hunting:[{x:2562.5,y:3762.5},{x:3087.5,y:4012.5},{x:3287.5,y:3687.5},{x:2362.5,y:4262.5}]
} as const;

