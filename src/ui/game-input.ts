export type InputPoint = { x: number; y: number };
export type ControlProfile = "classic" | "modern";
export type InputSettings = {
  profile: ControlProfile;
  wheel: "zoom" | "bookmarks";
  edgeScroll: boolean;
  cameraSpeed: number;
  zoomSpeed: number;
  touchHold: number;
  touchSlop: number;
  touchRotate: boolean;
  vibration: boolean;
  keys: Partial<Record<string,string>>;
};

export const INPUT_SETTINGS_KEY = "dominium.input.v1";
export const DEFAULT_INPUT_SETTINGS: InputSettings = {
  profile: "classic", wheel: "zoom", edgeScroll: true, cameraSpeed: 520,
  zoomSpeed: 1, touchHold: 350, touchSlop: 10, touchRotate: true, vibration: false, keys:{}
};
export const INPUT_THRESHOLDS = {
  mouseDrag: 4, doubleTap: 300, doubleTapDistance: 24,
  contextHold: 250, contextDirection: 26, edge: 22, twist: Math.PI / 12
};

export function keyboardActions(profile:ControlProfile):Record<string,string>{
  const modern=profile==="modern";
  return {
    [modern?"q":"x"]:"Obrót w lewo",[modern?"e":"c"]:"Obrót w prawo",
    z:modern?"Oddal":"Powiększenie",...(modern?{x:"Przybliż",w:"Kamera w górę",a:"Kamera w lewo",s:"Kamera w dół",d:"Kamera w prawo"}:{s:"Drogowskaz"}),
    " ":"Widok z góry",v:"Spłaszcz chwilowo",f:"Schemat fortyfikacji",h:"Donżon",l:"Władca",
    m:"Targowisko",b:"Koszary",g:"Spichlerz",n:"Najemnicy",i:"Gildia inżynierów",p:"Pauza",
    [modern?"t":"w"]:"Postawa obronna",[modern?"y":"e"]:"Postawa agresywna",[modern?"r":"q"]:"Utrzymaj pozycję",
    backspace:"Zatrzymaj",f7:"Patrol (z Shift)",escape:"Anuluj",
    arrowup:"Kamera w górę",arrowdown:"Kamera w dół",arrowleft:"Kamera w lewo",arrowright:"Kamera w prawo"
  };
}

export function remapKey(settings:InputSettings,physical:string):string{
  const keys=settings.keys;
  return Object.keys(keys).find(action=>keys[action]===physical)??(keys[physical]?"":physical);
}

export function normalizeInputSettings(value: unknown): InputSettings {
  const raw = value && typeof value === "object" ? value as Partial<InputSettings> : {};
  const bounded = (n: unknown, fallback: number, min: number, max: number) =>
    typeof n === "number" && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  const profile=raw.profile === "modern" ? "modern" : "classic";
  const actions=keyboardActions(profile),keys:InputSettings["keys"]={};
  const occupied=new Set(Object.keys(actions));
  if(raw.keys&&typeof raw.keys==="object")for(const [action,key] of Object.entries(raw.keys)){
    if(!Object.hasOwn(actions,action)||typeof key!=="string"||
      !/^(?:[a-z]|f(?:[2-9]|1[0-2])|arrow(?:left|right|up|down)|backspace)$/.test(key)||occupied.has(key))continue;
    keys[action]=key;occupied.add(key);
  }
  return {
    profile, keys,
    wheel: raw.wheel === "bookmarks" ? "bookmarks" : "zoom",
    edgeScroll: raw.edgeScroll !== false,
    cameraSpeed: bounded(raw.cameraSpeed, 520, 160, 1400),
    zoomSpeed: bounded(raw.zoomSpeed, 1, 0.25, 3),
    touchHold: bounded(raw.touchHold, 350, 200, 700),
    touchSlop: bounded(raw.touchSlop, 10, 8, 24),
    touchRotate: raw.touchRotate !== false,
    vibration: raw.vibration === true
  };
}

export const pointDistance = (a: InputPoint, b: InputPoint) => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a: InputPoint, b: InputPoint) => ({x: (a.x + b.x) / 2, y: (a.y + b.y) / 2});

export function isDoubleTap(first: {point: InputPoint; at: number}, second: {point: InputPoint; at: number}): boolean {
  return second.at - first.at <= INPUT_THRESHOLDS.doubleTap && second.at >= first.at &&
    pointDistance(first.point, second.point) <= INPUT_THRESHOLDS.doubleTapDistance;
}

export type TouchIntent = "map" | "box" | "build" | "line";
type TouchContact = {start: InputPoint; point: InputPoint; at: number};
type TouchKind = "pending" | "pan" | "box" | "build" | "line" | "pinch" | "blocked";
export type TouchMotion =
  | {kind: "pan"; delta: InputPoint}
  | {kind: "box" | "build" | "line"; start: InputPoint; point: InputPoint}
  | {kind: "pinch"; from: InputPoint; to: InputPoint; scale: number};
export type TouchEnd =
  | {kind: "tap" | "box" | "build" | "line"; start: InputPoint; point: InputPoint}
  | {kind: "rotate"; point: InputPoint; quarters: number};

/** Once a gesture consumes a contact, its release can never become a tap. */
export class TouchGesture {
  private contacts = new Map<number, TouchContact>();
  private intent: TouchIntent = "map";
  private kind: TouchKind = "pending";
  private twist = 0;

  get size(): number { return this.contacts.size; }
  has(id: number): boolean { return this.contacts.has(id); }

  start(id: number, point: InputPoint, at: number, intent: TouchIntent): boolean {
    if (this.contacts.has(id)) return false;
    this.contacts.set(id, {start: point, point, at});
    if (this.size === 1) {
      this.intent = intent;
      this.kind = intent === "map" ? "pending" : intent;
    } else if (this.size === 2 && this.kind !== "blocked") {
      this.kind = "pinch";
      this.twist = 0;
      return true;
    } else {
      this.kind = "blocked";
    }
    return false;
  }

  hold(id: number): InputPoint | undefined {
    if (this.size !== 1 || this.kind !== "pending") return;
    const contact = this.contacts.get(id);
    if (!contact) return;
    this.kind = "box";
    return contact.start;
  }

  move(id: number, point: InputPoint, at: number, settings: InputSettings): TouchMotion | undefined {
    const contact = this.contacts.get(id);
    if (!contact) return;
    const previous = contact.point;
    contact.point = point;
    if (this.kind === "blocked") return;
    if (this.kind === "pinch") {
      const [a, b] = [...this.contacts.values()];
      if (!a || !b) return;
      const beforeA = a === contact ? previous : a.point;
      const beforeB = b === contact ? previous : b.point;
      const before = pointDistance(beforeA, beforeB), after = pointDistance(a.point, b.point);
      if (before >= 4 && after >= 4) {
        const difference = Math.atan2(b.point.y - a.point.y, b.point.x - a.point.x) -
          Math.atan2(beforeB.y - beforeA.y, beforeB.x - beforeA.x);
        this.twist += Math.atan2(Math.sin(difference), Math.cos(difference));
      }
      return {kind: "pinch", from: midpoint(beforeA, beforeB), to: midpoint(a.point, b.point),
        scale: before >= 4 && after >= 4 ? after / before : 1};
    }
    if (this.kind === "pending") {
      if (pointDistance(point, contact.start) < settings.touchSlop) return;
      this.kind = at - contact.at >= settings.touchHold ? "box" : "pan";
      if (this.kind === "pan") return {kind: "pan", delta: {x: point.x - contact.start.x, y: point.y - contact.start.y}};
    }
    if (this.kind === "pan") return {kind: "pan", delta: {x: point.x - previous.x, y: point.y - previous.y}};
    return {kind: this.kind, start: contact.start, point};
  }

  end(id: number, point: InputPoint, settings: InputSettings): TouchEnd | undefined {
    const contact = this.contacts.get(id);
    if (!contact) return;
    const previousKind = this.kind;
    this.contacts.delete(id);
    this.kind = this.size ? "blocked" : "pending";
    if (previousKind === "pinch" && settings.touchRotate && Math.abs(this.twist) >= INPUT_THRESHOLDS.twist) {
      const remaining = this.contacts.values().next().value;
      const turns = Math.max(1, Math.round(Math.abs(this.twist) / (Math.PI / 2)));
      return {kind: "rotate", point: remaining ? midpoint(contact.point, remaining.point) : point,
        quarters: Math.sign(this.twist) * turns};
    }
    if (previousKind === "blocked" || previousKind === "pan" || previousKind === "pinch") return;
    const moved = pointDistance(contact.start, point) >= settings.touchSlop;
    if (previousKind === "pending") return moved ? undefined : {kind: "tap", start: contact.start, point};
    if (previousKind === "box" && !moved) {
      return this.intent === "box" ? {kind: "tap", start: contact.start, point} : undefined;
    }
    return {kind: previousKind, start: contact.start, point};
  }

  cancel(): void {
    this.contacts.clear();
    this.kind = "pending";
    this.twist = 0;
  }
}
