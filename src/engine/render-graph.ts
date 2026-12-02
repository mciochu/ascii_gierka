import { Container } from "pixi.js";
import { DEFAULT_EFFULGENCE_SETTINGS, normalizeEffulgenceSettings, type EffulgenceSettings } from "./effulgence";
import { createGlyphBatchRenderer } from "./glyph-batch";
import type { WorldLayers } from "./world";

export interface EffulgenceRenderGraph {
  /** The world itself is the output: glyphs are drawn directly, not through a flattened image. */
  readonly output: Container;
  setSettings(settings: EffulgenceSettings): void;
  setFlat(flat:boolean):void;
  setCameraQuarter(quarter:number):void;
  getSettings(): EffulgenceSettings;
  setLayers(layers: WorldLayers | null, previewRoot?: Container | null): void;
  update(timeSeconds: number): void;
  render(): void;
  resize(width: number, height: number): void;
  destroy(): void;
  stats(): { layers: number; glyphInstances: number; uniqueGlyphs: number; atlasCapacity: number };
}

/**
 * Direct glyph renderer for DOMINIUM.
 * Each authored Unicode mark is a GPU-instanced quad. The camera scales the
 * original character, its exact position and its neighbours as one object.
 * No screen-space ASCII resampling, downsample or zoom-tier substitution.
 */
export function createEffulgenceRenderGraph(worldRoot: Container, layers: WorldLayers): EffulgenceRenderGraph {
  let settings = normalizeEffulgenceSettings(DEFAULT_EFFULGENCE_SETTINGS);
  let timeSeconds = 0;

  const glyphBatches = createGlyphBatchRenderer([
    { root: layers.terrain, material: "terrain", layerId: 0 },
    { root: layers.details, material: "terrain", layerId: 1 },
    { root: layers.structures, material: "building", layerId: 2, ordered: true },
    { root: layers.effects, material: "vfx", layerId: 4 },
    { root: null, material: "selection", layerId: 5 }
  ]);

  const updateAppearance = (): void => {
    glyphBatches.setView(settings.density);
    glyphBatches.setAppearance(settings.terrainAmbient / 100, settings.bloomIntensity / 100, settings.shimmerEnabled, timeSeconds);
  };

  const setLayers = (nextLayers: WorldLayers | null, previewRoot: Container | null = null): void => {
    const roots = nextLayers
      ? [nextLayers.terrain, nextLayers.details, nextLayers.structures, nextLayers.effects, previewRoot]
      : null;
    glyphBatches.setRoots(roots);
    glyphBatches.update();
  };

  const setSettings = (next: EffulgenceSettings): void => {
    settings = normalizeEffulgenceSettings(next);
    updateAppearance();
    glyphBatches.update();
  };

  const update = (time: number): void => {
    timeSeconds = Number.isFinite(time) ? time : timeSeconds;
    updateAppearance();
  };

  const render = (): void => {
    // Pixi renders the stage normally; this updates moved units and live effects.
    glyphBatches.update();
  };

  return {
    output: worldRoot,
    setSettings,
    setCameraQuarter(quarter:number):void {glyphBatches.setCameraQuarter(quarter);glyphBatches.update();},
    setFlat(flat:boolean):void {glyphBatches.setFlat(flat);glyphBatches.update();},
    getSettings: () => ({ ...settings }),
    setLayers,
    update,
    render,
    resize(_width: number, _height: number): void { updateAppearance(); },
    destroy(): void { glyphBatches.destroy(); },
    stats: () => ({
      layers: glyphBatches.stats().layers,
      glyphInstances: glyphBatches.stats().instances,
      uniqueGlyphs: glyphBatches.stats().uniqueGlyphs,
      atlasCapacity: glyphBatches.stats().capacity
    })
  };
}