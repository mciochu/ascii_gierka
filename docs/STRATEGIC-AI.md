# Strategiczne AI DOMINIUM

## Audyt i architektura

| Obszar | Stan wyjściowy | Implementacja |
| --- | --- | --- |
| 1–4. Sesja, rozkazy i struktura | Bot miał jedną funkcję z listą warunków. Bitwa obserwacyjna wydawała rozkazy osobno. | Jedna instancja kontrolera na lorda. `GameSession` jest źródłem stanu w grze lokalnej i na serwerze. W obu trybach rozkazy obsługuje wspólny dispatcher. |
| 5–7. Decyzje i zadania | Cel i próby budowy odtwarzano w kolejnych wywołaniach. | Stan obejmuje cel strategiczny, plany budowy, zadania gospodarcze i fazy operacji. Zadania przechowują priorytet, uzasadnienie, koszt, wymagania, zależności, liczbę prób i wynik. Kopanie fosy i konstrukcja machiny pozostają aktywne do rezultatu. |
| 8–13. Gospodarka i budowa | Sygnały o niskim stanie magazynu i reguły kilku receptur były w kodzie bota. | Prognoza zapasów wykorzystuje wyprodukowane partie, zużycie netto, dostawy, rezerwacje i bufory. Plan uwzględnia rzeczywisty stan pracowników, dojścia, podaż surowców i fizyczne magazyny. Łańcuchy wynikają z receptur gry. |
| 14. Fortyfikacje | Bot wznosił krótką linię obrony. | Trwały plan obwodu, naprawy, blanki, fosa, przejście mostem i budowa etapami. Sprawdzenie przed budową chroni istniejące połączenia wokół donżonu. |
| 15–22. Wojsko | Domyślna rekrutacja i pojedynczy rozkaz wymarszu. | Kompozycja zależna od receptur i zagrożenia. Podział na obronę, zwiad, garnizon i wyprawę. Podejście, walka, oblężenie i odwrót mają oddzielne warunki. Formacje zachowują indywidualny ruch i współdzielą mechanikę platform z graczem. |
| 23–26. Profile, zapis, deterministyczność | Jeden bot bez konfigurowalnego harmonogramu i zapisu planowania. | `balanced-v1`, niezależne poziomy trudności, konfigurowalna rezerwa pracowników, zachowany format checkpointu oraz bezpośrednia migracja zapisów pozbawionych stanu AI. |
| 27–30. Wydajność, sprawiedliwość i diagnostyka | Duży udział kolejności jednostek w przydziale tras i rozliczaniu ciosów. | Lokalna analiza terenu i ruch w ramach budżetu. Rotacja kolejności według rozmieszczenia jednostek. Równoczesne trafienia rozliczane grupowo. 5 trybów obserwacji i diagnostyka wyłączona domyślnie. |
| 31–35. Testy, utrzymanie i wydanie | Podstawowe testy integracji silnika. | Testy scenariuszy, stanowisk pracy, obwodu, oblężenia, odwrotu, formacji do 500 żołnierzy, checkpointów, bitew z przeszkodami i prób do 120 minut. Weryfikacja wydania korzysta z istniejącego procesu VPS. |

## Przepływ decyzji

`controller.mjs` uruchamia analizę według ticków symulacji. `analysis.mjs` tworzy widok dostępnych informacji, oblicza poziom zagrożenia 0–5 i mierzy przepływy w gospodarce. Poziom strategiczny wybiera rozwój, fortyfikowanie, obronę, przygotowanie ataku, oblężenie, atak lub przegrupowanie. `economy.mjs`, `construction.mjs` i `military.mjs` przekładają cel i dostępne zasoby na zadania i zwykłe komendy sesji.

Kolejka sortuje działania według bieżącej ważności. Przy równym priorytecie wyżej ocenia zadanie, które zużyje mniejszą część dostępnych zapasów. Gdy zapotrzebowanie chwilowo znika, oczekujące zadanie można wznowić z zachowanym identyfikatorem i licznikiem prób przez 280 ticków od ostatniej aktualizacji. Zagrożenie lorda, odbudowa spichlerza i dostęp do żywności mają pierwszeństwo. Wydatki sprawdzane są na bieżącym stanie zasobów pomniejszonym o rezerwacje. Komenda ponownie sprawdza koszty, własność, kolizje i teren. Braki wstrzymują działanie. Nietrafiona próba daje powód i termin ponowienia. Żołnierze w zgrupowaniach zachowują osobne rozkazy i pozycje.

## Gospodarka i przestrzeń

Prognoza wykorzystuje wygładzone pomiary dostaw, ubytku zapasu i ukończonych cykli. Rozróżnia pełny lub brakujący magazyn, brak produkcji, pracowników, źródła, drogi lub wołu oraz duży koszt przewozu. Rezerwacje są częścią rzeczywistej pojemności. Rozbudowa składu, spichlerza i zbrojowni korzysta z normalnych komend dodawania modułów. Ceny i receptury pochodzą ze wspólnych definicji. Przy niedoborze żywności bot ogranicza wydatki, koryguje racje i podatki, odzyskuje pracowników lub sprzedaje nadwyżki na zakup żywności.

Plan budowy wyznacza osobne obszary dla obrony, warsztatów, przemysłu, magazynów, mieszkań, rekrutacji i rolnictwa. Ocenia koszt dostaw do i z magazynu, zagrożenie, teren i dostępne dojścia. Weryfikacja połączeń w lokalnym oknie liczy bramy jako dostępne po otwarciu, a przewidywany obrys jako przeszkodę. Porównuje dojścia od ogniska do czynnych zakładów, źródeł i krawędzi analizowanej strefy. Powierzchnie wejściowe i obrys testowego zamku są rezerwowane podczas wyboru miejsca.

Scenariusz budowy korzysta z osobnego ustawienia początkowego i limitu 80 budowli, obejmującego fizyczne moduły magazynowe, odcinki murów i elementy infrastruktury. Standardowe mapy zachowują ustawienia rozgrywki. Wczytanie starszego scenariusza budowy odtwarza poprzedni układ reguł. Układ twierdzy bierze pod uwagę teren i dostęp do bram, a po zniszczeniu fragmentu ponownie planuje jego budowę.

## Wojsko

Garnizon zajmuje wolne punkty na krawędziach obsługiwanych platform. W razie zagrożenia może zmienić platformę lub zejść na ziemię. Analiza obejmuje otoczenie donżonu, aktualną pozycję lorda, oddalone zakłady produkcyjne i widocznych napastników celujących w chronione obiekty. Ograniczony liczebnie oddział obronny reaguje na zagrożenie i wraca do własnych pozycji. Wyprawa gromadzi żołnierzy, zostawia rezerwę, maszeruje i reaguje na aktualne siły przeciwnika. Jednostki dystansowe wykorzystują rzeczywisty zasięg, piechota tworzy linię, a kawaleria szuka dojścia skrzydłem. Machiny dostają cele budowlane, drabiniarze umożliwiają szturm na mury, a kopacze korzystają ze wspólnych zasad podkopu. Odwrót uwzględnia straty, wsparcie i dostępne drogi. Długotrwałe zablokowanie uruchamia próbę zmiany podejścia lub ponowne zaplanowanie wyprawy.

## Profil, trudność i wersjonowanie

Przy tworzeniu uczestnika można podać `{controller:"ai", ai:{profile:"balanced-v1", difficulty:"hard", workerReserve:4}}`.

| Trudność | Zagrożenia [ticki] | Taktyka [ticki] | Gospodarka [ticki] | Strategia [ticki] | Kandydaci budowlani |
| --- | ---: | ---: | ---: | ---: | ---: |
| `easy` | 12 | 28 | 58 | 150 | 12 |
| `normal` | 5 | 15 | 32 | 110 | 24 |
| `hard` | 5 | 12 | 26 | 95 | 32 |
| `expert` | 4 | 10 | 23 | 85 | 40 |
| `master` | 3 | 8 | 19 | 75 | 48 |

Tick trwa 100 ms. Trudność zmienia m.in. liczbę prób i sond odwrotu oraz dostęp do manewru skrzydłowego. Złoto, zasoby, liczebność i obrażenia pochodzą z reguł gry, wspólnych dla poziomów trudności. Inicjatywa startowa lordów jest rozłożona na ticki. Zapis przechowuje identyfikator i numer wersji profilu, preferencje konfiguracji, terminy, zadania i stan wyprawy. Decyzje są deterministyczne i nie wymagają losowego ziarna. Profil o nowych regułach można dodać w rejestrze `profiles.mjs` pod nowym identyfikatorem. Zapis z nieznanym identyfikatorem lub wersją zgłasza błąd zamiast samoczynnie zmieniać ustawienia.

## Rozszerzenia katalogu

- Przy budynku produkcyjnym dodaj definicję budowy oraz recepturę wejścia, wyjścia i źródła. Analiza produkcji i wyszukiwanie łańcucha pobiorą te dane z katalogu. Budynek o unikatowym zastosowaniu, takim jak otwieranie bramy albo leczenie, potrzebuje reguły określającej, kiedy warto go użyć.
- Przy jednostce dodaj recepturę rekrutacji, źródło, koszty i statystyki. Rekrutacja korzysta z danych katalogowych. Jeśli nowa jednostka pełni wyspecjalizowaną rolę, można ją przypisać w `armyRole` albo dodać zasadę taktyczną.
- Przy lordzie dodaj konfigurację osobowości, proporcje armii i domyślną rezerwę. Moduły czytają profil zamiast tworzyć osobną implementację gospodarki lub walki.
- Przy scenariuszu użyj katalogu rozpoczęcia sesji i istniejącego `GameSession`. Stan wyjściowy opisz jako zestaw uczestników, teren i zasoby. Test powinien przechodzić przez zwykłe komendy i kontrolować stan po zapisie oraz odczycie.

## Symulacje i diagnostyka

```bash
node scripts/ai-campaign.mjs 360 200 1 1 ai-castle normal --diagnostics
node --expose-gc scripts/ai-campaign.mjs 7200 800 1 1 ai-economy normal --soak
node --expose-gc scripts/ai-campaign.mjs 7200 800 2 2 ai-campaign normal --soak
node scripts/ai-campaign.mjs 180 800 4 4 ai-stress
node scripts/ai-battle-fairness.mjs 150
node scripts/ai-battle-fairness.mjs 150 --obstacles
```

Tryb `--soak` sprawdza stan po 5, 15, 30, 60 i 120 minutach, o ile trwa mecz. Raportuje moment rozstrzygnięcia i przyczynę końca. Na każdym osiągniętym progu sprawdza ograniczenia ról, ważność rezerwacji i przydziałów, stan fizycznych magazynów oraz zgodność zapisu po serializacji. Włączone `--expose-gc` pozwala porównać aktywną stertę poza pomiarem czasu ticka.

`--diagnostics` oraz prywatne `inspectAI(side)` pokazują cel, zagrożenie, planowane pozycje, powód wyboru, blokadę realizacji, zadania armii, przyczyny wycofania, ostatnie komendy oraz liczbę wywołań, czas łączny i maksimum dla modułów. Pomiar czasu nie wpływa na kolejność decyzji. Diagnostyka jest poza migawkami przesyłanymi do przeciwników i zapisem gry.

## Ograniczenia

Sprawdzenie tras chroni połączenia w lokalnym oknie, a nie wszystkie możliwe drogi na mapie. Zastane przeszkody na innych mapach mogą pozostawić przerwy w obwodzie. Obroty i odbicia geometrii mogą dawać inne wyniki w symulacji siatkowej. Osobne testy zmieniają etykiety stron przy tej samej geometrii, kolejność obiektów i identyfikatory oraz sprawdzają oba przypadki z budżetem A* i bez jego wykorzystania. Pięć trudności i jeden profil stanowią bazę do dalszego strojenia zachowania na rozmaitych mapach.
