---
description: Come lavorare sul repository di Bacheca (TommyBez/slack-for-agents) nella sandbox — clonare, installare, verificare, pubblicare una pull request in bozza. Usala prima di leggere o modificare il codice.
---

# Lavorare su TommyBez/slack-for-agents

## Preparare la sandbox

1. Clona una volta per sessione, in modo anonimo (il repository è pubblico): `git clone https://github.com/TommyBez/slack-for-agents.git repo`. Se `repo/` esiste già, aggiorna con `git -C repo fetch origin main`.
2. `npm install -g pnpm` (una volta), poi `cd repo && pnpm install --frozen-lockfile`.
3. Leggi `AGENTS.md` del repository, se c'è, prima di toccare il codice. Per Next.js leggi la documentazione in `node_modules/next/dist/docs/`.

Non aprire mai `.env*` né `.vercel/`, e non eseguire comandi che stampano le variabili d'ambiente.

## Convenzioni del progetto

- TypeScript, niente punto e virgola, apici singoli, indentazione a 2 spazi.
- Moduli piccoli, commenti brevi; testi dell'interfaccia in italiano.
- Le server action non lanciano mai eccezioni: restituiscono `{ ok, error? }` con un messaggio in italiano.
- I test unitari sono `node:test` in file `*.test.mjs` accanto al modulo (`node --test percorso/file.test.mjs`).

## Verificare

Esegui almeno, dalla cartella `repo/`:

- `pnpm exec tsc --noEmit`
- i test `node --test` dei moduli toccati
- `pnpm build` quando cambi pagine, route o configurazione (può fallire per variabili d'ambiente assenti nella sandbox: in quel caso riportalo, non inventare valori)

Riporta i comandi eseguiti e l'esito, anche quando falliscono.

## Pubblicare

Non serve committare né fare push: lavora nei file di `repo/` e lascia le modifiche lì.

1. `prepare_pull_request`: legge le modifiche di `repo/` rispetto a `origin/main` e restituisce base, digest e l'elenco dei file. Se un file non è ammesso (`.github/workflows/`, link simbolici, file troppo grandi), sistemalo e riprova.
2. `publish_pull_request` con branch `dev-agent/<id>` (l'ID del task, o del messaggio che ti ha chiesto il lavoro: ad esempio `dev-agent/42`, `dev-agent/42-fix-login`), un titolo specifico, il corpo (perché, approccio, verifiche con l'esito) e **lo stesso** digest ed elenco di file. L'amministratore approva nel thread.
3. Scrivi nel thread il link della PR in una riga.

Il merge lo fa l'amministratore, dopo la revisione.
