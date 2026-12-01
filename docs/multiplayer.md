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
