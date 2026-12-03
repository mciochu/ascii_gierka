# Shared navigation surfaces

A navigable building declares a horizontal deck in its geometry spec: local cells, height, doorway, approach, landing. The ground and every deck use the same grid route planner, supercover collision check, smoothing, unit movement budget and square formation planner. Geometry only blocks movement; troops do not reserve cells, have no door queue and may overlap when there is insufficient space.

Implemented surfaces: keep, watchtower, perimeter/defence/square/round towers, high/low wall and small/large gate. Ordinary decorative and pitched roofs are not navigable. A new model must explicitly declare a floor mask and its height. Full cells fit inside the deck; very narrow models have a logical center cell. Current single-cell walls/gates retain their existing footprint; larger footprints can use the same mechanism.

Doorway entry is an atomic vertical connection (existing keep behavior); walls require adjacent friendly stairs, laddermen/siege tower or an assassin. Adjacent fortress footprints connect by shared sides, never a corner or a gap; the keep is excluded from automatic inter-building links. These fortress links are gameplay connections, not a reconstruction of physical stairs/bridges in the original game. Transfers between deck cells interpolate XY and Z continuously. The server validates every order and stores the destination, current surface and remaining links in checkpoints. The client uses model height and surface picking for exact clicks. Legacy crown state is migrated; the old helper functions remain as a fallback for unsupported structures/old callers.

Future: additional levels in one building require IDs per floor and explicit links, not another movement engine; the current adapter uses the first declared platform per structure. Future ramps or bridges should define explicit portal geometry instead of the current footprint-side inference. No sprite or UI redesign.

The per-entity platform geometry, local deck grid, shared side topology and pairwise portals are cached. Topology is rebuilt only when a platform is added, removed, moved or changes geometry/owner. Compatibility exports with old keep-specific names forward to the generic picker.

Formations choose a connected component of the clicked walkable cell, prioritizing the desired square and expanding around obstructions. They cannot accidentally allocate cells across a sealed wall. The shared per-player unit limit is now 500 (formerly 100); 400 selected soldiers are tested in the authoritative game session. Population and resource requirements are unchanged.

Straight unobstructed ground routes bypass the expensive A* planning quota, allowing 400 soldiers to begin marching together. A* remains budgeted for blocked routes. Hostile wall climbing cannot be used to pass through an enemy tower; only permitted fortress nodes enter the route. Selection uses the same open/closed and crenellation state as the geometry renderer.
