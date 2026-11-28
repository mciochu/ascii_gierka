export type GlyphDensity = "small" | "medium" | "large";

export interface EffulgenceSettings {
  density: GlyphDensity;
  /** Emission strength for authored fire and light accents. */
  bloomIntensity: number;
  /** Multiplier applied only to terrain glyphs. */
  terrainAmbient: number;
  /** Animate glyphs explicitly marked as water, smoke or fire. */
  shimmerEnabled: boolean;
}

export const DEFAULT_EFFULGENCE_SETTINGS: Readonly<EffulgenceSettings> = Object.freeze({
  density: "medium",
  bloomIntensity: 85,
  terrainAmbient: 100,
  shimmerEnabled: true
});

export const EFFULGENCE_SETTINGS_KEY = "dominium.effulgence.settings.v1";

const CELL_SIZES: Record<GlyphDensity, readonly [number, number]> = {
  small: [4, 6],
  medium: [5, 7],
  large: [6, 8]
};

export const MICRO_GLYPH_CELL = Object.freeze({
  width: 6,
  height: 8,
  activeWidth: 4,
  activeHeight: 6,
  gutterRight: 1,
  gutterBottom: 1
});

export function microGlyphActiveSize(density: GlyphDensity): readonly [number, number] {
  const [cellWidth, cellHeight] = CELL_SIZES[density];
  return [cellWidth - 1, cellHeight - 1];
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
  "X", "!", "┼", "†", "T", "♞", "♟", "⚑",
  ...HALF_BLOCK_GLYPHS
] as const;

export const GLYPH_ATLAS_CHARS = [
  ...LUMINANCE_RAMP,
  ...EDGE_GLYPHS,
  ...SPECIAL_GLYPHS
] as const;

export function cellSizeForDensity(density: GlyphDensity): readonly [number, number] {
  return CELL_SIZES[density];
}

/** World-space pick radius that stays constant in screen pixels across zoom levels. */
export function unitPickRadiusWorld(zoom: number, glyphCellHeight: number): number {
  const safeZoom = Number.isFinite(zoom) ? Math.max(0.15, Math.min(2.0, zoom)) : 1;
  const screenRadius = Math.max(14, Math.max(1, glyphCellHeight) * 1.5);
  return screenRadius / safeZoom;
}

/** Convert a high-resolution alpha mask into one 1-bit glyph with a right/bottom gutter. */
export function rasterizeMicroGlyph(
  sourceAlpha: Uint8Array,
  sourceWidth: number,
  sourceHeight: number,
  threshold = 160,
  density: GlyphDensity = "medium"
): Uint8Array {
  if (!Number.isInteger(sourceWidth) || !Number.isInteger(sourceHeight) ||
      sourceWidth <= 0 || sourceHeight <= 0 || sourceAlpha.length < sourceWidth * sourceHeight ||
      sourceWidth % MICRO_GLYPH_CELL.width !== 0 || sourceHeight % MICRO_GLYPH_CELL.height !== 0) {
    throw new RangeError("Micro-glyph source must be a complete 6×8 atlas cell grid.");
  }
  const output = new Uint8Array(MICRO_GLYPH_CELL.width * MICRO_GLYPH_CELL.height);
  const cellScaleX = sourceWidth / MICRO_GLYPH_CELL.width;
  const cellScaleY = sourceHeight / MICRO_GLYPH_CELL.height;
  const [activeWidth, activeHeight] = microGlyphActiveSize(density);
  for (let y = 0; y < activeHeight; y += 1) {
    for (let x = 0; x < activeWidth; x += 1) {
      const x0 = Math.floor(x * cellScaleX);
      const y0 = Math.floor(y * cellScaleY);
      const x1 = Math.floor((x + 1) * cellScaleX);
      const y1 = Math.floor((y + 1) * cellScaleY);
      let lit = false;
      for (let sy = y0; sy < y1 && !lit; sy += 1) {
        for (let sx = x0; sx < x1; sx += 1) {
          if ((sourceAlpha[sy * sourceWidth + sx] ?? 0) >= threshold) {
            lit = true;
            break;
          }
        }
      }
      output[y * MICRO_GLYPH_CELL.width + x] = lit ? 255 : 0;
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
    shimmerEnabled: typeof candidate.shimmerEnabled === "boolean"
      ? candidate.shimmerEnabled
      : DEFAULT_EFFULGENCE_SETTINGS.shimmerEnabled
  };
}