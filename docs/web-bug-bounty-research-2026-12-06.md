# Reddit jako zaplecze researchu web security i bug bounty

Data audytu: **6 grudnia 2026**. Cel: pomóc agentowi odnajdywać konkretne
badania, rozumieć warunki podatności i przygotowywać dobrze udokumentowane
hipotezy dla programu bounty. Dotychczasowe źródła reversing/kernel/game
research pozostają w katalogu.

## Metoda i granice dowodów

Research podzielono na trzy obszary: społeczności bounty i oryginalnych badań;
techniczne Q&A i narzędzia; kontekst implementacji przeglądarek, API i chmury.
Poniżej oceniono **22 nazwy społeczności** na podstawie ich własnych stron,
widocznych opisów/reguł oraz wskazanych wątków. Nie jest to losowa próba całego
Reddita ani ilościowy pomiar jakości, liczby postów czy udziału spamu.

Strony odczytane przez wyszukiwarkę mogą pochodzić z cache. Potwierdzenie
czytelnej strony nie jest testem OAuth API, a HTTP 403 lub pusty render nie
dowodzą, że subreddit nie istnieje. **Restricted ogranicza publikowanie;
nie oznacza automatycznie braku publicznego odczytu.** Datę audytu oddzielamy
od daty publikacji; relatywnego „13h ago”, identyfikatora posta i roku
w tytule nie przeliczamy na wymyśloną datę dzienną.

Ocena dotyczy wartości odkrywczej źródła. Przytoczenie wątku nie potwierdza
prawdziwości wszystkich komentarzy, podatności produktu ani działania techniki
na badanym celu. Nie odtwarzano exploitów i nie wykonywano testów wobec
programów bounty. Linkowane publikacje są kolejnym etapem weryfikacji;
nie oznaczono ich zbiorczo jako przeczytanych lub potwierdzonych.

## Decyzje o źródłach

Role oznaczają przeznaczenie w researchu, a nie punktację wiarygodności.
„Rdzeń” i „wspierające” mogą wejść do tras domyślnych. „Kontekst” wymaga
dopasowania technologii. „Referencja” jest poza trasami domyślnymi i wymaga
`include_historical: true` lub jawnego wyboru. Nazwa tego parametru nie
rozstrzyga, czy społeczność jest obecnie aktywna.

| Społeczność i źródło obserwacji                                        | Rola                        | Wartość dla web bounty                                                                                                                  | Ograniczenie / decyzja                                                                                                                        |
| ---------------------------------------------------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| [r/websecurityresearch](https://www.reddit.com/r/websecurityresearch/) | Rdzeń                       | Oryginalne badania HTTP, cache, parserów, frameworków i auth. Opis odwołuje się do nominacji PortSwigger Top 10 Web Hacking Techniques. | Reguły preferują nowatorskie web research; wiele postów zawiera tylko link. Obowiązkowo przejść do oryginalnej publikacji.                    |
| [r/netsec](https://www.reddit.com/r/netsec/)                           | Rdzeń                       | Techniczne analizy podatności, root cause, exploit chains i poprawki.                                                                   | Zakres szerszy niż web. Reguły wymagają materiału technicznego i oryginalnego źródła; same promocje narzędzi nie są równoważne badaniom.      |
| [r/bugbounty](https://www.reddit.com/r/bugbounty/)                     | Rdzeń                       | Praktyka IDOR/BOLA, izolacji tenantów, business logic, wpływu i raportowania.                                                           | Wątki techniczne przeplatają się z nauką, zarobkami, triage i anegdotami. Nie uznawać deklarowanego bounty za dowód reprodukcji.              |
| [r/Pentesting](https://www.reddit.com/r/Pentesting/)                   | Wspierające                 | Metodyka testowania API, autoryzacja między rolami i etapami procesu, JWT, zakres i raport.                                             | Oferty usług, CV, certyfikaty i promocja narzędzi. Pentest scope nie określa automatycznie scope programu bounty.                             |
| [r/AskNetsec](https://www.reddit.com/r/AskNetsec/)                     | Wspierające                 | Konkretne pytania techniczne, diagnostyka, ocena dowodów i założeń testu.                                                               | Sporo enterprise security. Reguły kierują podstawowe pytania i kariery gdzie indziej; relacja o triage nie jest oficjalną polityką platformy. |
| [r/websecurity](https://www.reddit.com/r/websecurity/)                 | Wspierające                 | Dodatkowe linki webowe: XSS, upload, kontrolki przeglądarki i logowanie.                                                                | Nierówna szczegółowość i autopromocja. Odrębne od `websecurityresearch` oraz `Web_Security`.                                                  |
| [r/Bugcrowd](https://www.reddit.com/r/Bugcrowd/)                       | Wspierające                 | Techniczne materiały API/JWT oraz kontekst konkretnej platformy.                                                                        | Materiały dostawcy wymagają oceny; reguły wykluczają triage/support requests. Nie przedstawiać subreddita jako kanału rozstrzygania zgłoszeń. |
| [r/webdev](https://www.reddit.com/r/webdev/)                           | Kontekst                    | Cookies, CORS/SOP, frontend/backend, sesje i typowe błędne założenia implementacyjne.                                                   | Komentarze bywają sprzeczne. Sprawdzać w dokumentacji przeglądarki i dostawcy; pytanie programisty nie jest raportem podatności.              |
| [r/graphql](https://www.reddit.com/r/graphql/)                         | Kontekst                    | Resolver authorization, Hasura permissions, introspection, persisted queries.                                                           | Introspection nie dowodzi dostępu do cudzych danych. Feed może źle się renderować pomimo obecności konkretnych wątków.                        |
| [r/aws](https://www.reddit.com/r/aws/)                                 | Kontekst                    | SSRF/IMDS, S3 presigned URLs, ważność STS i uprawnienia wystawcy podpisu.                                                               | Przeważa administracja; potrzebne dokładne warunki wdrożenia. Nie każdy signed URL lub zasób S3 jest błędem.                                  |
| [r/devsecops](https://www.reddit.com/r/devsecops/)                     | Kontekst                    | Authenticated DAST, OpenAPI/GraphQL, pokrycie tras i ograniczenia automatyzacji.                                                        | Dużo vendorów i niezweryfikowanych benchmarków. Liczba „znalezionych bugów” w reklamie nie jest wynikiem niezależnego testu.                  |
| [r/owasp](https://www.reddit.com/r/owasp/)                             | Kontekst                    | Pytania o ZAP, uwierzytelnione skanowanie i materiały edukacyjne.                                                                       | Subreddit nie jest publikacją standardu OWASP. Definicje i wymagania brać z WSTG/API Security/Cheat Sheets.                                   |
| [r/hackerone](https://www.reddit.com/r/hackerone/)                     | Referencja                  | Historia publikacji raportów i workflow platformy.                                                                                      | Czytelna strona oznaczona Restricted. Nie ustalono bieżącej aktywności; aktualne zachowanie potwierdzać w dokumentacji HackerOne.             |
| [r/webhacking](https://www.reddit.com/r/webhacking/)                   | Referencja                  | Materiały szkoleniowe i linki historyczne.                                                                                              | Restricted; próbka nie wykazuje przewagi nad rdzeniem mimo bardzo pasującej nazwy.                                                            |
| [r/burpsuite](https://www.reddit.com/r/burpsuite/)                     | Referencja                  | Historyczna konfiguracja proxy, rozszerzenia, troubleshooting.                                                                          | Restricted, starsze widoczne materiały; nie źródło domyślnych zaleceń dla aktualnej wersji Burpa.                                             |
| [r/appsec](https://www.reddit.com/r/appsec/)                           | Referencja                  | Starsze odnośniki do badań, m.in. CORS.                                                                                                 | Restricted; crosspost nie stanowi drugiego niezależnego potwierdzenia. Odrębne od ApplicationSecurity.                                        |
| [r/redteamsec](https://www.reddit.com/r/redteamsec/)                   | Poza web defaults           | Dodatkowy trop przy konkretnym crossover cloud/infra/browser/AI application.                                                            | Duża część materiału dotyczy innych powierzchni. Istniejąca trasa red-team zachowana; nie zużywać miejsc w każdym web search.                 |
| [r/hacking](https://www.reddit.com/r/hacking/)                         | Poza web defaults           | Odkrywanie narzędzi lub konkretnego CVE po precyzyjnym terminie.                                                                        | Bardzo szeroki feed i wsparcie ogólne. Nazwa nie daje przewagi nad wyspecjalizowanymi źródłami.                                               |
| [r/netsecstudents](https://www.reddit.com/r/netsecstudents/)           | Nauka                       | Uzupełnianie podstaw, laby, mentoring.                                                                                                  | Słabsze dopasowanie do nowych szczegółowych badań; pozostaje w istniejącej trasie learning.                                                   |
| [r/cybersecurity](https://www.reddit.com/r/cybersecurity/)             | Poza web defaults           | Kontekst incydentu i linki do oryginalnej analizy.                                                                                      | News, kariera i zarządzanie zwiększają szum; nie podstawowy strumień web bounty.                                                              |
| [r/ApplicationSecurity](https://www.reddit.com/r/ApplicationSecurity/) | Pominięte w defaults        | Sporadyczne pytania aplikacyjne.                                                                                                        | Zaobserwowano promocję konsultingu, kupony i kariery; sama nazwa nie uzasadnia pierwszeństwa.                                                 |
| [r/Web_Security](https://www.reddit.com/r/Web_Security/)               | Niepotwierdzona użyteczność | Nie uzyskano reprezentatywnej próbki postów.                                                                                            | Pusty render nie dowodzi pustej społeczności. Nie aliasować do websecurity i nie dopisywać na podstawie nazwy.                                |

## Konkretne tropy i wartość dowodowa

Nazwy w cudzysłowie to tytuły odczytanych wpisów. Pozostałe etykiety opisują
temat, nie udają dosłownego tytułu. `Nieustalona` oznacza brak wiarygodnej
daty absolutnej w odczytanym materiale. Data materiału i jego treść mogą
różnić się między cache a bieżącym Redditem.

### Oryginalne badania web i przypadki bounty

| Wątek                                                                                                                                              | Data publikacji | Co agent może z niego uzyskać                                                                    | Czego nie wolno dopowiedzieć                                                            |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| [websecurityresearch: Cache key injection: Turning cache mechanisms into a weapon](https://www.reddit.com/r/websecurityresearch/comments/1wisvn0/) | Nieustalona     | Trop do publikacji YesWeHack o cache keys i różnych skutkach rozbieżności cache/origin.          | Sam post nie potwierdza konfiguracji badanego CDN ani konkretnej podatności.            |
| [websecurityresearch: Re:CACHE — Exploiting Next.js with a 0-click Stored XSS](https://www.reddit.com/r/websecurityresearch/comments/1twpvow/)     | Nieustalona     | Framework-specific research, powiązanie cache z XSS; potrzeba wyszukiwania także po technologii. | Tytuł nie wskazuje wszystkich wersji, warunków i poprawek.                              |
| [websecurityresearch: FreshRSS Auth Bypass: bcrypt 72-Byte Limit Strikes Again](https://www.reddit.com/r/websecurityresearch/comments/1rrmbx9/)    | Nieustalona     | Trop do PentesterLab; połączenie zachowania prymitywu z logiką uwierzytelniania.                 | Nie każdy system korzystający z bcrypt ma opisany problem.                              |
| [bugbounty: I changed my username to admin and ended up downloading another user's invoice](https://www.reddit.com/r/bugbounty/comments/1xts4x8/)  | Nieustalona     | Rozróżnienie widocznego interfejsu od rzeczywistej autoryzacji eksportu i wpływu na dane.        | Widoczny przycisk lub endpoint sam nie dowodzi dostępu do cudzych danych.               |
| [bugbounty: I found a request desync after looking at the same endpoint for three days](https://www.reddit.com/r/bugbounty/comments/1xxjuf2/)      | Nieustalona     | Sygnał i terminologia do dalszego researchu HTTP desync.                                         | Anegdota bez pełnej reprodukcji nie jest zweryfikowanym PoC.                            |
| [netsec: Java4Shell: CSRF to RCE via Malicious Custom Endpoint in Apache Syncope](https://www.reddit.com/r/netsec/comments/1xzv88a/)               | Nieustalona     | Konkretna aplikacja i łańcuch; w oryginale szukać root cause, uprawnień i poprawki.              | Związek CSRF/RCE w jednej aplikacji nie generalizuje na wszystkie wdrożenia Java.       |
| [netsec: The AI Repo Man: Exploiting Agentic AI Debt Collection](https://www.reddit.com/r/netsec/comments/1xzoi53/)                                | Nieustalona     | Badania funkcji agentowych; ustalenie realnej granicy uprawnień i skutku.                        | Sam prompt injection bez skutku aplikacyjnego nie dziedziczy wpływu z tego artykułu.    |
| [websecurity: Blind XSS through SVG/XML namespaces in modern upload flows](https://www.reddit.com/r/websecurity/comments/1xixw8t/)                 | Nieustalona     | Trop do kontekstów parsera, uploadu i blind XSS.                                                 | Payload lub nazwa formatu nie dowodzą wykonania w kontekście ofiary.                    |
| [Bugcrowd: How to hack APIs in 2026](https://www.reddit.com/r/Bugcrowd/comments/1wcyjk3/)                                                          | Nieustalona     | Techniczny materiał API; uzasadnia supporting dla API research.                                  | Rok w tytule nie jest ustaloną datą publikacji ani gwarancją aktualności każdej porady. |
| [Bugcrowd: A practical guide to JWT hacking (with a free testing suite)](https://www.reddit.com/r/Bugcrowd/comments/1vhkipt/)                      | Nieustalona     | Scenariusze weryfikacji tokenów i wskazanie narzędzia.                                           | Zestaw testów nie potwierdza podatności wybranego endpointu.                            |

### Metodyka, ocena wpływu i raportowanie

| Wątek                                                                                                                                                   | Data publikacji | Zastosowanie i ograniczenie                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------- |
| [Pentesting: How are you testing for broken access control beyond swapping user IDs?](https://www.reddit.com/r/Pentesting/comments/1yc5kuq/)            | Nieustalona     | Role, tenants, właściwości obiektu i etapy procesu. Dyskusja metodyczna, nie udokumentowana podatność konkretnego celu. |
| [Pentesting: Portswigger labs are working properly?](https://www.reddit.com/r/Pentesting/comments/1yb07gy/)                                             | Nieustalona     | Diagnostyka JWT/algorithm confusion i odpowiedzi 401. Materiał laboratoryjny nie potwierdza błędu produkcyjnego.        |
| [Pentesting: What's one asset you've seen left out of a pentest scope that shouldn't have been?](https://www.reddit.com/r/Pentesting/comments/1y640vu/) | Nieustalona     | Kompletność mapy web/mobile API/staging. Hipotetyczny przykład nie zmienia formalnego scope programu.                   |
| [Pentesting: How to improve report writing skills?](https://www.reddit.com/r/Pentesting/comments/1y7r9cw/)                                              | Nieustalona     | Komunikacja i struktura raportu; wynik procesowy, nie nowa technika.                                                    |
| [AskNetsec: First report on Intigriti and not sure what to expect](https://www.reddit.com/r/AskNetsec/comments/1ybvhu0/)                                | Nieustalona     | Reprodukcja, pre-triage i severity. Daty zgłoszenia w treści to nie data publikacji ani oficjalna polityka Intigriti.   |
| [AskNetsec: How do you test SAST, SCA and DAST correlation in an Appsec platform POC](https://www.reddit.com/r/AskNetsec/comments/1yaube8/)             | Nieustalona     | Ocena korelacji i deduplikacji dowodów na poziomie podatności/route; nie utożsamiać tego z samym wspólnym repo.         |
| [hackerone: How do I publish a report on HackerOne?](https://www.reddit.com/r/hackerone/comments/1wjjqzq/)                                              | Nieustalona     | Przykład workflow publikacji/disclosure; aktualne kroki potwierdzać w dokumentacji platformy.                           |

### Kontekst technologiczny i materiały referencyjne

| Wątek / opis tematu                                                                                                                  | Data publikacji odczytana w researchu | Co sprawdzić dalej                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------- | ------------------------------------------------------------------------------------------- |
| [graphql: Hasura, role i filtry wierszy](https://www.reddit.com/r/graphql/comments/1t831dp/)                                         | 2026-05-09                            | Uprawnienia resolverów i filtry; promocyjne twierdzenie narzędzia oznaczyć jako tool claim. |
| [graphql: introspection i persisted queries](https://www.reddit.com/r/graphql/comments/1e1ivhy/)                                     | 2024-07-12                            | Rozdzielić odkrycie schematu od kontroli operacji.                                          |
| [graphql: bezpieczeństwo introspection](https://www.reddit.com/r/graphql/comments/ktraha/)                                           | 2021-01-09                            | Historyczny kontekst false positives; sprawdzić autoryzację danych i operacji.              |
| [aws: presigned S3 URLs](https://www.reddit.com/r/aws/comments/1o1mbpa/)                                                             | 2025-10-08                            | Autoryzacja wystawcy, ownership obiektu, podpisana operacja i klucz zasobu.                 |
| [aws: STS i ważność podpisanego URL](https://www.reddit.com/r/aws/comments/1ur0s87/)                                                 | 2026-07-08                            | Ważność URL wobec ważności użytych poświadczeń; zweryfikować w dokumentacji AWS.            |
| [aws: token IMDS](https://www.reddit.com/r/aws/comments/16lmi01/)                                                                    | 2023-09-18                            | Dokładne warunki dostępu do metadata i konfigurację usługi, bez generalizacji na dany host. |
| [webdev: CORS kontra SOP](https://www.reddit.com/r/webdev/comments/1mznk9t/)                                                         | 2025-08-25                            | Sprzeczne komentarze rozstrzygnąć w dokumentacji przeglądarki/MDN.                          |
| [webdev: implementacja uwierzytelniania](https://www.reddit.com/r/webdev/comments/1q8kh8r/)                                          | 2026-01-09                            | Cookies, tokeny, sesje; oddzielić wygodny wzorzec od udowodnionego bezpieczeństwa.          |
| [devsecops: API security i authenticated DAST](https://www.reddit.com/r/devsecops/comments/1ifg8bs/)                                 | 2025-02-01                            | Stan auth, specyfikacja i pokrycie tras. Uwzględnić interes dostawców narzędzi.             |
| [burpsuite: Leveraging Burp Suite extension for finding HTTP Request Smuggling](https://www.reddit.com/r/burpsuite/comments/ofkg9f/) | Nieustalona; materiał referencyjny    | Oryginalny artykuł i aktualna dokumentacja rozszerzenia.                                    |
| [burpsuite: Facebook lite app whitehat settings guide](https://www.reddit.com/r/burpsuite/comments/s5dvun/)                          | Nieustalona; materiał referencyjny    | Wąski przypadek konfiguracji proxy, nie ogólna metoda oceny web app.                        |
| [appsec: Exploiting CORS Misconfigurations](https://www.reddit.com/r/appsec/comments/zag08l/)                                        | Nieustalona; materiał referencyjny    | Crosspost z netsec: deduplikować po oryginalnej publikacji.                                 |
| [owasp: OWASP ZAP Authentication Scan](https://www.reddit.com/r/owasp/comments/g2bpjh/)                                              | Nieustalona; materiał referencyjny    | Historyczny troubleshooting; obecne zachowanie ZAP sprawdzać u projektu.                    |
| [webhacking: przykład szkoleniowo-promocyjny](https://www.reddit.com/r/webhacking/comments/upoe39/)                                  | Nieustalona; materiał referencyjny    | Brak podstaw do nadania priorytetu nad lepiej dopasowanymi źródłami.                        |

## Routing, który dostaje agent

Zachowano `web_security`, dodając osiem węższych tematów. Kolejność jest
rekomendacją redakcyjną wynikającą z próbek, a nie statystycznym rankingiem.
Każdy temat ma ograniczoną trasę i osobne warianty zapytań.

| Temat MCP             | Domyślna kolejność społeczności                                            | Przykładowe oddzielne zapytania                                |
| --------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `web_security`        | bugbounty, websecurityresearch, netsec, websecurity, Pentesting, AskNetsec | `access control`; `request smuggling`; `OAuth account linking` |
| `bug_bounty`          | bugbounty, websecurityresearch, netsec, Pentesting                         | `IDOR`; `tenant isolation`; `business logic`                   |
| `api_security`        | bugbounty, Pentesting, netsec, websecurityresearch, Bugcrowd               | `BOLA`; `mass assignment`; `GraphQL resolver authorization`    |
| `web_authentication`  | netsec, bugbounty, websecurityresearch, websecurity, Pentesting            | `OAuth account linking`; `JWT validation`; `password reset`    |
| `web_client_security` | websecurityresearch, netsec, bugbounty, websecurity                        | `stored XSS`; `CORS credentials`; `postMessage origin`         |
| `web_server_security` | websecurityresearch, netsec, bugbounty, Pentesting                         | `request smuggling`; `cache poisoning`; `SSRF`; `SSTI`         |
| `web_recon`           | bugbounty, Bugcrowd, netsec, Pentesting                                    | `JavaScript endpoints`; `source maps`; `subdomain takeover`    |
| `business_logic`      | bugbounty, Pentesting, AskNetsec, websecurity                              | `race condition`; `coupon reuse`; `workflow authorization`     |
| `bounty_reporting`    | bugbounty, AskNetsec, Bugcrowd, Pentesting                                 | `report reproducibility`; `IDOR impact`; `duplicate report`    |

Źródła kontekstowe nie zajmują automatycznie miejsca w domyślnym żądaniu:

- GraphQL/Hasura/resolver/introspection → dodatkowo `graphql`.
- AWS/S3/IMDS/presigned/SSRF → zasugeruj `aws`, potwierdzając, że cel używa AWS.
- CORS/CSP/SameSite/cookies/postMessage/OAuth → dodatkowo `webdev`.
- DAST/OpenAPI/Swagger/coverage → dodatkowo `devsecops`.
- OWASP/ZAP troubleshooting → świadomy wybór `owasp` i aktualnej dokumentacji.

`research_guide` zwraca te sugestie w `webResearch.contextualSources`;
`automaticSearch` pozostaje `false`. Agent powinien wykonać osobne, krótkie
zapytanie, jeśli kontekst faktycznie pomaga. Przy pytaniu z kilkoma klasami
podatności automatyczna trasa jest punktem startowym; `topic` w
`research_search` pozwala jawnie zmienić temat, a `subreddits` źródła.

## Jak prowadzić wyszukiwanie

1. Zacząć od pytania o granicę zaufania, np. `GraphQL IDOR` lub
   `CORS credentials`, przez `research_guide`.
2. Pierwszy search wykonać w małej trasie; nie doklejać wszystkich nazw
   technik do jednego wielkiego zapytania. Użyć wariantów po kolei, stosownie
   do wyników i budżetu.
3. Sprawdzić `method`, `source`, `coverage`, daty, błędy i
   `missingGroups`. Brak trafień dotyczy wyłącznie odczytanej próbki.
4. Otworzyć post i komentarze przez `get_reddit_post` oraz
   `get_post_comments`. Z link-postu przejść do oryginalnej publikacji.
5. W oryginale ustalić root cause, produkt/wersję, konfigurację, warunki,
   pokazany wpływ i poprawkę. Techniczne znaczenie sprawdzić w dokumentacji.
6. Połączyć crossposty jednego artykułu w jeden rekord źródłowy, zachowując
   przydatne komentarze z poszczególnych społeczności.
7. Dopiero na tej podstawie sformułować hipotezę dla konkretnego celu;
   zgodność programu i aktualne warunki muszą pochodzić z samego programu.

Przykładowe wywołania, każde osobno:

```json
{ "query": "GraphQL IDOR" }
```

Do `research_guide`, następnie do `research_search`:

```json
{ "query": "BOLA", "topic": "api_security", "pages_per_community": 1, "limit": 10 }
```

Kontekst GraphQL:

```json
{
  "query": "resolver authorization",
  "topic": "api_security",
  "subreddits": ["graphql"],
  "pages_per_community": 1,
  "limit": 10
}
```

Kontekst chmury przy ustalonym AWS:

```json
{
  "query": "presigned URL authorization",
  "topic": "api_security",
  "subreddits": ["aws"],
  "pages_per_community": 1,
  "limit": 10
}
```

`research_search` grupuje zwykłe terminy i jawne aliasy, również z backendem
OAuth. Nie jest passthrough składni Reddit. Cudzysłowy i operatory `OR`,
`site:` czy `title:` zostawić dla narzędzia `search_reddit` w trybie OAuth.
Warianty z poradnika są sugestiami, a nie wykonanymi już wyszukiwaniami.

Alias może łączyć skrót z pełną nazwą, np. XSS/cross-site scripting lub
BOLA/broken object-level authorization. **Nie połączono jako identycznych**
IDOR z BOLA, BOLA z BFLA, OAuth z OIDC, XSS z CSRF ani cache poisoning
z cache deception. Agent powinien szukać po sąsiednich pojęciach osobnymi
wariantami, zachowując rozróżnienie klasy problemu.

## Ocena pojedynczego trafienia

Nie ma automatycznej punktacji „wiarygodność 9/10”. `relevanceScore` mierzy
pokrycie grup słów w tytule i selftext; nie mierzy jakości dowodów.
Zgodność wszystkich słów nie potwierdza exploita, a brak akronimu w tytule
link-postu nie wyklucza wartościowego artykułu.

| Rodzaj materiału               | Wartość                              | Warunek podniesienia pewności                                            |
| ------------------------------ | ------------------------------------ | ------------------------------------------------------------------------ |
| Oryginalny disclosure/advisory | Root cause, affected versions, fix   | Otwarty oryginał, jawne warunki i dowody, sprawdzona data/wersja.        |
| Writeup autora                 | Przebieg badania i scenariusz wpływu | Oddzielić deklarowany wpływ od pokazanego; odnotować brakujące elementy. |
| Techniczne Q&A                 | Hipotezy i alternatywne wyjaśnienia  | Potwierdzić w dokumentacji, odczytać sprostowania i odpowiedzi.          |
| Lab/CTF                        | Ćwiczenie mechanizmu                 | Nie przenosić automatycznie na produkcyjny cel lub bounty severity.      |
| Narzędzie / vendor benchmark   | Odkrycie narzędzia i ograniczeń      | Sprawdzić oryginalną dokumentację i niezależne od reklamy dowody.        |
| Historia triage/payout         | Doświadczenie autora                 | Aktualne zasady brać z programu; nie wyciągać gwarancji wypłaty.         |

Rekord badawczy powinien zawierać: permalink i datę Reddita; oryginalny URL
i datę; klasę podatności; produkt/wersję/konfigurację; warunki wstępne;
deklarowany oraz pokazany wpływ; poprawkę; sprzeczności; status zastosowania
do celu. Brak danych oznaczyć jako nieustalony, a nie uzupełniać domysłem.

Szczególnie ważne kontrole false positives:

- Dostępne schema/introspection/Swagger/endpoint → odkrycie powierzchni,
  nie automatycznie naruszenie autoryzacji.
- CORS error lub brak nagłówka → zachowanie do wyjaśnienia, nie dowód
  wycieku danych ofiary.
- Widoczny interfejs admina → sprawdzić rzeczywiste operacje i dane.
- SSRF callback → nie przypisywać dostępu do metadata lub sieci wewnętrznej
  bez dowodów odpowiednich warunków i skutku.
- Signed S3 URL → zbadać wystawcę, ownership, operację i ważność;
  poprawnie wydany link sam nie jest podatnością.
- Dwa crossposty → dwa miejsca dyskusji jednego źródła, nie dwie reprodukcje.

## Źródła technicznie rozstrzygające

Reddit dostarcza tropów. Definicje i zachowanie mechanizmów potwierdzać
w publikacjach projektu lub autorów:

- [OWASP Web Security Testing Guide](https://owasp.org/www-project-web-security-testing-guide/)
- [OWASP API Security](https://owasp.org/www-project-api-security/) i
  [API1: Broken Object Level Authorization](https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/)
- [OWASP GraphQL Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/GraphQL_Cheat_Sheet.html)
- [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
- PortSwigger: [OAuth](https://portswigger.net/web-security/oauth),
  [request smuggling](https://portswigger.net/web-security/request-smuggling),
  [cache poisoning](https://portswigger.net/web-security/web-cache-poisoning),
  [SSRF](https://portswigger.net/web-security/ssrf),
  [business logic](https://portswigger.net/web-security/logic-flaws),
  [race conditions](https://portswigger.net/web-security/race-conditions)
- [MDN: CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS)
- Oficjalna dokumentacja [HackerOne](https://docs.hackerone.com/) i
  [Bugcrowd](https://docs.bugcrowd.com/) dla workflow; scope i zasady
  konkretnego programu sprawdzać na jego własnej stronie.

## Co zmienia się w MCP

Katalog łączy poprzedni audyt archiwalny z publicznym audytem webowym.
Każdy wpis ma datę i pochodzenie dowodów; poprzednie tematy i źródła dowodowe
zachowano w `priorEvidence`, jeśli wpis został uzupełniony. Globalna data
katalogu nie odmładza wpisów ze starszego audytu.

`research_guide` zwraca teraz dla tematów webowych `webResearch`: warianty
zapytań, warunkowe źródła, dokumentację pierwotną, checklistę dowodową,
etykiety materiału i pola raportu. `research_search` udostępnia
`linkedResourceUrl`, `postKind` i `evidenceScope`, jawnie wskazując, że
artykuł i komentarze nie zostały przeszukane ani przeczytane.

Limity pozostały zachowane: maksymalnie sześć społeczności i trzy strony
po 100 wpisów na społeczność; domyślnie dwie strony. Budżet orkiestracji
40 sekund jest sprawdzany między żądaniami, więc trwające żądanie może
przekroczyć ten czas. OAuth nadal kieruje do Reddita bez cichego fallbacku
do bazy/archiwum. Bez OAuth może działać archiwalny research o jawnie
ograniczonym pokryciu. Ten audyt nie odblokowuje ani nie weryfikuje live API.

Konfiguracja live i sekrety: [live-search.md](live-search.md). Importowanie
postów do lokalnej bazy nie jest częścią tego rozszerzenia researchu.

Kod: [katalog](../src/research/catalog.ts),
[web audit i profile](../src/research/web.ts),
[narzędzia](../src/research/tools.ts),
[matching](../src/research/matching.ts),
[serwis](../src/research/service.ts).

## Weryfikacja wdrożenia — 6 grudnia 2026

- **481 testów jednostkowych w 15 plikach: PASS.** Obejmuje nowe trasy,
  pełne nazwy/akronimy, rozdzielenie podobnych klas, źródła kontekstowe,
  opt-in referencji, zachowanie wcześniejszych dowodów i nieprzeczytane linki.
- **Typecheck, lint, kontrola formatowania i build produkcyjny: PASS.**
- **Wszystkie cztery zestawy smoke MCP: PASS.** Zbudowany serwer zwraca
  katalog i nowe poradniki webowe; zachowano regresje wyszukiwania Arctic
  Shift, offline oraz routing OAuth z obsługą błędów bez fallbacku.
- **Spójność raportu i katalogu: PASS.** Wszystkie 30 odnośników do wątków
  z 16 wpisów audytu webowego występuje w raporcie. Katalog ma 36 źródeł
  standardowych, 10 referencyjnych i 21 tematów, w tym dziewięć webowych.

Testy OAuth korzystały z syntetycznych odpowiedzi, a testy offline miały
wyłączoną sieć. **Nie wykonano nowego testu prawdziwego uwierzytelnionego
Reddit API** i nie przedstawiamy smoke testów jako takiego potwierdzenia.
