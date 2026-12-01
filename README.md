# DiMateo

Nowoczesny kalkulator składników i proporcji ciasta na pizzę.

Aplikacja działa publicznie pod adresem: [dimateo.creativecrafts.pl](https://dimateo.creativecrafts.pl/)

## Funkcje

- obliczanie ilości mąki, wody, soli i drożdży
- liczba pizz i waga pojedynczej kulki
- hydracja oraz czas wyrastania
- przewidywana godzina gotowości ciasta na podstawie bieżącego czasu
- wybór daty i godziny pieczenia z przeliczeniem czasu wyrastania oraz przepisu
- drożdże świeże lub suche (przelicznik 25 g świeżych = 7 g suchych)
- automatyczna lub ręczna ilość drożdży
- walidacja wprowadzanych danych
- zapis ustawień lokalnie w przeglądarce
- kopiowanie gotowego przepisu
- responsywny interfejs na telefon i komputer

## Uruchomienie lokalne

Do pracy lokalnej i wdrożeń używamy Node.js 24.

```bash
npm ci
npm run dev
```

## Budowanie wersji produkcyjnej

```bash
npm run build
```

Przy ręcznym wdrożeniu wgraj zawartość `dist` do katalogu subdomeny DiMateo na hostingu.

## Automatyczne wdrożenie na CAL.pl

1. W panelu CAL.pl odczytaj host SSH i pełną ścieżkę katalogu obecnej strony `dimateo.creativecrafts.pl`. Sprawdź, czy konto ma dostęp SSH/SFTP na porcie 22 i prawo zapisu do tego katalogu.
2. Na stronie [sekretów Actions w repozytorium DiMateo](https://github.com/MattSoso/dimateo/settings/secrets/actions) dodaj sekrety przez **New repository secret**.

| Sekret | Wartość |
| --- | --- |
| `SSH_HOST` | Host SSH podany przez CAL.pl |
| `SSH_USER` | Login SSH na hostingu |
| `SSH_PASSWORD` | Hasło tego konta SSH |
| `SSH_KNOWN_HOSTS` | Wpis `known_hosts` dla hosta, zweryfikowany z CAL.pl lub z wcześniej zaufanym połączeniem |
| `DEPLOY_PATH` | Pełna ścieżka katalogu subdomeny DiMateo, w którym znajduje się jej `index.html` |

3. Po scaleniu zmian aplikacji do `main` workflow buduje projekt, przesyła pliki z `dist`, sprawdza ich sumy SHA-256 i publikuje `index.html` po wgraniu zasobów. Ten sam proces można uruchomić ręcznie z gałęzi `main` przez **Run workflow**. [Wdrożenia DiMateo](https://github.com/MattSoso/dimateo/actions/workflows/deploy.yml)

Wdrożenie obejmuje pliki wskazane w skrypcie i zasoby Vite. Hosting zachowuje lokalną konfigurację Apache i wcześniejsze pliki. W razie przerwania wdrożenia można ponownie uruchomić workflow.

## Wersjonowanie

- `main` — wersja produkcyjna
- `feature/nazwa-funkcji` — nowe funkcje
- zmiany trafiają do `main` przez Pull Request

## Technologia

React, TypeScript i Vite.
