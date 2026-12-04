# Fortyfikacje DOMINIUM

## Stan wyjściowy

Wspólna sesja liczyła moduły magazynowe, segmenty muru, mosty i budynki produkcyjne do jednego limitu. Silnik i interfejs sprawdzały promień 26 pól od donżonu. Katalog referencyjny zawiera bramy 5×5 i 7×7, złożony wzorzec małej bramy z mostem 5×10 oraz osobny wzorzec schodów. Obecne przejazdy i mosty w sesji mają obrys 1×1. Zapisane platformy korzystają z lokalnych współrzędnych modelu. Bez migracji geometrii zmiana samych wymiarów zmieniłaby zajęte pola i pozycje załóg.

## Limity i obszary budowy

`construction-rules.ts` jest źródłem kategorii, limitów domyślnych i ograniczeń bezpieczeństwa. Scenariusz może podać częściowe `limits` oraz `territory`. Zasady służą podglądowi, wspólnej sesji i rozkazom AI.

| Pole | Działanie |
| --- | --- |
| `limits` | `economy`, `housing`, `military`, `services`, `storage`, `towers`, `walls`, `crossings`, `traps`, `decorations`, `units`, `civilians`, `objects` |
| `territory.mode: classic` | 26 pól promienia z możliwością podania `radius` w polach |
| `territory.mode: expanded` | 52 pola promienia z możliwością zmiany |
| `territory.mode: free` | Miejsce budowy ograniczają obrys mapy, teren, kolizje i warunki danej konstrukcji |
| `territory.mode: scenario` | Lista `regions` z numerem `side` i wielokątem `polygon` we współrzędnych `col` i `row`. Cały obrys nowego budynku musi mieścić się w dozwolonej strefie |

Konfiguracja jest częścią scenariusza zapisywanego w checkpoincie. Wczytanie starszego zapisu zachowuje identyfikatory, miejsca, zasoby i obrysy. Ciasny scenariusz budowy AI bez niestandardowej konfiguracji zachowuje własny limit całkowity.

## Budowa i walka

Przeciąganie w panelu budowy obsługuje linię, obwód i podwójny obwód. Przy kopaniu fos dostępne jest także zaznaczanie całego obszaru. Polecenie atomowe obejmuje do 256 pól. Sesja sprawdza koszty, kolizje i limity przed rozliczeniem całej grupy. Cofnięcie budowy ciągu murów wymaga miejsca na zwrot materiałów całej grupy. Buforowany model muru pomija wewnętrzne ściany na bokach zajętych przez własne segmenty tej samej wysokości. Uszkodzenia murów są widoczne na koronie.

Pociski startują na wysokości ręki lub platformy wraz z wysokością terenu. Strzały, bełty, kamienie procarzy, naczynia ogniowe i pociski machin mają oddzielne profile łuku. Renderer używa stycznej do toru oraz tej samej projekcji wysokości co dachy. Celowanie obowiązuje również w multiplayerze. Starszy zapis z pociskiem w locie otrzymuje wysokość wyliczoną z zapisanej pozycji i model strzelca.

## Zakres odbioru

Przebudowa wielopolowych bram i mostów, przejmowanie bram, pełna sieć przejść na różnych poziomach, stałe obiekty drabin i pomostów, cofanie grup ulepszeń i fos oraz scenariusze wielkiej twierdzy i oblężenia wymagają osobnego sprawdzenia. Limity są konserwatywną konfiguracją techniczną. Nie stanowią certyfikacji pełnej macierzy 5000 fortyfikacji z jednoczesną symulacją mieszkańców, armii i renderowaniem.
