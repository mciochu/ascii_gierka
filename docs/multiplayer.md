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

Na razie nie ma startu meczu, synchronizacji rozgrywki, ustawień mapy, czatu ani persystencji pokoi. Serwer lobby nie ładuje silnika RTS. W kolejnych etapach można rozszerzyć kontrakt o ustawienia meczu i autorytatywną symulację, bez przepisywania menu. Przed publicznym udostępnieniem na większą skalę warto dodać limity żądań per klient, TLS i odporność na restart.
