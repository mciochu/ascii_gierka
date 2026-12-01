export type GlyphDensity = "small" | "medium" | "large";

export interface EffulgenceSettings {
  density: GlyphDensity;
  /** Emission strength for authored fire and light accents. */
  bloomIntensity: number;
  /** Multiplier applied only to terrain glyphs. */
  terrainAmbient: number;
  terrainTexture: number;
  /** Animate glyphs explicitly marked as water, smoke or fire. */
  shimmerEnabled: boolean;
}

export const DEFAULT_EFFULGENCE_SETTINGS: Readonly<EffulgenceSettings> = Object.freeze({
  density: "medium",
  bloomIntensity: 85,
  terrainAmbient: 100,
  terrainTexture: 100,
  shimmerEnabled: true
});

export const EFFULGENCE_SETTINGS_KEY = "dominium.effulgence.settings.v1";

const CELL_SIZES: Record<GlyphDensity, readonly [number, number]> = {
  small: [6, 10],
  medium: [8, 12],
  large: [10, 14]
};

const ACTIVE_MASK_SIZES: Record<GlyphDensity, readonly [number, number]> = {
  small: [10, 16],
  medium: [14, 22],
  large: [18, 26]
};

export const MICRO_GLYPH_CELL = Object.freeze({
  width: 20,
  height: 28,
  activeWidth: 18,
  activeHeight: 26,
  gutterRight: 1,
  gutterBottom: 1
});

export function microGlyphActiveSize(density: GlyphDensity): readonly [number, number] {
  return ACTIVE_MASK_SIZES[density];
}

export const LUMINANCE_RAMP = [
  " ", ".", "'", ",", ":", ";", "-", "~",
  "+", "*", "x", "%", "#", "&", "@", "█"
] as const;

export const EDGE_GLYPHS = ["-", "/", "|", "\\", "=", "_", "+", "╳"] as const;
export const HALF_BLOCK_GLYPHS = ["▀", "▄", "▌", "▐", "▖", "▗", "▘", "▝"] as const;

export const SPECIAL_GLYPHS = [
  ">", "^", "/", "-", ".", "*", "~", "'",
  "@", "#", "o", "(", ")", "%", ";", "c",
  "&", "░", "·", "+", "▒", "≈", "=", "║",
  "X", "!", "┼", "†", "T", "♞", "♟", "⚑", "⚔",
  "╋", "»", "♚", "›", "◆", "⚒", "✠",
  ...HALF_BLOCK_GLYPHS
] as const;

const ASCII_LETTERS_AND_DIGITS = Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789");

export const GLYPH_ATLAS_CHARS: readonly string[] = Object.freeze(
  Array.from(new Set([
    ...LUMINANCE_RAMP,
    ...EDGE_GLYPHS,
    ...SPECIAL_GLYPHS,
    ...ASCII_LETTERS_AND_DIGITS
  ]))
);

export function cellSizeForDensity(density: GlyphDensity): readonly [number, number] {
  return CELL_SIZES[density];
}

/** World-space pick radius that stays constant in screen pixels across zoom levels. */
export function unitPickRadiusWorld(zoom: number, glyphCellHeight: number): number {
  const safeZoom = Number.isFinite(zoom) ? Math.max(0.15, Math.min(2.0, zoom)) : 1;
  const screenRadius = Math.max(14, Math.max(1, glyphCellHeight) * 1.5);
  return screenRadius / safeZoom;
}

/** Convert a supersampled glyph into a full-color-ready coverage mask with clean gutters. */
export function rasterizeMicroGlyph(
  sourceAlpha: Uint8Array,
  sourceWidth: number,
  sourceHeight: number,
  threshold = 18,
  density: GlyphDensity = "medium"
): Uint8Array {
  const cellWidth = MICRO_GLYPH_CELL.width;
  const cellHeight = MICRO_GLYPH_CELL.height;
  if (!Number.isInteger(sourceWidth) || !Number.isInteger(sourceHeight) ||
      sourceWidth <= 0 || sourceHeight <= 0 || sourceAlpha.length < sourceWidth * sourceHeight ||
      sourceWidth % cellWidth !== 0 || sourceHeight % cellHeight !== 0) {
    throw new RangeError("Glyph source must match the 20×28 Effulgence atlas cells.");
  }
  const output = new Uint8Array(cellWidth * cellHeight);
  const cellScaleX = sourceWidth / cellWidth;
  const cellScaleY = sourceHeight / cellHeight;
  const [activeWidth, activeHeight] = microGlyphActiveSize(density);
  for (let y = 0; y < activeHeight; y += 1) {
    for (let x = 0; x < activeWidth; x += 1) {
      const x0 = Math.floor(x * cellScaleX);
      const y0 = Math.floor(y * cellScaleY);
      const x1 = Math.floor((x + 1) * cellScaleX);
      const y1 = Math.floor((y + 1) * cellScaleY);
      let coverage = 0;
      let samples = 0;
      for (let sy = y0; sy < y1; sy += 1) {
        for (let sx = x0; sx < x1; sx += 1) {
          const alpha = sourceAlpha[sy * sourceWidth + sx] ?? 0;
          if (alpha >= threshold) coverage += alpha;
          samples += 1;
        }
      }
      const antialias = Math.round(coverage / Math.max(1, samples));
      if (antialias >= threshold) output[y * cellWidth + x] = antialias;
    }
  }
  return output;
}

export function normalizeEffulgenceSettings(value: unknown): EffulgenceSettings {
  const candidate = value && typeof value === "object"
    ? value as Partial<EffulgenceSettings>
    : {};
  const density: GlyphDensity = candidate.density === "small" || candidate.density === "large"
    ? candidate.density
    : "medium";
  const bloomIntensity = Number.isFinite(candidate.bloomIntensity)
    ? Math.max(0, Math.min(150, Number(candidate.bloomIntensity)))
    : DEFAULT_EFFULGENCE_SETTINGS.bloomIntensity;
  const terrainAmbient = Number.isFinite(candidate.terrainAmbient)
    ? Math.max(50, Math.min(150, Number(candidate.terrainAmbient)))
    : DEFAULT_EFFULGENCE_SETTINGS.terrainAmbient;
  return {
    density,
    bloomIntensity,
    terrainAmbient,
    terrainTexture: Number.isFinite(candidate.terrainTexture) ? Math.max(0,Math.min(100,Number(candidate.terrainTexture))) : DEFAULT_EFFULGENCE_SETTINGS.terrainTexture,
    shimmerEnabled: typeof candidate.shimmerEnabled === "boolean"
      ? candidate.shimmerEnabled
      : DEFAULT_EFFULGENCE_SETTINGS.shimmerEnabled
  };
}
