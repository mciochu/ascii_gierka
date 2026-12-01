# Testowanie DOMINIUM z czatu

Asystent może uruchamiać Playwright na VPS przez Remote Desktop Commander. Nie potrzeba przeglądarki otwartej u użytkownika ani dostępu do jego zapisu gry. Każda rozdzielczość ma odrębny, tymczasowy BrowserContext.

## Polecenie na VPS

W katalogu `/home/ubuntu/services/ascii_gierka/staging/chat-browser-tests` znajduje się osobny checkout GitHub `main`.

```bash
cd /home/ubuntu/services/ascii_gierka/staging/chat-browser-tests
git pull --ff-only origin main
bash scripts/chat-browser-test.sh smoke
bash scripts/chat-browser-test.sh catalog
```

- smoke: start menu, wybór mapy, render gry, błędy konsoli i screenshoty 1440×900 i 390×844.
- catalog: dodatkowo wszystkie kategorie, strony, liczba pozycji, aktywacja trybu budowy i wymiary kontenera HUD.
- Skrypt używa aktualnego `current/dist` i prywatnego serwera na 127.0.0.1:4399. Nie zmienia produkcyjnej usługi ani danych.
- Ustaw `DIST_DIR` na zbudowany katalog wersji roboczej, aby testować przed publikacją. `DOMINIUM_URL` pozwala testować inny adres, `DOMINIUM_TEST_PORT` pozwala uniknąć konfliktu portu.
- Playwright musi być dostępny lokalnie lub przez `PLAYWRIGHT_MODULE`. Na tym VPS używane są istniejące biblioteki w `~/.local/playwright-libs` oraz przeglądarka z cache Playwright. Na nowej maszynie zainstaluj Playwright/Chromium i wymagane zależności zgodnie z dokumentacją Playwright.
- Artefakty: `/home/ubuntu/services/ascii_gierka/staging/chat-test-results/` (report.json, pliki PNG, log serwera). Asystent może odczytywać PNG przez Remote Desktop Commander read_file (content_items).
- Niepowodzenie testu zwraca kod 1. Nie traktować samego HTTP 200 jako potwierdzenia renderowania.

Dalsze scenariusze (budowa, rekrutacja, walka, ruch, zapis i odczyt) należy automatyzować rzeczywistymi akcjami Playwright i sprawdzać efekty w grze, nie tylko obecność przycisku w HTML. Testy wizualne nie zastępują testów silnika.
