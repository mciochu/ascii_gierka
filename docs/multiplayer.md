# Multiplayer — lobby (etap 1)

Menu główne udostępnia publiczne i prywatne pokoje dla dwóch graczy. Nick jest losowany przy pierwszym wejściu i zapisywany lokalnie w przeglądarce; gracz może go zmienić lub ponownie wylosować. Gospodarz tworzy pokój podając nazwę i wybierając widoczność. Publiczne pokoje są widoczne na automatycznie odświeżanej liście (co 2,5 s), a prywatne można znaleźć wyłącznie przez sześcioznakowy kod. Uczestnicy widzą gotowość oraz gospodarza. Kod nie jest tokenem sesji. Po wyjściu gospodarza jego rolę przejmuje drugi gracz.

## Architektura

- `src/multiplayer/profile.ts`: losowanie, walidacja i lokalny zapis nicku.
- `src/multiplayer/client.ts`: kontrakt danych i komunikacja HTTP.
- `src/multiplayer/menu.ts`: obsługa menu, aktualizacja co 2,5 s, walidacja, dostępność i porządkowanie sesji.
- `src/multiplayer/menu.css`: responsywna oprawa.
- `bin/lobby.mjs`: niezależny magazyn pokoi i ograniczony interfejs API JSON (POST list/create/join/state/ready/leave).
- `bin/serve.mjs`: obsługa API pod bazą /dominium/ oraz serwowanie gry.

Stan pokoju jest w pamięci serwera, nie w zapisie single-player. Po 120 s bez kontaktu uczestnik wygasa; puste pokoje są usuwane. Maksymalnie 300 aktywnych pokoi, po 2 graczy. Restart backendu usuwa pokoje. Dostęp do własnej sesji wymaga osobnego losowego tokena. Nicki i nazwy są renderowane jako tekst.

## Testy

`npm run verify` zawiera testy magazynu i HTTP. Po zbudowaniu gry uruchom:
```bash
DIST_DIR="$PWD/dist" bash scripts/chat-browser-test.sh multiplayer
```
Skrypt uruchamia dwie niezależne sesje Chromium (1440×900 i 390×844) i sprawdza zapis nicku, tworzenie, dołączanie z publicznej listy i kodem do pokoju prywatnego, synchronizację gotowości, zmianę gospodarza i powrót do menu. Zapisuje zrzuty i raport JSON.

## Dalsze etapy

Pierwszy etap lobby nie zawierał startu meczu ani synchronizacji. Etap 2 poniżej dodaje podstawową autorytatywną rozgrywkę. Ustawienia mapy, czat i persystencja pokoi pozostają do zrobienia. Przed publicznym udostępnieniem na większą skalę warto dodać limity żądań per klient, TLS i odporność na restart.

## Etap 2 — działająca rozgrywka PvP 1 na 1

Po gotowości dwóch graczy gospodarz rozpoczyna mecz na mapie Zamek graniczny 200×200. Obaj klienci automatycznie otwierają widok meczu. Serwer `bin/match.mjs` przechowuje jedyny autorytatywny stan: dwa oddzielne zapasy, populacje, budynki, jednostki, rozkazy, ścieżki, obrażenia i wynik. Korzysta z istniejących `grid.ts`, `placement.ts` i `warfare.ts`. Wspólny kontrakt i katalog pierwszej wersji sieciowej są w `src/multiplayer/rules.ts`; `match-view.ts` renderuje stan (Canvas 2D, ASCII, kamera, minimapa, HUD). Nie korzysta z lokalnych zapisów ani bota single-player.

API POST start/match/command wymaga tokena sesji i sprawdza właściciela jednostki, cel, teren, zasoby i rekrutację. Klient pobiera migawkę co 300 ms; serwer wykonuje kroki symulacji 100 ms podczas żądań. Brak kontaktu z graczem ponad 15 s wstrzymuje mecz; po 120 s jego sesja wygasa i przeciwnik wygrywa. Opuszczenie pokoju oznacza poddanie. Limit 20 pokoi z meczem, 100 jednostek i 70 budowli na stronę. Brak trwałego zapisu i wznowienia po restarcie/odświeżeniu strony.

Obsługiwane: marsz grup, atak, stop, lokalna walka automatyczna, rekrutacja 14 typów jednostek bojowych, 16 typów budowli (wliczając startowy donżon), prosta produkcja surowców i wyposażenia, populacja, mury, automatyczny ostrzał wież, wybór produktu warsztatów, rozbiórka, zwycięstwo po zabiciu lorda lub poddaniu. Budowanie w promieniu 26 pól od własnego donżonu. Obie strony startują z równymi zasobami i wojskiem.

**Zakres pierwszej wersji:** osobny uproszczony widok sieciowy; jeszcze nie przeniesiono pełnej gospodarki single-player (fizycznego transportu i pracowników), wszystkich 56 budynków, machin, zdolności specjalnych, fos i bram, obsady murów, pocisków i ognia, zaawansowanego unikania kolizji jednostek ani importowanej mapy. Brak mgły wojny i trwałych kont; nie jest to finalny multiplayer. Nie zmieniono trybu jednoosobowego. Stan meczu jest w pamięci, restart serwera kończy mecze.

```bash
npm run verify
DIST_DIR="$PWD/dist" bash scripts/chat-browser-test.sh match
```

Test Playwright uruchamia dwie niezależne sesje, startuje mecz z lobby, wykonuje rzeczywiste kliknięcia rekrutacji, budowy i ruchu na mapie, weryfikuje synchronizację oraz poddanie. Testy serwera osobno sprawdzają własność, koszty, pauzę, walkę i zwycięstwo przez zabicie lorda.

## Etap 3 — wspólne reguły zamiast podwójnego balansu

`src/engine/economy-rules.ts` jest bezstanowym źródłem definicji zasobów, cen handlu, 17 receptur, wariantów produkcji i kosztów budowy. Dotychczasowy `logistics.ts` eksportuje te same obiekty (zgodność importów), a single-player i serwer korzystają z tych samych funkcji `productionBatch` i `marketQuote`. `town-rules.ts` zawiera koszty budowli miejskich, wieży strażniczej i wspólną funkcję naprawy. Statystyki i wymagania jednostek nadal pochodzą z `warfare.ts`. Wymiary z `placement.ts`, ceny murów z `fortifications.ts`, parametry specjalnych budowli z `special-buildings.ts`. `rules.ts` jest adapterem katalogu do protokołu sieciowego, a nie osobną tabelą receptur. Dodanie receptury wraz z kosztem w STAGE4_BUILD_COSTS i wpisem katalogu automatycznie udostępnia ją w regułach sieciowych.

Serwer wykonuje wspólne funkcje `formationDestinations`, `smoothRoute`, `advanceUnitRoute`, `canStrike`, `attackRange` i `attackDistance`. Adapter `combatView` dopasowuje rekordy sieciowe do interfejsu reguł walki. Jest to etap przejściowy: nie należy tworzyć drugich wersji tych algorytmów.

Nowe funkcje sieciowe: wszystkie 17 łańcuchów produkcji z recepturami, surowcami wejściowymi, produktami ubocznymi i czasami cykli; przydzielanie dostępnych chłopów; skład, spichlerz i zbrojownia jako warunek produkcji; wół dla kamieniołomu; ręczny handel po wspólnych cenach; naprawy poza zasięgiem wroga, bramy, wszystkie wieże, apteka, wilcze doły, katedra i czarni mnisi, gildia kopaczy i podwyższone obrażenia fortyfikacji.

**Granica unifikacji:** nadal istnieją dwa orkiestratory symulacji (single-player z Rust/WASM oraz autorytatywny `bin/match.mjs`) i dwa renderery. Produkcja sieciowa jest abstrakcyjna, bez fizycznych transportów, ścisłych pojemności magazynów i animowanych pracowników. Nie przeniesiono wszystkich specjalnych budowli, pożarów, obsady murów, machin, pełnego AI ani rejoin. Następny etap: wyodrębnić stan świata i komendy do niezależnego rdzenia, którego używa zarówno adapter lokalny, jak i serwer; potem jeden renderer i HUD zasilane stanem rdzenia. Nowe mechaniki powinny być implementowane w tym rdzeniu, nie w obsłudze UI. Nie usuwaj działającego single-player ani kompatybilności zapisów przed testami równoważności.

`tests/shared-game-rules.test.mjs` sprawdza tożsamość definicji i faktyczne działanie cykli, bram, handlu, oddzielnych zasobów. Przy zmianach wykonuj `npm run verify`, następnie testy Playwright `smoke` i `match` również przez publiczny port 4173 (nie tylko 4175).

## Etap 4 — jeden widok DOMINIUM

Multiplayer uruchamia teraz ten sam moduł `src/main.ts` i element `#app` co singleplayer. Usunięto osobny renderer Canvas 2D i jego osobny HUD. `shared-runtime.ts` przekazuje sesję i transport do oryginalnego modułu gry; `ReplicatedWorld` przekształca migawki serwera w obiekty tworzonych przez oryginalne fabryki `engine/world.ts`. W trybie sieciowym świat startuje bez lokalnego bota i lokalnych wojsk. Ten sam renderer PixiJS, grafika, teren, kamera, minimapa, zaznaczanie, responsywny HUD i katalog budowania obsługują oba tryby. Interpolacja wygładza ruch pomiędzy migawkami.

W trybie sieciowym ticker nie wykonuje lokalnej gospodarki, ruchu AI, walki ani produkcji. Rozkazy są wysyłane do autorytatywnego serwera. Dostępne akcje w inspektorze są filtrowane przez aktualne możliwości serwera; brakujące mechaniki są nieaktywne. Lokalne zapisy, pauza, prędkość i cofanie budowy są odłączone od meczu. Powrót do menu opuszcza mecz i resetuje instancję aplikacji.

**Nie jest to jeszcze jeden silnik symulacji.** Zachowano serwer `bin/match.mjs`, 39 dostępnych budynków i 16 rekrutowalnych jednostek; nie przeniesiono pełnej logistyki i mechanik specjalnych. Wspólna grafika nie oznacza pełnej równości mechanicznej. Następny etap: wydzielenie kompletnego modelu stanu i komend z singleplayera do wspólnego rdzenia, następnie lokalny i sieciowy adapter tego samego rdzenia oraz usunięcie oddzielnego inspektora sieciowego. Nie tworzyć nowych, oddzielnych rendererów.
