import { ISO_PROJECTION, type MapCameraTransform, type WorldGrid, type WorldPoint } from "../engine/grid";
import {
  createMinimapTransform, worldToMinimap, minimapToWorld, minimapCameraCorners,
  minimapTerrainPixels, minimapFootprint, type MinimapTransform
} from "../engine/minimap";
import type { GameEntity } from "../engine/world";
import type { MatchCivilian } from "../engine/game-definitions";

const FACTION = { player: "#f8e7ae", enemy: "#ff665d", neutral: "#9da8ad" } as const;
const MAX_BUFFER_SIDE = 512;

function canvasContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext("2d", { alpha: true });
  if (!context) throw new Error("Minimap canvas unavailable");
  return context;
}

/** Three small layers; the terrain raster and building layer are cached.
 * No per-tile DOM elements, GPU readback, or second Pixi scene. */
export class MinimapRenderer {
  private readonly ground: CanvasRenderingContext2D;
  private readonly actors: CanvasRenderingContext2D;
  private readonly view: CanvasRenderingContext2D;
  private readonly raster = document.createElement("canvas");
  private grid: WorldGrid | null = null;
  private terrainDirty = true;
  private backgroundDirty = true;
  private cameraKey = "";
  private buildingsKey = "";
  private transform: MinimapTransform | null = null;
  private pixelRatio = 1;

  constructor(private readonly host: HTMLElement, ground: HTMLCanvasElement, actors: HTMLCanvasElement, view: HTMLCanvasElement) {
    this.ground = canvasContext(ground);
    this.actors = canvasContext(actors);
    this.view = canvasContext(view);
  }

  invalidateTerrain(): void { this.terrainDirty = true; }

  private prepare(grid: WorldGrid,flat:boolean): boolean {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return false; // Closed mobile panels do no rendering.
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2, MAX_BUFFER_SIDE / Math.max(w, h));
    const width = Math.max(1, Math.round(w * this.pixelRatio));
    const height = Math.max(1, Math.round(h * this.pixelRatio));
    if (this.grid !== grid) {
      this.grid = grid;
      this.terrainDirty = true;
      this.transform = null;
      const label = this.host.parentElement?.querySelector("#minimap-size");
      if (label) label.textContent = grid.columns + " × " + grid.rows;
    }
    if (!this.transform || !!this.transform.flat!==flat || this.ground.canvas.width !== width || this.ground.canvas.height !== height) {
      for (const ctx of [this.ground, this.actors, this.view]) {
        ctx.canvas.width = width;
        ctx.canvas.height = height;
      }
      this.transform = createMinimapTransform(grid, width, height, 3 * this.pixelRatio, flat);
      this.buildingsKey = "";
      this.cameraKey = "";
      // Resizing recomposites the existing world raster without rescanning tiles.
      this.backgroundDirty = true;
    }
    return true;
  }

  private traceMap(ctx: CanvasRenderingContext2D, transform: MinimapTransform): void {
    const corners = [
      { x: 0, y: 0 }, { x: transform.worldWidth, y: 0 },
      { x: transform.worldWidth, y: transform.worldHeight }, { x: 0, y: transform.worldHeight }
    ].map(point => worldToMinimap(point, transform));
    ctx.beginPath();
    ctx.moveTo(corners[0]!.x, corners[0]!.y);
    for (const point of corners.slice(1)) ctx.lineTo(point.x, point.y);
    ctx.closePath();
  }

  render(grid: WorldGrid, entities: readonly GameEntity[], villagers: readonly Pick<MatchCivilian,"x"|"y"|"status">[], selected: ReadonlySet<string>,
    camera: MapCameraTransform, viewport: { width: number; height: number }, campfire: WorldPoint): void {
    if (!this.prepare(grid,!!camera.flat)) return;
    const transform = this.transform!;
    const buildings = entities.filter(entity => entity.kind === "building" && entity.health > 0);
    const key = buildings.map(entity => [entity.id, entity.team, entity.x, entity.y, entity.footprintCol, entity.footprintRow,
      entity.footprintWidth, entity.footprintHeight, entity.gridCol, entity.gridRow, entity.fortificationKind, entity.gateOpen].join(":")).join("|");
    if (this.terrainDirty || this.backgroundDirty || key !== this.buildingsKey) {
      if (this.terrainDirty) {
        this.raster.width = grid.columns;
        this.raster.height = grid.rows;
        const ctx = canvasContext(this.raster);
        const data = ctx.createImageData(grid.columns, grid.rows);
        data.data.set(minimapTerrainPixels(grid));
        ctx.putImageData(data, 0, 0);
      }
      const ctx = this.ground;
      const a = ISO_PROJECTION.xAxis * transform.scale;
      const b = ISO_PROJECTION.yAxis * transform.scale;
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "medium";
      if(transform.flat)ctx.setTransform(transform.scale,0,0,transform.scale,transform.x,transform.y);
      else ctx.setTransform(a, b, -a, b, transform.x, transform.y);
      ctx.drawImage(this.raster, 0, 0, transform.worldWidth, transform.worldHeight);
      for (const entity of buildings) {
        const footprint = minimapFootprint(grid, entity);
        ctx.fillStyle = entity.fortificationKind === "moat" ? "#0096c7"
          : entity.fortificationKind === "moat-plan" ? "#00556e" : entity.fortificationKind === "bridge" ? "#c19a64" : FACTION[entity.team==="player"||entity.team==="neutral"?entity.team:"enemy"];
        ctx.fillRect(footprint.x, footprint.y, footprint.width, footprint.height);
      }
      ctx.restore();
      // Keep subpixel structures legible with a tiny center mark; the
      // underlying filled diamond still uses the real reserved footprint.
      for (const entity of buildings) {
        if (entity.fortificationKind === "moat" || entity.fortificationKind === "moat-plan") continue;
        const fp = minimapFootprint(grid, entity);
        const center = worldToMinimap({ x: fp.x + fp.width / 2, y: fp.y + fp.height / 2 }, transform);
        const min = 2.3 * this.pixelRatio;
        ctx.fillStyle = entity.fortificationKind === "bridge" ? "#c19a64" : FACTION[entity.team==="player"||entity.team==="neutral"?entity.team:"enemy"];
        ctx.fillRect(center.x - min / 2, center.y - min / 2, min, min);
        if (entity.structureType === "keep" || entity.id === "keep" || entity.id === "enemy-keep") {
          ctx.strokeStyle = ctx.fillStyle;
          ctx.lineWidth = this.pixelRatio;
          ctx.strokeRect(center.x - 3 * this.pixelRatio, center.y - 3 * this.pixelRatio, 6 * this.pixelRatio, 6 * this.pixelRatio);
        }
      }
      const fire = worldToMinimap(campfire, transform);
      ctx.fillStyle = "#e3bd68";
      ctx.fillRect(fire.x - this.pixelRatio, fire.y - this.pixelRatio, 2 * this.pixelRatio, 2 * this.pixelRatio);
      this.traceMap(ctx, transform);
      ctx.strokeStyle = "#6b7781";
      ctx.lineWidth = this.pixelRatio;
      ctx.stroke();
      this.buildingsKey = key;
      this.terrainDirty = false;
      this.backgroundDirty = false;
    }

    const ctx = this.actors;
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    const point = (location: WorldPoint, color: string, radius: number): void => {
      const p = worldToMinimap(location, transform);
      const size = radius * this.pixelRatio;
      ctx.fillStyle = color;
      ctx.fillRect(p.x - size / 2, p.y - size / 2, size, size);
    };
    for (const villager of villagers) {
      if (villager.status !== "leaving") point(villager, "#a9d887", 1.4);
    }
    for (const entity of entities) {
      if (entity.health <= 0) continue;
      if (selected.has(entity.id)) point(entity, "#ffffff", 4);
      if (entity.kind === "unit") point(entity, FACTION[entity.team==="player"||entity.team==="neutral"?entity.team:"enemy"], 1.8);
    }
    this.renderCamera(camera, viewport);
  }

  renderCamera(camera: MapCameraTransform, viewport: { width: number; height: number }): void {
    if (!this.transform || !this.host.clientWidth || !this.host.clientHeight) return;
    const key = [camera.position.x, camera.position.y, camera.zoom,camera.flat, viewport.width, viewport.height].join(":");
    if (key === this.cameraKey) return;
    this.cameraKey = key;
    const ctx = this.view;
    const corners=minimapCameraCorners(this.transform,camera,viewport.width,viewport.height);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.save();
    this.traceMap(ctx, this.transform);
    ctx.clip();
    ctx.fillStyle = "#ffffff0c";
    ctx.beginPath();
    for (const [i,point] of corners.entries()) {
      if(i)ctx.lineTo(point.x,point.y);else ctx.moveTo(point.x,point.y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#05080c";
    ctx.lineWidth = 3 * this.pixelRatio;
    ctx.stroke();
    ctx.strokeStyle = "#fff6dc";
    ctx.lineWidth = Math.max(1, this.pixelRatio);
    ctx.stroke();
    ctx.restore();
  }

  pointAt(clientX: number, clientY: number): WorldPoint | null {
    if (!this.transform) return null;
    const rect = this.ground.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return minimapToWorld({
      x: (clientX - rect.left) / rect.width * this.ground.canvas.width,
      y: (clientY - rect.top) / rect.height * this.ground.canvas.height
    }, this.transform);
  }
}
