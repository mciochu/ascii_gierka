/// <reference types="vite/client" />

/**
 * WebAssembly bridge to the Rust DOMINIUM simulation core.
 * The browser UI remains TypeScript/PixiJS; authoritative simulation state is
 * passed through a compact JSON ABI so existing local saves remain portable.
 */

type RustExports = WebAssembly.Exports & {
  memory: WebAssembly.Memory;
  alloc: (length: number) => number;
  dealloc: (pointer: number, length: number) => void;
  dispatch: (pointer: number, length: number) => bigint;
  free_result: (pointer: number, length: number) => void;
};

let rust: RustExports | null = null;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function appBaseUrl(): string {
  // Use Vite's statically replaced base path (the app is served under /dominium/ on VPS).
  return import.meta.env.BASE_URL;
}

/** Initializes the engine once. A byte source may be supplied by Node tests. */
export async function initRustEngine(source?: ArrayBuffer | Uint8Array): Promise<void> {
  if (rust) return;

  let bytes: ArrayBuffer | Uint8Array;
  if (source) {
    bytes = source;
  } else {
    const response = await fetch(`${appBaseUrl()}wasm/dominium_engine.wasm`, {
      cache: "no-cache",
      credentials: "same-origin"
    });
    if (!response.ok) {
      throw new Error(`Nie można pobrać silnika Rust/WASM (HTTP ${response.status}).`);
    }
    bytes = await response.arrayBuffer();
  }

  const result = await WebAssembly.instantiate(bytes, {}) as unknown as WebAssembly.WebAssemblyInstantiatedSource;
  const exports = result.instance.exports as RustExports;
  if (!(exports.memory instanceof WebAssembly.Memory) ||
      typeof exports.alloc !== "function" ||
      typeof exports.dealloc !== "function" ||
      typeof exports.dispatch !== "function" ||
      typeof exports.free_result !== "function") {
    throw new Error("Plik WASM nie udostępnia kompletnego interfejsu DOMINIUM.");
  }
  rust = exports;
}

/** True after the WebAssembly module has been instantiated. */
export function rustEngineReady(): boolean {
  return rust !== null;
}

/**
 * Calls a Rust operation. Returns null only before initialization so the
 * transition can retain its tested TypeScript fallback in non-browser tools.
 */
export function rustCall<T = unknown>(
  operation: string,
  state?: unknown,
  args: Record<string, unknown> = {}
): T | null {
  const engine = rust;
  if (!engine) return null;

  const input = encoder.encode(JSON.stringify({ operation, state: state ?? null, args }));
  const inputPointer = engine.alloc(input.length);
  let packed: bigint;
  try {
    new Uint8Array(engine.memory.buffer, inputPointer, input.length).set(input);
    packed = engine.dispatch(inputPointer, input.length);
  } finally {
    engine.dealloc(inputPointer, input.length);
  }

  const outputPointer = Number((packed >> 32n) & 0xffff_ffffn);
  const outputLength = Number(packed & 0xffff_ffffn);
  if (!outputPointer || !outputLength) {
    throw new Error(`Silnik Rust nie zwrócił odpowiedzi dla operacji: ${operation}`);
  }

  try {
    const outputBytes = new Uint8Array(engine.memory.buffer, outputPointer, outputLength);
    const output = JSON.parse(decoder.decode(outputBytes)) as { ok?: boolean; result?: T; error?: string };
    if (!output.ok) {
      throw new Error(output.error ?? `Błąd silnika Rust: ${operation}`);
    }
    return output.result as T;
  } finally {
    engine.free_result(outputPointer, outputLength);
  }
}