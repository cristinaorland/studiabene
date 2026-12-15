<p align="center"><img src="img/studiabene-logo.svg" alt="StudiaBene" width="320"></p>

# StudiaBene

Pianificatore di studio per verifiche ed esami di scuola e università. Gli dici quanto tempo hai e cosa devi studiare; lui costruisce un piano giorno per giorno, con ripassi a distanza crescente, giorni cuscinetto e più esami nello stesso calendario.

## Come funziona

- Sito statico: HTML, CSS e JavaScript, nessun server e nessun account.
- I dati restano nel browser (`localStorage`, chiave `pianificatore-studio-v1`). Si possono esportare in un file JSON e reimportare su un altro dispositivo.
- Nessun cookie, nessuna statistica, nessuna risorsa esterna: anche il carattere è ospitato qui.

## File

| File | Cosa contiene |
|---|---|
| `index.html` | Interfaccia completa |
| `engine.js` | Motore di calcolo del piano |
| `sample.js` | Dati di esempio |
| `presets.js` | Esami frequenti: struttura ufficiale e fonti (da ricontrollare almeno una volta l'anno) |
| `privacy.html` | Informativa privacy |
| `favicon.svg`, `apple-touch-icon.png` | Icone |
| `fonts/` | Carattere Lexend (SIL Open Font License 1.1, vedi `fonts/OFL.txt`) |
| `img/` | Logo |

## Provarlo sul proprio computer

Basta aprire `index.html` in un browser recente. In alternativa, dalla cartella: `npx http-server` e poi http://localhost:8080.

## Pubblicazione

Pubblicato con GitHub Pages dal ramo `main`, cartella principale.
