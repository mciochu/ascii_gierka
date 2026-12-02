import {rotateMapVector} from "./grid.ts";
import {getDepthDescriptor,depthSortKey,barrierKey} from "./depth-order.ts";
import {
  Buffer,
  BufferImageSource,
  BufferUsage,
  Container,
  Geometry,
  Mesh,
  Shader,
  Texture
} from "pixi.js";
import {
  EDGE_GLYPHS,
  GLYPH_ATLAS_CHARS,
  LUMINANCE_RAMP,
  SPECIAL_GLYPHS,
  MICRO_GLYPH_CELL,
  microGlyphActiveSize,
  rasterizeMicroGlyph,
  type GlyphDensity
} from "./effulgence";
import {
  GlyphDisplay,
  clipGlyphRecord,
  type GlyphMaterialKind,
  type GlyphInstanceRecord
} from "./glyph";
import { watchGlyphLayer } from "./glyph-invalidation";

const ATLAS_COLUMNS = 32;
const ATLAS_ROWS = 32;
const ATLAS_CELL_WIDTH = MICRO_GLYPH_CELL.width;
const ATLAS_CELL_HEIGHT = MICRO_GLYPH_CELL.height;
const BASE_GLYPH_BANKS = 3;
const BASE_GLYPH_SLOTS = GLYPH_ATLAS_CHARS.length * BASE_GLYPH_BANKS;
const DENSITY_BANKS: readonly GlyphDensity[] = ["small", "medium", "large"];
const RASTER_SCALE = 8;
const ATLAS_WIDTH = ATLAS_COLUMNS * ATLAS_CELL_WIDTH;
const ATLAS_HEIGHT = ATLAS_ROWS * ATLAS_CELL_HEIGHT;
const ATLAS_CAPACITY = ATLAS_COLUMNS * ATLAS_ROWS;

const INSTANCE_FLOATS = 36;
const INSTANCE_STRIDE_BYTES = INSTANCE_FLOATS * 4;
const INITIAL_INSTANCE_CAPACITY = 4096;

const MATERIAL_IDS: Record<GlyphMaterialKind, number> = {
  terrain: 0,
  building: 1,
  unit: 2,
  selection: 3,
  vfx: 3,
  utility: 0
};

const QUAD_VERTEX = new Float32Array([
  -0.5, -0.5,
  0.5, -0.5,
  0.5, 0.5,
  -0.5, 0.5
]);
const QUAD_UV = new Float32Array([
  0, 0,
  1, 0,
  1, 1,
  0, 1
]);
const QUAD_INDICES = new Uint16Array([0, 1, 2, 0, 2, 3]);

const INSTANCE_VERTEX_SHADER = `#version 300 es
in vec2 aPosition;
in vec2 aUV;
in vec4 aInstanceRect;
in vec4 aInstanceUV;
in vec4 aInstanceTint;
in vec4 aInstanceMeta;
in vec4 aInstanceId;
in vec4 aInstanceNormal;
in vec4 aInstanceEmission;
in vec4 aInstanceClip;
in vec4 aInstanceSourceRect;

out vec2 vUV;
out vec4 vTint;
out vec4 vMeta;
flat out uvec4 vEntityId;
out vec4 vNormal;
out vec4 vEmission;
out vec2 vSourcePosition;
out vec4 vClipBounds;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

void main() {
  vec2 point = aPosition * aInstanceRect.zw;
  float c = aInstanceMeta.x;
  float s = aInstanceMeta.y;
  point = mat2(c, s, -s, c) * point;
  point += aInstanceRect.xy;

  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(point, 1.0)).xy, 0.0, 1.0);

  vUV = mix(aInstanceUV.xy, aInstanceUV.zw, aUV);
  vTint = aInstanceTint;
  vMeta = aInstanceMeta;
  vEntityId = uvec4(round(aInstanceId));
  vNormal = aInstanceNormal;
  vEmission = aInstanceEmission;
  vSourcePosition = aPosition * aInstanceSourceRect.zw + aInstanceSourceRect.xy;
  vClipBounds = aInstanceClip;
}
`;

const DIRECT_GLYPH_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 vUV;
in vec4 vTint;
in vec4 vMeta;
flat in uvec4 vEntityId;
in vec4 vNormal;
in vec4 vEmission;
in vec2 vSourcePosition;
in vec4 vClipBounds;

uniform sampler2D uGlyphAtlas;
uniform float uFlatProjection;
uniform float uTerrainAmbient;
uniform float uGlowIntensity;
uniform float uShimmerEnabled;
uniform float uTime;
out vec4 finalColor;

void main() {
  float mask = texture(uGlyphAtlas, vUV).r;
  float coverage = clamp(mask * vTint.a, 0.0, 1.0);
  if (coverage < 0.025) discard;

  // Building footprints are rectangles in simulation space but parallelograms
  // on the dimetric screen. Clip each fragment in the original map axes so
  // decoration can never spill beyond the projected footprint.
  if (vClipBounds.z > vClipBounds.x && vClipBounds.w > vClipBounds.y) {
    vec2 mapPoint = mat2(vMeta.x, vMeta.y, -vMeta.y, vMeta.x) *
      vec2(vSourcePosition.x, vSourcePosition.y * (uFlatProjection > 0.5 ? 1.0 : 2.0));
    if (mapPoint.x < vClipBounds.x || mapPoint.x > vClipBounds.z ||
        mapPoint.y < vClipBounds.y || mapPoint.y > vClipBounds.w) discard;
  }

  uint material = vEntityId.a & 127u;
  bool animated = (vEntityId.a & 128u) != 0u;
  vec3 normal = normalize(vNormal.xyz);
  float faceLight = max(dot(normal, normalize(vec3(-0.42, -0.5, 0.76))), 0.0);
  float directional = 0.70 + 0.32 * faceLight;
  float relief = clamp(vMeta.z, 0.0, 1.0);
  float elevation = 0.90 + 0.10 * relief;
  float authoredBrightness = clamp(vEmission.a, 0.38, 1.42);
  float terrainLight = material == 0u ? clamp(uTerrainAmbient, 0.5, 1.5) : 1.0;
  float shimmer = animated && uShimmerEnabled > 0.5
    ? 0.94 + 0.06 * (0.5 + 0.5 * sin(uTime * 5.2 + gl_FragCoord.x * 0.013 + gl_FragCoord.y * 0.009))
    : 1.0;
  vec3 color = vTint.rgb * directional * elevation * authoredBrightness * terrainLight * shimmer;
  color += vEmission.rgb * max(vMeta.w, 0.0) * clamp(uGlowIntensity, 0.0, 1.5);
  finalColor = vec4(clamp(color, 0.0, 1.0), coverage);
}
`;

export interface GlyphBatchLayerInput {
  root: Container | null;
  material: GlyphMaterialKind;
  layerId: number;
  ordered?:boolean;
}

export interface GlyphBatchRenderer {
  readonly atlasTexture: Texture;
  setRoots(roots: Array<Container | null> | null): void;
  update(): void;
  destroy(): void;
  stats(): { layers: number; instances: number; uniqueGlyphs: number; capacity: number; dirtyLayerUpdates: number; skippedLayerUpdates: number };
  setView(density: GlyphDensity): void;
  setFlat(flat:boolean):void;
  setCameraQuarter(quarter:number):void;
  setAppearance(terrainAmbient: number, glowIntensity: number, shimmerEnabled: boolean, timeSeconds: number): void;
}

interface AtlasData {
  pixels: Uint8Array;
  source: BufferImageSource;
  texture: Texture;
  lookup: Map<string, number>;
  nextSlot: number;
  dirtyStart: number;
  dirtyEnd: number;
  temporaryCanvas: HTMLCanvasElement;
  temporaryContext: CanvasRenderingContext2D;
  view: { density: GlyphDensity; flat:boolean; quarter:number };
}

interface Transform2D {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  alpha: number;
  visible: boolean;
}

interface LayerBatch {
  input: GlyphBatchLayerInput;
  buffer: Buffer;
  geometry: Geometry;
  mesh: Mesh<Geometry, Shader>;
  data: Float32Array;
  capacity: number;
  count: number;
  dirty: boolean;
  updates: number;
  skipped: number;
}

function createAtlas(): AtlasData {
  const pixels = new Uint8Array(ATLAS_WIDTH * ATLAS_HEIGHT);
  const source = new BufferImageSource({
    resource: pixels,
    width: ATLAS_WIDTH,
    height: ATLAS_HEIGHT,
    format: "r8unorm",
    scaleMode: "nearest",
    alphaMode: "no-premultiply-alpha"
  });
  const texture = new Texture({ source });
  const temporaryCanvas = document.createElement("canvas");
  temporaryCanvas.width = ATLAS_CELL_WIDTH * RASTER_SCALE;
  temporaryCanvas.height = ATLAS_CELL_HEIGHT * RASTER_SCALE;
  const temporaryContext = temporaryCanvas.getContext("2d", { willReadFrequently: true });
  if (!temporaryContext) throw new Error("Cannot create the Effulgence monochrome glyph rasterizer.");

  const atlas: AtlasData = {
    pixels, source, texture, lookup: new Map(), nextSlot: BASE_GLYPH_SLOTS,
    dirtyStart: Number.POSITIVE_INFINITY,
    dirtyEnd: 0,
    temporaryCanvas,
    temporaryContext,
    view: { density: "medium", flat:false,quarter:0 }
  };

  // Three fixed banks provide distinct low, standard and high-detail glyph masks.
  for (const [bank, density] of DENSITY_BANKS.entries()) {
    for (const [glyphIndex, character] of GLYPH_ATLAS_CHARS.entries()) {
      rasterizeGlyph(atlas, character, bank * GLYPH_ATLAS_CHARS.length + glyphIndex, "normal", density);
    }
  }
  flushAtlas(atlas);
  return atlas;
}

function drawHalfBlock(context: CanvasRenderingContext2D, character: string, density: GlyphDensity): boolean {
  const [activeColumns, activeRows] = microGlyphActiveSize(density);
  const width = activeColumns * RASTER_SCALE;
  const height = activeRows * RASTER_SCALE;
  const halfWidth = Math.floor(width / 2);
  const halfHeight = Math.floor(height / 2);
  const blocks: Record<string, [number, number, number, number]> = {
    "█": [0, 0, width, height], "▀": [0, 0, width, halfHeight], "▄": [0, halfHeight, width, height - halfHeight],
    "▌": [0, 0, halfWidth, height], "▐": [halfWidth, 0, width - halfWidth, height],
    "▖": [0, halfHeight, halfWidth, height - halfHeight], "▗": [halfWidth, halfHeight, width - halfWidth, height - halfHeight],
    "▘": [0, 0, halfWidth, halfHeight], "▝": [halfWidth, 0, width - halfWidth, halfHeight]
  };
  const block = blocks[character];
  if (!block) return false;
  context.fillRect(block[0], block[1], block[2], block[3]);
  return true;
}

function rasterizeGlyph(
  atlas: AtlasData,
  character: string,
  index: number,
  weight: "normal" | "bold",
  density: GlyphDensity
): void {
  const context = atlas.temporaryContext;
  context.clearRect(0, 0, atlas.temporaryCanvas.width, atlas.temporaryCanvas.height);
  context.fillStyle = "#ffffff";
  context.save();
  const [activeColumns, activeRows] = microGlyphActiveSize(density);
  context.beginPath();
  context.rect(0, 0, activeColumns * RASTER_SCALE, activeRows * RASTER_SCALE);
  context.clip();
  const displayCharacter = character;
  const isBlock = drawHalfBlock(context, character, density);
  if (!isBlock && displayCharacter !== " ") {
    context.textAlign = "center";
    context.textBaseline = "middle";
    const fontPixels = Math.round(activeRows * RASTER_SCALE * 0.92);
    context.font = (weight === "bold" ? "700 " : "500 ") +
      fontPixels + 'px "JetBrains Mono", "IBM Plex Mono", "Cascadia Mono", "Segoe UI Symbol", Consolas, monospace';
    context.fillText(
      displayCharacter,
      activeColumns * RASTER_SCALE / 2,
      activeRows * RASTER_SCALE / 2
    );
  }
  context.restore();

  const image = context.getImageData(0, 0, atlas.temporaryCanvas.width, atlas.temporaryCanvas.height);
  const alpha = new Uint8Array(atlas.temporaryCanvas.width * atlas.temporaryCanvas.height);
  for (let i = 0; i < alpha.length; i += 1) alpha[i] = image.data[i * 4 + 3] ?? 0;
  const micro = rasterizeMicroGlyph(alpha, atlas.temporaryCanvas.width, atlas.temporaryCanvas.height, 18, density);

  const column = index % ATLAS_COLUMNS;
  const row = Math.floor(index / ATLAS_COLUMNS);
  const atlasX = column * ATLAS_CELL_WIDTH;
  const atlasY = row * ATLAS_CELL_HEIGHT;
  for (let y = 0; y < ATLAS_CELL_HEIGHT; y += 1) {
    for (let x = 0; x < ATLAS_CELL_WIDTH; x += 1) {
      atlas.pixels[(atlasY + y) * ATLAS_WIDTH + atlasX + x] = micro[y * ATLAS_CELL_WIDTH + x] ?? 0;
    }
  }

  atlas.dirtyStart = Math.min(atlas.dirtyStart, index * ATLAS_CELL_WIDTH * ATLAS_CELL_HEIGHT);
  atlas.dirtyEnd = Math.max(atlas.dirtyEnd, (index + 1) * ATLAS_CELL_WIDTH * ATLAS_CELL_HEIGHT);
}

function flushAtlas(atlas: AtlasData): void {
  if (!Number.isFinite(atlas.dirtyStart) || atlas.dirtyEnd <= atlas.dirtyStart) return;
  // Atlas slots are two-dimensional tiles, not a contiguous row-major span.
  // Upload the full atlas only when new glyphs were rasterized (rare event).
  atlas.source.update();
  atlas.dirtyStart = Number.POSITIVE_INFINITY;
  atlas.dirtyEnd = 0;
}

function atlasSlot(atlas: AtlasData, character: string, weight: "normal" | "bold"): number {
  const densityBank = DENSITY_BANKS.indexOf(atlas.view.density);
  const baseIndex = GLYPH_ATLAS_CHARS.indexOf(character as (typeof GLYPH_ATLAS_CHARS)[number]);
  if (weight === "normal" && baseIndex >= 0) {
    return Math.max(0, densityBank) * GLYPH_ATLAS_CHARS.length + baseIndex;
  }

  const key = atlas.view.density + ":" + weight + ":" + character;
  const existing = atlas.lookup.get(key);
  if (existing !== undefined) return existing;

  if (atlas.nextSlot >= ATLAS_CAPACITY) {
    return Math.max(0, densityBank) * GLYPH_ATLAS_CHARS.length + 8;
  }
  const slot = atlas.nextSlot++;
  atlas.lookup.set(key, slot);
  rasterizeGlyph(atlas, character, slot, weight, atlas.view.density);
  return slot;
}

function colorChannels(color: string): [number, number, number] {
  const normalized = color.startsWith("#") ? color.slice(1) : color;
  const expanded = normalized.length === 3
    ? normalized.split("").map((part) => part + part).join("")
    : normalized;
  const value = Number.parseInt(expanded, 16);
  if (!Number.isFinite(value)) return [0.66, 0.73, 0.6];
  return [
    ((value >> 16) & 255) / 255,
    ((value >> 8) & 255) / 255,
    (value & 255) / 255
  ];
}

function hashEntityId(value: string | number): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, Math.floor(value)) & 0xffffff;
  let hash = 2166136261;
  for (const char of String(value)) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  return hash & 0xffffff;
}

function materialDefaultHeight(material: GlyphMaterialKind): number {
  switch (material) {
    case "building": return 0.62;
    case "unit": return 0.24;
    case "selection": return 0.025;
    case "vfx": return 0.18;
    case "utility": return 0.02;
    default: return 0.06;
  }
}

function composeTransform(parent: Transform2D, node: Container): Transform2D {
  const cosine = Math.cos(parent.rotation);
  const sine = Math.sin(parent.rotation);
  const localX = node.position.x * parent.scaleX;
  const localY = node.position.y * parent.scaleY;
  return {
    x: parent.x + localX * cosine - localY * sine,
    y: parent.y + localX * sine + localY * cosine,
    scaleX: parent.scaleX * node.scale.x,
    scaleY: parent.scaleY * node.scale.y,
    rotation: parent.rotation + node.rotation,
    alpha: parent.alpha * node.alpha,
    visible: parent.visible && node.visible && node.renderable
  };
}

function instanceValues(
  atlas: AtlasData,
  layer: LayerBatch,
  record: GlyphInstanceRecord,
  transform: Transform2D,
  entityLabel: string | number,
  data: Float32Array,
  offset: number
): number {
  const material = record.material ?? layer.input.material;
  const materialId = MATERIAL_IDS[material] ?? MATERIAL_IDS[layer.input.material];
  const entityId = hashEntityId(record.entityId ?? entityLabel);
  const [red, green, blue] = colorChannels(record.color);
  const character = record.character;
  const slot = atlasSlot(atlas, character, record.weight);
  const column = slot % ATLAS_COLUMNS;
  const row = Math.floor(slot / ATLAS_COLUMNS);
  const [activeWidth, activeHeight] = microGlyphActiveSize(atlas.view.density);

  let u0 = (column * ATLAS_CELL_WIDTH + 0.5) / ATLAS_WIDTH;
  let v0 = (row * ATLAS_CELL_HEIGHT + 0.5) / ATLAS_HEIGHT;
  let u1 = (column * ATLAS_CELL_WIDTH + activeWidth - 0.5) / ATLAS_WIDTH;
  let v1 = (row * ATLAS_CELL_HEIGHT + activeHeight - 0.5) / ATLAS_HEIGHT;

  // Unclipped glyphs use their full quad. Footprint-clipped glyphs are cropped
  // per fragment in the GPU shader after the camera projection, which preserves
  // the exact parallelogram boundary instead of an incorrect screen rectangle.
  const halfWidth = record.size * 0.4;
  const halfHeight = record.size * 0.575;
  const clipped = record.clipBounds
    ? { left: -halfWidth, right: halfWidth, top: -halfHeight, bottom: halfHeight, u0: 0, v0: 0, u1: 1, v1: 1 }
    : clipGlyphRecord(record);
  if (!clipped) return offset;
  // Counter-transform each glyph after projecting its anchor. This cancels the
  // camera's dimetric shear/vertical compression for the glyph quad only, so
  // map positions gain depth while letters stay upright and crisp on screen.
  const glyphScaleX = transform.scaleX;
  const glyphScaleY = transform.scaleY * (atlas.view.flat?1:2);
  const rotation = transform.rotation - (atlas.view.flat?0:Math.PI / 4);
  const cosine = Math.cos(rotation);
  const sine = Math.sin(rotation);
  const localCenterX = (clipped.left + clipped.right) * 0.5;
  const localCenterY = (clipped.top + clipped.bottom) * 0.5;
  const centerX = localCenterX * glyphScaleX;
  const centerY = localCenterY * glyphScaleY;
  const visualLift = atlas.view.flat?0:Math.max(0, record.visualLift ?? 0);
  // Inverse of the camera's dimetric matrix: (-√2, -√2) in map space
  // becomes a pure screen-up translation. The source clip coordinates below
  // deliberately do not include this lift, so the ground footprint stays exact.
  const lift=rotateMapVector(-Math.SQRT2*visualLift,-Math.SQRT2*visualLift,-atlas.view.quarter);
  const liftX=lift.x*transform.scaleX,liftY=lift.y*transform.scaleY;
  const baseX = transform.x +
    (record.offsetX * glyphScaleX + centerX) * cosine -
    (record.offsetY * glyphScaleY + centerY) * sine +
    liftX * Math.cos(transform.rotation) - liftY * Math.sin(transform.rotation);
  const baseY = transform.y +
    (record.offsetX * glyphScaleX + centerX) * sine +
    (record.offsetY * glyphScaleY + centerY) * cosine +
    liftX * Math.sin(transform.rotation) + liftY * Math.cos(transform.rotation);
  const width = (clipped.right - clipped.left) * Math.abs(glyphScaleX);
  const height = (clipped.bottom - clipped.top) * Math.abs(glyphScaleY);

  const originalU0 = u0;
  const originalV0 = v0;
  const originalU1 = u1;
  const originalV1 = v1;
  u0 = originalU0 + (originalU1 - originalU0) * clipped.u0;
  v0 = originalV0 + (originalV1 - originalV0) * clipped.v0;
  u1 = originalU0 + (originalU1 - originalU0) * clipped.u1;
  v1 = originalV0 + (originalV1 - originalV0) * clipped.v1;
  const alpha = Math.max(0, Math.min(1, transform.alpha));
  const materialLayerByte = materialId | (record.animated ? 128 : 0);
  const normal = record.normal;
  const heightValue = record.height >= 0 ? record.height : materialDefaultHeight(material);

  data[offset] = baseX;
  data[offset + 1] = baseY;
  data[offset + 2] = width;
  data[offset + 3] = height;
  data[offset + 4] = u0;
  data[offset + 5] = v0;
  data[offset + 6] = u1;
  data[offset + 7] = v1;
  data[offset + 8] = red;
  data[offset + 9] = green;
  data[offset + 10] = blue;
  data[offset + 11] = alpha;
  data[offset + 12] = cosine;
  data[offset + 13] = sine;
  data[offset + 14] = heightValue;
  data[offset + 15] = record.emissive;
  data[offset + 16] = entityId & 255;
  data[offset + 17] = (entityId >> 8) & 255;
  data[offset + 18] = (entityId >> 16) & 255;
  data[offset + 19] = materialLayerByte;
  data[offset + 20] = normal[0];
  data[offset + 21] = normal[1];
  data[offset + 22] = normal[2];
  data[offset + 23] = record.animated ? 1 : 0;
  const [emissionRed, emissionGreen, emissionBlue] = colorChannels(record.emissiveColor);
  data[offset + 24] = emissionRed;
  data[offset + 25] = emissionGreen;
  data[offset + 26] = emissionBlue;
  data[offset + 27] = record.brightness;
  if (record.clipBounds) {
    data[offset + 28] = record.clipBounds.left * transform.scaleX;
    data[offset + 29] = record.clipBounds.top * transform.scaleY;
    data[offset + 30] = record.clipBounds.right * transform.scaleX;
    data[offset + 31] = record.clipBounds.bottom * transform.scaleY;
  } else {
    // Invalid bounds disable fragment clipping for ordinary map glyphs.
    data[offset + 28] = 1;
    data[offset + 29] = 1;
    data[offset + 30] = -1;
    data[offset + 31] = -1;
  }
  data[offset + 32] = (record.offsetX + localCenterX) * transform.scaleX;
  data[offset + 33] = (record.offsetY + localCenterY) * transform.scaleY;
  data[offset + 34] = (clipped.right - clipped.left) * Math.abs(transform.scaleX);
  data[offset + 35] = (clipped.bottom - clipped.top) * Math.abs(transform.scaleY);
  return offset + INSTANCE_FLOATS;
}

function createLayerBatch(input: GlyphBatchLayerInput, shader: Shader): LayerBatch {
  const capacity = INITIAL_INSTANCE_CAPACITY;
  const data = new Float32Array(capacity * INSTANCE_FLOATS);
  const buffer = new Buffer({
    data,
    usage: BufferUsage.VERTEX | BufferUsage.COPY_DST,
    shrinkToFit: false,
    label: "Effulgence · " + input.material + " instances"
  });

  const geometry = new Geometry({
    attributes: {
      aPosition: { buffer: QUAD_VERTEX, format: "float32x2" },
      aUV: { buffer: QUAD_UV, format: "float32x2" },
      aInstanceRect: {
        buffer, format: "float32x4", stride: INSTANCE_STRIDE_BYTES,
        offset: 0, instance: true, divisor: 1
      },
      aInstanceUV: {
        buffer, format: "float32x4", stride: INSTANCE_STRIDE_BYTES,
        offset: 16, instance: true, divisor: 1
      },
      aInstanceTint: {
        buffer, format: "float32x4", stride: INSTANCE_STRIDE_BYTES,
        offset: 32, instance: true, divisor: 1
      },
      aInstanceMeta: {
        buffer, format: "float32x4", stride: INSTANCE_STRIDE_BYTES,
        offset: 48, instance: true, divisor: 1
      },
      aInstanceId: {
        buffer, format: "float32x4", stride: INSTANCE_STRIDE_BYTES,
        offset: 64, instance: true, divisor: 1
      },
      aInstanceNormal: {
        buffer, format: "float32x4", stride: INSTANCE_STRIDE_BYTES,
        offset: 80, instance: true, divisor: 1
      },
      aInstanceEmission: {
        buffer, format: "float32x4", stride: INSTANCE_STRIDE_BYTES,
        offset: 96, instance: true, divisor: 1
      },
      aInstanceClip: {
        buffer, format: "float32x4", stride: INSTANCE_STRIDE_BYTES,
        offset: 112, instance: true, divisor: 1
      },
      aInstanceSourceRect: {
        buffer, format: "float32x4", stride: INSTANCE_STRIDE_BYTES,
        offset: 128, instance: true, divisor: 1
      }
    },
    indexBuffer: QUAD_INDICES,
    instanceCount: 0
  });

  const mesh = new Mesh({ geometry, shader });
  mesh.label = "Effulgence GPU batch · " + input.material;
  mesh.eventMode = "none";
  input.root?.addChild(mesh);
  return { input, buffer, geometry, mesh, data, capacity, count: 0, dirty: true, updates: 0, skipped: 0 };
}

function countGlyphInstances(node: Container): number {
  let total = node instanceof GlyphDisplay ? node.glyphRecords.reduce((sum, record) => sum + (record.stroke && record.strokeWidth > 0 ? 9 : 1), 0) : 0;
  for (const child of node.children) {
    if (child instanceof Mesh) continue;
    if (child instanceof Container) total += countGlyphInstances(child);
  }
  return total;
}

function appendInstances(
  node: Container,
  layer: LayerBatch,
  atlas: AtlasData,
  parentTransform: Transform2D,
  inheritedEntityId: string | number,
  data: Float32Array,
  initialOffset: number
): number {
  const transform = composeTransform(parentTransform, node);
  if (!transform.visible || transform.alpha <= 0) return initialOffset;

  let offset = initialOffset;
  const entityLabel = node.label || inheritedEntityId;

  if (node instanceof GlyphDisplay) {
    for (const record of node.glyphRecords) {
      if (record.stroke && record.strokeWidth > 0) {
        const distance = record.strokeWidth;
        const outlineOffsets = [
          [-1, 0], [1, 0], [0, -1], [0, 1],
          [-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]
        ];
        for (const [dx, dy] of outlineOffsets) {
          offset = instanceValues(atlas, layer, {
            ...record,
            offsetX: record.offsetX + dx * distance,
            offsetY: record.offsetY + dy * distance,
            color: record.stroke,
            stroke: undefined,
            strokeWidth: 0,
            emissive: 0
          }, transform, entityLabel, data, offset);
        }
      }
      offset = instanceValues(atlas, layer, record, transform, entityLabel, data, offset);
    }
    return offset;
  }

  for (const child of node.children) {
    if (child instanceof Mesh) continue;
    if (child instanceof Container) {
      offset = appendInstances(
        child, layer, atlas, transform, entityLabel, data, offset
      );
    }
  }
  return offset;
}

function createGlyphShader(atlas: Texture, appearance: {
  uTerrainAmbient: { value: number; type: "f32" };
  uFlatProjection: { value:number; type:"f32" };
  uGlowIntensity: { value: number; type: "f32" };
  uShimmerEnabled: { value: number; type: "f32" };
  uTime: { value: number; type: "f32" };
}): Shader {
  return Shader.from({
    gl: {
      vertex: INSTANCE_VERTEX_SHADER,
      fragment: DIRECT_GLYPH_FRAGMENT_SHADER
    },
    resources: {
      uGlyphAtlas: atlas.source,
      uGlyphAtlasSampler: atlas.source.style,
      appearance
    }
  });
}

export function createGlyphBatchRenderer(
  layers: GlyphBatchLayerInput[]
): GlyphBatchRenderer {
  const atlas = createAtlas();
  const appearance = {
    uTerrainAmbient: { value: 1, type: "f32" as const },
    uFlatProjection: {value:0,type:"f32" as const},
    uGlowIntensity: { value: 0.85, type: "f32" as const },
    uShimmerEnabled: { value: 1, type: "f32" as const },
    uTime: { value: 0, type: "f32" as const }
  };
  const shader = createGlyphShader(atlas.texture, appearance);
  const batches = layers.map((layer) => createLayerBatch(layer, shader));
  for (const batch of batches) if (batch.input.root) watchGlyphLayer(batch.input.root, () => { batch.dirty = true; });

  const identityTransform: Transform2D = {
    x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0,
    alpha: 1, visible: true
  };
  let totalInstances = 0;

  const orderedPools=new Map<LayerBatch,LayerBatch[]>();
  const fill=(batch:LayerBatch,children:readonly Container[]):number=>{
    let required=0;
    for(const child of children)required+=countGlyphInstances(child);
    if(required>batch.capacity){
      let nextCapacity=batch.capacity;while(nextCapacity<required)nextCapacity*=2;
      const nextData=new Float32Array(nextCapacity*INSTANCE_FLOATS);
      batch.buffer.data=nextData;batch.data=nextData;batch.capacity=nextCapacity;
    }
    let offset=0;
    for(const child of children)offset=appendInstances(child,batch,atlas,identityTransform,
      "layer-"+batch.input.layerId,batch.data,offset);
    batch.count=Math.floor(offset/INSTANCE_FLOATS);batch.geometry.instanceCount=batch.count;
    batch.mesh.visible=batch.count>0;
    if(batch.count)batch.buffer.update(batch.count*INSTANCE_STRIDE_BYTES,0);
    return batch.count;
  };
  const dispose=(batch:LayerBatch)=>{
    batch.mesh.parent?.removeChild(batch.mesh);
    batch.mesh.destroy({children:true});batch.geometry.destroy();batch.buffer.destroy();
  };
  const update = (): void => {
    totalInstances=0;
    for(const batch of batches){
      if(!batch.dirty){batch.skipped++;totalInstances+=batch.count;continue;}
      batch.dirty=false;batch.updates++;
      const root=batch.input.root;
      if(!root){batch.count=0;batch.geometry.instanceCount=0;batch.mesh.visible=false;continue;}
      const children=root.children.filter((c):c is Container=>c instanceof Container&&!(c instanceof Mesh));
      if(!batch.input.ordered){
        if(root.sortableChildren)root.sortChildren();
        totalInstances+=fill(batch,root.children.filter((c):c is Container=>c instanceof Container&&!(c instanceof Mesh)));
        continue;
      }
      const descriptors=children.map(child=>({child,d:getDepthDescriptor(child)}));
      const barriers=descriptors.filter(e=>e.d.barrier).map(e=>e.d).sort((a,b)=>barrierKey(a,atlas.view.quarter)-barrierKey(b,atlas.view.quarter));
      const cuts=[...new Set(barriers.map(d=>barrierKey(d,atlas.view.quarter)))];
      const bands=Array.from({length:cuts.length+1},()=>[] as {child:Container;key:number}[]);
      for(const {child,d} of descriptors){
        const key=depthSortKey(d,barriers,atlas.view.flat,atlas.view.quarter);
        if(child.zIndex!==key)child.zIndex=key;
        if(d.barrier)continue;
        let band=0;while(band<cuts.length&&key>cuts[band]!)band++;
        bands[band]!.push({child,key});
      }
      const pool=orderedPools.get(batch)??[];orderedPools.set(batch,pool);
      while(pool.length<cuts.length)pool.push(createLayerBatch(batch.input,shader));
      let total=0;
      for(let i=0;i<bands.length;i++){
        const run=i===0?batch:pool[i-1]!;
        const previous=cuts[i-1],next=cuts[i];
        run.mesh.zIndex=previous===undefined?(next===undefined?0:next-1):next===undefined?previous+1:(previous+next)/2;
        const sorted=bands[i]!.sort((a,b)=>a.key-b.key).map(e=>e.child);
        total+=fill(run,sorted);
      }
      for(let i=cuts.length;i<pool.length;i++){const run=pool[i]!;run.mesh.visible=false;run.geometry.instanceCount=0;run.count=0;}
      batch.count=total;totalInstances+=total;
      if(root.sortableChildren)root.sortChildren();
    }
    flushAtlas(atlas);
  };

  update();

  return {
    atlasTexture: atlas.texture,
    setView(density: GlyphDensity): void {
      if (atlas.view.density === density) return;
      atlas.view = { ...atlas.view,density };
      for (const batch of batches) batch.dirty = true;
    },
    setFlat(flat:boolean):void {
      if(atlas.view.flat===flat)return;
      atlas.view={...atlas.view,flat};appearance.uFlatProjection.value=flat?1:0;
      for(const batch of batches)batch.dirty=true;
    },
    setCameraQuarter(quarter:number):void {atlas.view.quarter=quarter;for(const batch of batches)batch.dirty=true;},
    setAppearance(terrainAmbient: number, glowIntensity: number, shimmerEnabled: boolean, timeSeconds: number): void {
      appearance.uTerrainAmbient.value = Number.isFinite(terrainAmbient) ? Math.max(0.5, Math.min(1.5, terrainAmbient)) : 1;
      appearance.uGlowIntensity.value = Number.isFinite(glowIntensity) ? Math.max(0, Math.min(1.5, glowIntensity)) : 0.85;
      appearance.uShimmerEnabled.value = shimmerEnabled ? 1 : 0;
      appearance.uTime.value = Number.isFinite(timeSeconds) ? timeSeconds : 0;
    },
    setRoots(roots: Array<Container | null> | null): void {
      batches.forEach((batch, index) => {
        const nextRoot = roots?.[index] ?? null;
        if (batch.input.root === nextRoot) return;
        for(const extra of orderedPools.get(batch)??[])dispose(extra);
        orderedPools.delete(batch);
        if (batch.input.root && batch.mesh.parent === batch.input.root) {
          batch.input.root.removeChild(batch.mesh);
        }
        batch.input = { ...batch.input, root: nextRoot };
        batch.dirty = true;
        if (nextRoot) {
          watchGlyphLayer(nextRoot, () => { batch.dirty = true; });
          nextRoot.addChild(batch.mesh);
        } else batch.mesh.visible = false;
      });
    },
    update,
    destroy(): void {
      for(const batch of batches){for(const extra of orderedPools.get(batch)??[])dispose(extra);dispose(batch);}
      orderedPools.clear();
      shader.destroy();
      atlas.texture.destroy(false);
      atlas.source.destroy();
    },
    stats: () => ({
      layers: batches.length+[...orderedPools.values()].reduce((sum,pool)=>sum+pool.filter(b=>b.mesh.visible).length,0),
      instances: totalInstances,
      uniqueGlyphs: atlas.nextSlot,
      capacity: ATLAS_CAPACITY,
      dirtyLayerUpdates: batches.reduce((sum, batch) => sum + batch.updates, 0),
      skippedLayerUpdates: batches.reduce((sum, batch) => sum + batch.skipped, 0)
    })
  };
}

export const EFFULGENCE_GLYPH_ATLAS = Object.freeze({
  columns: ATLAS_COLUMNS,
  rows: ATLAS_ROWS,
  cellWidth: ATLAS_CELL_WIDTH,
  cellHeight: ATLAS_CELL_HEIGHT,
  activeWidth: MICRO_GLYPH_CELL.activeWidth,
  activeHeight: MICRO_GLYPH_CELL.activeHeight,
  reservedBanks: BASE_GLYPH_BANKS,
  reservedSlots: BASE_GLYPH_SLOTS,
  gutterRight: MICRO_GLYPH_CELL.gutterRight,
  gutterBottom: MICRO_GLYPH_CELL.gutterBottom,
  capacity: ATLAS_CAPACITY,
  fixedSlots: {
    ramp: LUMINANCE_RAMP.length,
    edges: EDGE_GLYPHS.length,
    special: SPECIAL_GLYPHS.length
  }
});
