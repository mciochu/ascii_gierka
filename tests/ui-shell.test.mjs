import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const inspector=read("src/ui/session-inspector.ts"),engine=read("src/engine/game-session.mjs"),renderer=read("src/rendering/session-world.ts"),runtime=read("src/runtime/local-runtime.ts"),reports=read("src/ui/session-reports.ts");
const civilian = readFileSync(new URL("../src/engine/civilian-world.ts", import.meta.url), "utf8");
const world = readFileSync(new URL("../src/engine/world.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const grid = readFileSync(new URL("../src/engine/grid.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const css = readFileSync(new URL("../src/style.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("HUD ma wszystkie cztery bloki, księgę, narzędzia i minimapę", () => {
  for (const id of [
    "build-categories", "context-content", "scribe-popularity", "scribe-gold",
    "scribe-population", "undo-button", "demolish-button", "rank-button",
    "diplomacy-button", "options-button", "minimap", "minimap-grid", "minimap-camera"
  ]) {
    assert.match(html, new RegExp('id="' + id + '"|class="[^"]*' + id + '[^"]*"'), "brak elementu " + id);
  }
  assert.equal((html.match(/data-category=/g) ?? []).length, 6);
  assert.match(html, /id="hud-reveal"/);
});

test("Effulgence ma cztery bloki HUD w proporcjach 14/46/22/18 i osobną minimapę", () => {
  assert.match(html, /class="bottom-hud[^"]*"[\s\S]*class="build-categories"[\s\S]*class="context-panel"[\s\S]*class="scribe-panel"[\s\S]*class="minimap-panel"/);
  assert.match(html, /id="minimap"/);
  const scribeStart = html.indexOf('class="scribe-panel"');
  const minimapStart = html.indexOf('class="minimap-panel"');
  assert.ok(scribeStart >= 0 && minimapStart > scribeStart);
  assert.doesNotMatch(html.slice(scribeStart, minimapStart), /id="minimap"/);
});

test("Opcje Effulgence sterują gęstością, bloomem, jasnością i migotaniem", () => {
  assert.match(main, /data-effulgence-density/);
  assert.match(main, /data-effulgence-bloom/);
  assert.match(main, /data-effulgence-ambient/);
  assert.match(main, /data-effulgence-shimmer/);
  assert.match(main, /localStorage\.setItem\(EFFULGENCE_SETTINGS_KEY/);
  assert.match(main, /effulgence\.update\(performance\.now\(\) \/ 1000\)/);
  assert.doesNotMatch(main, /effulgence\.update\([^)]*,\s*zoom\)/);
});

test("HUD i oba profile używają mapy, minimapy i wspólnej obsługi wskaźnika", () => {
  assert.doesNotMatch(main, /selection-content|\.inspector|handleContextCommand/);
  assert.match(main, /event\.button === 2 \? "context"/);
  assert.match(main, /inputSettings\.profile==="modern"[\s\S]{0,150}handleLeftClick\(point\.x,point\.y,event\.shiftKey,false,"order"\)/);
  assert.match(main, /function handleLeftClick/);
  assert.match(main, /function renderMinimap/);
  assert.match(main, /minimap\.addEventListener\("pointerdown", \(event\) => \{\n  if \(event\.button !== 0\) return;/);
});

test("panel wojska wystawia wszystkie trzy postawy", () => {
  for(const stance of ["stand-ground","defensive","aggressive"])assert.ok(inspector.includes('"'+stance+'"'),stance);
  assert.match(inspector,/send\(\{type:"stance"/);assert.match(main,/renderSessionInspector/);
  assert.match(read("src/engine/battle.ts"),/CombatSpatialIndex/);assert.match(read("src/engine/battle.ts"),/automaticTargetValid/);
 });

test("Opcje udostępniają lokalny zapis i wczytanie walidowanego stanu", () => {
  assert.match(main,/data-dialog-action="save"/);assert.match(main,/data-dialog-action="load"/);
  assert.match(main,/gameRuntime.save\(\)/);assert.match(main,/gameRuntime.load\(\)/);
  assert.match(runtime,/localStorage.setItem\(key,JSON.stringify\(session.checkpoint\(\)\)\)/);
  assert.match(runtime,/localStorage.getItem\(key\)/);
  assert.match(engine,/validateCheckpoint\(raw,scenario\)/);
 });

test("skróty klasycznego sterowania i kamery są podłączone do zdarzeń", () => {
  for (const expression of [
    /event\.shiftKey/, /event\.ctrlKey/, /event\.metaKey/,
    /key === " "/, /key === "v"/, /key==="z"&&event.altKey/,
    /key === "z"/, /key === "p"/, /saveCameraBookmark\(/, /jumpCameraBookmark\(/,
    /keysDown\.has\("arrowleft"\)/, /edgePointer/
  ]) {
    assert.match(main, expression);
  }
});


test("anulowanie Pointer nie może wykonywać kliknięcia ani rozkazu", () => {
  assert.match(main, /function cancelInput\(\): void[\s\S]*?hideSelectionRectangle\(\);[\s\S]*?gestureMenu\.hidden = true;/);
  assert.match(main, /function cancelPointer\(event: PointerEvent\): void[\s\S]*?cancelInput\(\)/);
  assert.match(main, /canvas\.addEventListener\("pointercancel", cancelPointer\)/);
  assert.doesNotMatch(main, /canvas\.addEventListener\("pointercancel", finishPointer\)/);
});

test("otwarty dialog odcina skróty mapy, ale Escape zamyka okno", () => {
  assert.match(main, /if \(physical === "escape" && !dialogOverlay\.hidden\)[\s\S]*?closeDialog\(\);[\s\S]*?return;[\s\S]*?if \(!dialogOverlay\.hidden\) return;/);
});

test("kamera pomniejsza świat proporcjonalnie bez przełączania na widok strategiczny", () => {
  assert.match(main, /const MIN_CAMERA_ZOOM = 0\.15/);
  assert.match(main, /const MAX_CAMERA_ZOOM = 2\.0/);
  assert.match(main, /Math\.max\(MIN_CAMERA_ZOOM, Math\.min\(MAX_CAMERA_ZOOM, nextZoom\)\)/);
  assert.match(main, /zoom = Math\.max\(MIN_CAMERA_ZOOM, Math\.min\(MAX_CAMERA_ZOOM, bookmark\.zoom\)\)/);
  assert.match(main, /worldRoot\.position\.set\(px - offset\.x, py - offset\.y\)/);
  assert.doesNotMatch(main, /if \(zoom <= 0\.68\)/);
});

test("HUD i zmiana rozmiaru zachowują punkt obserwacji kamery", () => {
  assert.match(main, /function preserveCameraCenter\(/);
  assert.match(main, /function toggleHud\(\): void \{[\s\S]*?preserveCameraCenter\(/);
  assert.match(main, /new ResizeObserver\(resizeGameViewport\)/);
  assert.doesNotMatch(main, /if \(hudVisible\) centerCamera\(\)/);
});

test("licznik portretu typu liczy samodzielne obiekty jednostek", () => {
  assert.match(inspector,/selection.length\+" obiektów"/);
  assert.match(reports,/units.set\(u.type,\(units.get\(u.type\)\?\?0\)\+1\)/);
  assert.doesNotMatch(inspector,/unit\.count/);
 });

test("wybór aktywnej budowli w pauzie nie sugeruje wejścia w tryb budowania", () => {
  assert.match(main, /if \(item\.implemented && paused\)[\s\S]*?rozpocząć budowanie/);
});

test("etap 3 renderuje ognisko, licznik bezrobotnych i wskaźnik przyrostu", () => {
  assert.match(main,/renderCampfire\(snapshot\)/);
  assert.match(main,/report\.campfire/);
  assert.match(main,/campfireLabel.text=report.unemployed/);
  assert.match(main,/report.spawnProgress/);assert.match(html,/id="scribe-unemployed"/);
 });

test("etap 3 ma działającą budowę chat, religii i obiektów strachu", () => {
  const construction=read("src/engine/construction.ts");
  for(const id of ["hovel","chapel","church","cathedral","inn","good","bad"])assert.ok(construction.includes('"'+id+'"'),id);
  assert.match(main,/type:"build",building:sessionBuildingId/);
  assert.match(engine,/attachWorksite\(s,e,placement\?\.source\)/);
  assert.match(construction,/addWorksite\(simulation/);assert.match(construction,/simulation\.fearObjects\.push/);assert.match(construction,/setHovelCapacity\(simulation,\s*1\)/);
 });

test("zapis obejmuje mieszkańców, miejsca pracy, obiekty strachu i nowe budowle", () => {
  assert.match(runtime,/session.checkpoint\(\)/);
  assert.match(engine,/sides:sides.map\(s=>\(\{\.\.\.s,campfire/);
  assert.match(engine,/entities:\[\.\.\.entities.values\(\)\]/);
  assert.match(engine,/restoreFactionCampfire\(sides\[i\].economy/);
 });

test("panel budynku pozwala wstrzymać i wznowić pracę oraz odsyła mieszkańców do ogniska", () => {
  assert.match(inspector,/type:"set-worksite",building:e.id,enabled:!worksite.enabled/);
  assert.match(engine,/setWorksiteEnabled\(s.economy,b.id,c.enabled\)/);
  assert.match(civilian,/status === "returning-to-campfire"/);
  assert.match(civilian,/routeVillagerTo\(grid,villager, simulationCampfire\(simulation\)\)/);
  assert.match(civilian,/if \(returnedToCampfire\) assignAvailableWorkers\(simulation\)/);
 });

test("interfejs nie przypisuje klawisza X do burzenia, a kamera zachowuje północ u góry", () => {
  assert.doesNotMatch(html, /Burzenie \(X\)/);
  assert.match(html, /class="map-compass"[\s\S]*?<b data-hud-icon="ui:north"><\/b>/);
  assert.match(main,/const MAP_PIVOT = \{x:world\.grid\.columns\*world\.grid\.tileWidth\/2,y:world\.grid\.rows\*world\.grid\.tileHeight\/2\}/);
  assert.doesNotMatch(main, /function updateCompass\(|function rotateMap\(/);
});

test("dwuklik wybiera jednostki tego samego typu tylko wewnątrz viewportu", () => {
  assert.match(main, /unitScreenCenter\(candidate,world.grid,camera,flattenLatched\|\|temporaryFlatten\)/);
  assert.doesNotMatch(main, /candidate\.x >= bounds\.left && candidate\.x <= bounds\.right/);
});



test("świat używa jednej kwadratowej siatki 200×200 i wspiera rozmiary 400/800", () => {
  assert.match(grid, /DEFAULT_MAP_SIDE = 200/);
  assert.match(grid, /MAP_SIDE_OPTIONS = \[200, 400, 800\]/);
  assert.match(grid, /createWorldGrid\(side = DEFAULT_MAP_SIDE\)/);
  assert.match(grid, /TILE_WIDTH = 25/);
  assert.match(grid, /TILE_HEIGHT = 25/);
  assert.match(world, /WORLD_WIDTH = DEFAULT_MAP_SIDE \* TILE_WIDTH/);
  assert.match(world, /WORLD_HEIGHT = DEFAULT_MAP_SIDE \* TILE_HEIGHT/);
});

test("budynki mają delikatny obrys footprintu, a podgląd budowy nie wypełnia każdej komórki", () => {
  assert.match(world,/function drawFootprintOutline\(/);assert.match(world,/new Graphics\(\)/);
  assert.match(world,/outline\.rect\(/);assert.match(world,/width: 1/);assert.doesNotMatch(world,/add\("┌"/);
  assert.match(main,/drawFootprintOutline\(buildPreviewLayer, world\.grid, footprint/);
  assert.doesNotMatch(main,/char: "▒", x: point\.x, y: point\.y, size: 23/);
  assert.match(renderer,/addBuildingFootprintOutline\(e,g,placement\)/);
 });


test("mobilny interfejs udostępnia panele, ruch mapy i jawne zaznaczanie obszaru", () => {
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /id="mobile-dock"/);
  for (const panel of ["build", "selected", "manage", "map"]) {
    assert.match(html, new RegExp('data-mobile-panel="' + panel + '"'));
  }
  assert.match(html, /id="mobile-pan-toggle"/);
  assert.match(html, /id="mobile-sheet-close"/);
  assert.match(html, /class="bottom-hud mobile-sheet-closed" data-mobile-panel="build"/);
  assert.match(html, /class="mobile-sheet-header"[\s\S]*id="mobile-sheet-close"/);
  assert.match(main, /function setMobilePanel\(/);
  assert.match(main, /if \(panel === "selected"\)\{[^}]*renderSelectionPanel\(\)/);
  assert.match(main, /BRAK ZAZNACZENIA/);
  assert.match(main, /Nic nie zaznaczono/);
  assert.match(main, /mobilePanToggle\.setAttribute\("aria-pressed",String\(mobileBoxMode\)\)/);
  assert.match(main, /mode === "select" && mobileBoxMode \? "box" : "map"/);
  assert.match(css, /@media \(max-width: 760px\)/);
  assert.match(css, /--mobile-dock-height: 64px/);
  assert.match(css, /min-height: 48px/);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
});

test("mobilny panel zmienia widok między budowaniem, zaznaczeniem, zarządzaniem i minimapą", () => {
  for (const panel of ["build", "selected", "manage", "map"]) {
    assert.match(css, new RegExp('data-mobile-panel="' + panel + '"'));
  }
  assert.match(css, /mobile-sheet-closed/);
  assert.match(css, /grid-template-columns: repeat\(7,minmax\(0,1fr\)\)/);
  assert.match(css, /@media \(max-height: 500px\) and \(max-width: 760px\)/);
});

test("tryb budowania pokazuje zielony lub czerwony podgląd pola przed postawieniem budowli", () => {
  assert.match(main,/const validation=previewValidation\(selectedBuildItemId,point\),valid=validation.ok/);assert.match(main,/function updateBuildPreview\(/);
  assert.match(main,/const color = valid \? "#9aa36d" : "#96372f"/);
  assert.match(main,/canvas\.addEventListener\("pointermove",[\s\S]*?queueBuildPreview\(point\)/);
  assert.match(main,/app\.ticker\.add[\s\S]*?updateBuildPreview\(point\.x,point\.y\)/);
  assert.match(main,/buildPreviewLayer\.visible = mode === "build" && \(!lastTouchInput \|\| !!touchBuild\)/);
  assert.match(main,/validateBuild\(world.grid,entities/);
  assert.match(engine,/validateBuild\(grid,/);
  assert.match(read("src/engine/construction.ts"),/resolveProductionPlacement\(grid,live,own,hunting/);
 });


test("etap 4 pokazuje fizyczne magazyny, pojemność i moduły obok magazynu", () => {
  assert.match(inspector,/storage\?\.capacitySlots/);assert.match(inspector,/storage\?\.inventory/);
  assert.match(inspector,/type:"expand-storage"/);assert.match(engine,/function expandWarehouse/);
  assert.match(engine,/storageParentId:parent.id/);assert.match(engine,/Najpierw opróżnij magazyn i usuń jego moduły/);
  assert.match(renderer,/record.storageParentId/);
 });

test("etap 4 ma transport wejść i wyjść przez fizyczny magazyn, bez teleportowania surowców", () => {
  assert.match(civilian,/pickupProductionInput\(simulation, villager\.id\)/);assert.match(civilian,/completeProductionInputDelivery\(simulation, villager\.id\)/);
  assert.match(civilian,/status === "fetching-input/);assert.match(civilian,/status === "hauling-output/);
  assert.match(civilian,/storeResource\(simulation, storage\.id/);assert.match(civilian,/advanceProduction\(simulation, gameDelta, services\?\.gathering\)/);
  assert.match(engine,/advanceCivilianWorld\(s.economy,grid/);assert.doesNotMatch(main,/advanceCivilianWorld\(/);
 });

test("etap 4 udostępnia rynek ręczny i panel wyboru produkowanej broni", () => {
  for(const command of ["trade","output","expand-storage","set-market-order"])assert.ok(inspector.includes('type:"'+command+'"'),command);
  assert.match(engine,/tradeAtMarket\(s.economy.logistics/);assert.match(engine,/site.outputVariant=c.resource/);
 });

test("zapis wspólnej sesji zachowuje gospodarkę", () => {
  assert.match(engine,/sides:sides.map\(s=>\(\{\.\.\.s,campfire/);
  assert.match(engine,/Object.assign\(sides\[i\],record\)/);
  assert.match(runtime,/dominium.session.v1/);
 });



test("wspólny format zapisu jest wersjonowany i niezależny od wycofanych formatów", () => {
  assert.match(engine,/version:1,scenario,rules,tick/);
  assert.match(engine,/raw.version!==1/);
  assert.match(runtime,/dominium.session.v1/);
  assert.doesNotMatch(runtime,/localStorage.removeItem/);
 });


