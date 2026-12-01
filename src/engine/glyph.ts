import { Container } from "pixi.js";

export type GlyphMaterialKind = "terrain" | "building" | "unit" | "selection" | "vfx" | "utility";

export interface GlyphClipBounds {
  /** Clip edges relative to the glyph centre in its parent-local coordinate space. */
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface GlyphRecordClip {
  left: number;
  top: number;
  right: number;
  bottom: number;
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

// Active footprint clip contexts let later effects inherit the same hard boundary.
const GLYPH_CLIP_CONTEXTS = new WeakMap<Container, GlyphClipBounds>();
const GLYPH_TERRAIN_LIFT_CONTEXTS = new WeakMap<Container, number>();

export interface GlyphSpec {
  char: string;
  x: number;
  y: number;
  size?: number;
  color?: string;
  alpha?: number;
  rotation?: number;
  weight?: "normal" | "bold";
  stroke?: string;
  strokeWidth?: number;
  material?: GlyphMaterialKind;
  height?: number;
  emissive?: number;
  emissiveColor?: string;
  /** Per-character light multiplier, independent of alpha and material color. */
  brightness?: number;
  animated?: boolean;
  normal?: readonly [number, number, number];
  entityId?: string | number;
  /** Optional hard clip rectangle relative to this glyph node. */
  clipBounds?: GlyphClipBounds;
  /** Render-only vertical extrusion in projected screen-up units; never affects world coordinates. */
  visualLift?: number;
}

export interface GlyphInstanceRecord {
  character: string;
  offsetX: number;
  offsetY: number;
  size: number;
  weight: "normal" | "bold";
  color: string;
  stroke?: string;
  strokeWidth: number;
  height: number;
  emissive: number;
  emissiveColor: string;
  brightness: number;
  animated: boolean;
  material: GlyphMaterialKind | null;
  entityId: string | number | null;
  normal: readonly [number, number, number];
  clipBounds?: GlyphClipBounds;
  visualLift: number;
}

/**
 * A scene-graph node containing glyph data only.
 *
 * It intentionally owns no PixiJS Text, Sprite, or per-glyph texture. The
 * Effulgence renderer collects these records and submits them to GPU
 * instanced-quad batches, grouped by world layer.
 */
export class GlyphDisplay extends Container {
  private _text = "";
  private fillColor: string;
  private readonly fontSize: number;
  private readonly fontWeight: "normal" | "bold";
  private readonly strokeColor?: string;
  private readonly strokeWidth: number;
  private readonly material: GlyphMaterialKind | null;
  private readonly glyphHeight: number;
  private readonly emissive: number;
  private readonly emissiveColor: string;
  private readonly brightness: number;
  private readonly animated: boolean;
  private readonly normal: readonly [number, number, number];
  private readonly explicitEntityId: string | number | null;
  private clipBounds: GlyphClipBounds | undefined;
  private visualLift: number;
  private terrainLift = 0;
  private _records: GlyphInstanceRecord[] = [];
  private recordsChanged: (() => void) | null = null;
  readonly style: { fill: string };

  constructor(parent: Container, spec: GlyphSpec) {
    super();
    this.fillColor = spec.color ?? "#a9b99a";
    this.fontSize = Math.max(1, spec.size ?? 14);
    this.fontWeight = spec.weight ?? "normal";
    this.strokeColor = spec.stroke;
    this.strokeWidth = Math.max(0, spec.strokeWidth ?? 0);
    this.material = spec.material ?? null;
    this.glyphHeight = spec.height === undefined ? -1 : clamp01(spec.height);
    this.emissive = Math.max(0, Number.isFinite(spec.emissive) ? spec.emissive! : 0);
    this.emissiveColor = spec.emissiveColor ?? this.fillColor;
    this.brightness = Math.max(0.38, Math.min(1.42, Number.isFinite(spec.brightness) ? spec.brightness! : 1));
    this.animated = spec.animated ?? false;
    this.normal = spec.normal ?? [0, 0, 1];
    this.explicitEntityId = spec.entityId ?? null;
    this.clipBounds = spec.clipBounds ? { ...spec.clipBounds } : undefined;
    this.visualLift = Math.max(0, Number.isFinite(spec.visualLift) ? spec.visualLift! : 0);

    const self = this;
    this.style = Object.defineProperty({}, "fill", {
      enumerable: true,
      get: () => self.fillColor,
      set: (value: string) => self.setFill(value)
    }) as { fill: string };

    this.position.set(spec.x, spec.y);
    this.alpha = spec.alpha ?? 1;
    this.rotation = spec.rotation ?? 0;
    this.text = spec.char;
    parent.addChild(this);
  }

  get text(): string {
    return this._text;
  }

  set text(value: string) {
    const next = String(value ?? "");
    if (next === this._text) return;
    this._text = next;
    this.rebuildRecords();
  }

  get glyphRecords(): readonly GlyphInstanceRecord[] {
    return this._records;
  }

  get fontSizeValue(): number {
    return this.fontSize;
  }

  get fontWeightValue(): "normal" | "bold" {
    return this.fontWeight;
  }

  get fillValue(): string {
    return this.fillColor;
  }

  get materialValue(): GlyphMaterialKind | null {
    return this.material;
  }

  setRecordsChangedListener(listener: (() => void) | null): void {
    this.recordsChanged = listener;
  }

  setFill(color: string): void {
    if (color === this.fillColor) return;
    this.fillColor = color;
    this.rebuildRecords();
  }

  setClipBounds(bounds: GlyphClipBounds | undefined): void {
    if (sameClipBounds(this.clipBounds, bounds)) return;
    this.clipBounds = bounds ? { ...bounds } : undefined;
    this.rebuildRecords();
  }

  get visualLiftValue(): number {
    return this.visualLift + this.terrainLift;
  }

  setVisualLift(value: number): void {
    const next = Math.max(0, Number.isFinite(value) ? value : 0);
    if (Math.abs(next - this.visualLift) < 1e-6) return;
    this.visualLift = next;
    this.rebuildRecords();
  }

  setTerrainLift(value: number): void {
    const next = Math.max(0, Number.isFinite(value) ? value : 0);
    if (Math.abs(next - this.terrainLift) < 1e-6) return;
    this.terrainLift = next;
    this.rebuildRecords();
  }

  private rebuildRecords(): void {
    const characters = splitGlyphText(this._text);
    const advance = glyphAdvance(this.fontSize);
    const startX = -((characters.length - 1) * advance) / 2;
    this._records = characters.map((character, index) => ({
      character,
      offsetX: startX + index * advance,
      offsetY: 0,
      size: this.fontSize,
      weight: this.fontWeight,
      color: this.fillColor,
      ...(this.strokeColor ? { stroke: this.strokeColor } : {}),
      strokeWidth: this.strokeWidth,
      height: this.glyphHeight,
      emissive: this.emissive,
      emissiveColor: this.emissiveColor,
      brightness: this.brightness,
      animated: this.animated,
      material: this.material,
      entityId: this.explicitEntityId,
      normal: this.normal,
      visualLift: this.visualLift + this.terrainLift,
      ...(this.clipBounds ? { clipBounds: this.clipBounds } : {})
    }));
    this.recordsChanged?.();
  }
}

function sameClipBounds(left: GlyphClipBounds | undefined, right: GlyphClipBounds | undefined): boolean {
  if (!left || !right) return left === right;
  return left.left === right.left && left.top === right.top &&
    left.right === right.right && left.bottom === right.bottom;
}

/**
 * Intersect the actual GPU glyph quad with an optional hard clip rectangle.
 * The renderer's quad is size × 0.80 horizontally and size × 1.15 vertically.
 * UV fractions are returned with the clipped geometry so glyphs are cropped,
 * not merely hidden by a smaller transparent overlay.
 */
export function clipGlyphRecord(record: Pick<GlyphInstanceRecord, "size" | "offsetX" | "offsetY" | "clipBounds">): GlyphRecordClip | null {
  const halfWidth = Math.max(0, record.size * 0.4);
  const halfHeight = Math.max(0, record.size * 0.575);
  const bounds = record.clipBounds;
  const left = Math.max(-halfWidth, bounds ? bounds.left - record.offsetX : -halfWidth);
  const right = Math.min(halfWidth, bounds ? bounds.right - record.offsetX : halfWidth);
  const top = Math.max(-halfHeight, bounds ? bounds.top - record.offsetY : -halfHeight);
  const bottom = Math.min(halfHeight, bounds ? bounds.bottom - record.offsetY : halfHeight);
  if (!(right > left) || !(bottom > top)) return null;
  return {
    left, top, right, bottom,
    u0: (left + halfWidth) / Math.max(1e-9, halfWidth * 2),
    v0: (top + halfHeight) / Math.max(1e-9, halfHeight * 2),
    u1: (right + halfWidth) / Math.max(1e-9, halfWidth * 2),
    v1: (bottom + halfHeight) / Math.max(1e-9, halfHeight * 2)
  };
}

/**
 * Apply one parent-local clip rectangle to every glyph below a structure.
 * This is intentionally applied after a building has its final footprint,
 * so legacy starting structures and restored saves use their real outline too.
 */
export function applyGlyphClipBounds(root: Container, bounds: GlyphClipBounds): number {
  if (![bounds.left, bounds.top, bounds.right, bounds.bottom].every(Number.isFinite) ||
      bounds.right <= bounds.left || bounds.bottom <= bounds.top) {
    throw new RangeError("Glyph clip bounds must be a non-empty finite rectangle.");
  }
  let clipped = 0;
  GLYPH_CLIP_CONTEXTS.set(root, { ...bounds });
  const visit = (node: Container, parentX: number, parentY: number, parentScaleX: number, parentScaleY: number): void => {
    const x = parentX + node.position.x * parentScaleX;
    const y = parentY + node.position.y * parentScaleY;
    const scaleX = parentScaleX * node.scale.x;
    const scaleY = parentScaleY * node.scale.y;
    const safeScaleX = Math.abs(scaleX) > 1e-9 ? scaleX : 1;
    const safeScaleY = Math.abs(scaleY) > 1e-9 ? scaleY : 1;
    const localBounds = {
      left: (bounds.left - x) / safeScaleX,
      top: (bounds.top - y) / safeScaleY,
      right: (bounds.right - x) / safeScaleX,
      bottom: (bounds.bottom - y) / safeScaleY
    };
    GLYPH_CLIP_CONTEXTS.set(node, localBounds);
    if (node instanceof GlyphDisplay) {
      node.setClipBounds(localBounds);
      clipped += 1;
      return;
    }
    for (const child of node.children) {
      if (child instanceof Container) visit(child, x, y, scaleX, scaleY);
    }
  };
  for (const child of root.children) {
    if (child instanceof Container) visit(child, 0, 0, 1, 1);
  }
  return clipped;
}

/**
 * Apply a render-only ground elevation to a glyph tree. New glyphs added below
 * the same container inherit this elevation, including effects created later.
 */
export function setGlyphTreeTerrainLift(root: Container, lift: number): number {
  const safeLift = Math.max(0, Number.isFinite(lift) ? lift : 0);
  let updated = 0;
  const visit = (node: Container): void => {
    GLYPH_TERRAIN_LIFT_CONTEXTS.set(node, safeLift);
    if (node instanceof GlyphDisplay) {
      node.setTerrainLift(safeLift);
      updated += 1;
      return;
    }
    for (const child of node.children) {
      if (child instanceof Container) visit(child);
    }
  };
  visit(root);
  return updated;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}

export function splitGlyphText(value: string): string[] {
  return Array.from(value);
}

export function glyphAdvance(fontSize: number): number {
  return Math.max(1, fontSize * 0.68);
}

export function addGlyph(parent: Container, spec: GlyphSpec): GlyphDisplay {
  const inherited = GLYPH_CLIP_CONTEXTS.get(parent);
  const clipBounds = spec.clipBounds ?? (inherited ? {
    left: inherited.left - spec.x,
    top: inherited.top - spec.y,
    right: inherited.right - spec.x,
    bottom: inherited.bottom - spec.y
  } : undefined);
  const glyph = new GlyphDisplay(parent, { ...spec, ...(clipBounds ? { clipBounds } : {}) });
  const inheritedTerrainLift = GLYPH_TERRAIN_LIFT_CONTEXTS.get(parent);
  if (inheritedTerrainLift !== undefined) glyph.setTerrainLift(inheritedTerrainLift);
  return glyph;
}

/** Adds a word as independent glyph nodes, preserving the original custom baseline. */
export function addWord(
  parent: Container,
  word: string,
  x: number,
  y: number,
  size: number,
  color: string,
  spacing = 0.72
): void {
  const letters = splitGlyphText(word);
  const width = (letters.length - 1) * size * spacing;
  letters.forEach((character, index) => {
    const offset = (index * size * spacing) - width / 2;
    const jitter = Math.sin(index * 2.17 + word.length) * size * 0.035;
    addGlyph(parent, {
      char: character,
      x: x + offset,
      y: y + jitter,
      size,
      color,
      weight: "bold"
    });
  });
}
