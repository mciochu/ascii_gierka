# Strategiczne AI DOMINIUM

## Audyt

| Obszar | Stan przed zmianą | Rozwiązanie |
| --- | --- | --- |
| Sesja i rozkazy | Singleton funkcji wywoływany co 50 ticków. Mapa bitewna miała osobną pętlę wydawania rozkazów. | Oba scenariusze obsługuje kontroler w `GameSession`. Planowanie i decyzje wykonuje lokalna sesja albo autorytatywny serwer. |
| Ruch i formacje | Wspólne A*, przesuwane okno budżetu ruchu i kwadrat dla rozkazów zbiorowych. Budżet walki rozpoczynał się od początku kolejki. | Wspólny ruch po siatce, cztery kształty formacji, cele dla pojedynczych żołnierzy i przeplatany budżet według frakcji. Prostoliniowy marsz ominie A*. |
| Walka | Ofiara wręcz mogła zginąć przed wyliczeniem swojego ciosu w tym samym ticku. Długość identyfikatora zmieniała czasy decyzji. | Ciosy wręcz i równoczesne trafienia pocisków są naliczane grupowo. Kolejność rozstrzygania remisów wykorzystuje dane przestrzenne jednostek. |
| Produkcja i rekrutacja | Jeden ciąg warunków z kilkoma wyjątkami. Przeważnie rekrutowano łuczników, włóczników i rycerzy. | Zapotrzebowanie na towary wynika z kosztów rekrutacji, receptur, wariantów produkcji i stanu logistycznego. Rekrutację ogranicza rezerwa dostępnych pracowników. |
| Magazyny i transport | Magazyn mógł rosnąć po przekroczeniu progu zajętości. AI używało fizycznych modułów. | Plan łączy wolne i zarezerwowane miejsca, towary w drodze i oczekujące partie. Moduły wykorzystują dotychczasowe zasady połączenia i przejść magazynowych. |
| Budowa | Próby stawiania na kolejnych punktach wokół donżonu. | Ocena ograniczonego terytorium według przeznaczenia, dojazdu, źródeł, ochrony dojść i sąsiedztwa. Walidator sprawdza każdą komendę. |
| Fortyfikacje i platformy | Krótka linia obrony przy bramie. Obsadzanie wybranych wież jako grupy. | Etapowy plan obwodu, naprawy, blanki na wysokich murach, fosa, przejście mostem i indywidualne stanowiska strzelców na platformach. |
| Zapis | Zużyte zasoby i rozkazy zapisywał silnik. Bot po odczycie tworzył plan od nowa. | Opcjonalny stan AI zapisuje profil, harmonogram, zadania, próbki gospodarki i operacje. Poprzednie zapisy zaczynają z profilem domyślnym. |

## Architektura

- `analysis.mjs` odczytuje stan autorytatywny, filtruje widoczność i analizuje zagrożenia oraz logistykę.
- `controller.mjs` planuje strategię, harmonogram, zadania i ich ponowienia. Pomyślna komenda kończy pojedynczą akcję. Fazy operacji śledzą cele wymagające kolejnych komend.
- `economy.mjs` ocenia gospodarkę, zapotrzebowanie, koszty, rezerwy pracowników, handel i rekrutację.
- `construction.mjs` planuje położenie budynków, fizyczne rozbudowy magazynów i etapy fortyfikacji.
- `military.mjs` prowadzi garnizon, obronę, zwiad i wyprawę z etapami zbiórki, marszu, starcia i odwrotu.
- `profiles.mjs` udostępnia profil `balanced-v1` i pięć konfiguracji trudności. Ustawienia wpływają na terminy analizy, liczbę sprawdzanych opcji i ponowienia. Symulacja korzysta z deterministycznych decyzji. Profil nie potrzebuje losowego ziarna.

Na poziomie normalnym analiza zagrożeń przypada co 5 ticków, taktyka co 15, gospodarka co 32, a strategia co 110. Każdy tick symulacji reprezentuje 100 ms. Decyzje budowlane korzystają z indeksu terenu wokół donżonu. Bieżące kolizje i dostępność budowy są ponownie weryfikowane podczas polecenia. Niezależne harmonogramy rozkładają planowanie kilku lordów na różne ticki.

## Symulacje i diagnostyka

Menu gry zawiera pięć trybów obserwacji. Bitwa zachowuje skład 400 na 400. Scenariusze gospodarki i twierdzy uruchamiają jednego lorda. Kampania i przeciążenie działają na mapie 800×800. Test przeciążeniowy startuje z czterema armiami po 400 żołnierzy.

Raport kampanii pokazuje rozwój stron, pracowników, kontrole magazynów, ścieżki A*, czas ticków oraz wynik cykli zapisu i odczytu. Flaga `--diagnostics` dodaje cele, listy zadań, operacje i ostatnie przyjęte lub odrzucone komendy AI. Tryb jest prywatny dla sesji lub narzędzia diagnostycznego.

```bash
node scripts/ai-campaign.mjs 360 200 1 1 ai-castle normal --diagnostics
node scripts/ai-campaign.mjs 360 400 1 1 ai-economy
node scripts/ai-campaign.mjs 600 800 2 2 ai-campaign
node scripts/ai-campaign.mjs 180 800 4 4 ai-stress
node scripts/ai-battle-fairness.mjs 150
```

W próbie 400 na 400 dla przebiegów bazowego, powtórzonego, z odwróconą kolejnością obiektów i zmienionymi identyfikatorami przeżyło tych samych dziewięciu żołnierzy jednej strony. Zamiana stron dała trzech ocalałych przeciwnej strony. W odbiciu i obrocie przeżyło odpowiednio trzech i 24 żołnierzy. Otwarty plac w tym scenariuszu nie wymagał A*, więc podział budżetu tras badano także testem jednostkowym z obiema frakcjami i pomiarem A* w teście przeciążeniowym.

## Zakres profilu bazowego

Sygnały o konsumpcji i produkcji wykorzystują przyrosty zmierzone w oknie czasu. Handel, rezerwacje i chwilowo oczekujące dostawy wpływają na te szacunki. Obwód zamku może zawierać przerwy na mapie z zastanymi przeszkodami lub ruchem cywilnym. W próbie kampanii lordowie budowali, produkowali, rekrutowali i napadali na osady. Próba czasowa nie rozstrzyga pokrycia wszystkich kombinacji machin, zejść z platform, armii i terenu.
