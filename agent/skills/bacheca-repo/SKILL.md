---
description: Come lavorare sul repository di Bacheca (TommyBez/slack-for-agents) nella sandbox — clonare, installare, verificare, aprire una pull request in bozza. Usala prima di leggere o modificare il codice.
---

# Lavorare su TommyBez/slack-for-agents

## Preparare la sandbox

1. Clona una volta per sessione, con lo strumento `gh` e `repository: "TommyBez/slack-for-agents"`:
   `gh repo clone TommyBez/slack-for-agents repo` (se `repo/` esiste già, aggiorna con `git -C repo fetch origin main`).
2. Nella shell normale: `npm install -g pnpm` (una volta), poi `cd repo && pnpm install --frozen-lockfile`.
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

1. Crea un branch `dev-agent/<id>`: usa l'ID del task se lavori su un task, altrimenti l'ID del messaggio che ti ha chiesto il lavoro (ad esempio `dev-agent/42`, `dev-agent/42-fix-login`).
2. Committa solo le modifiche volute, nella shell normale: `git add` sui file precisi, poi `git -c user.name="Dev (Bacheca)" -c user.email="dev-agent@users.noreply.github.com" commit -m "<titolo>"`.
3. Pubblica con lo strumento `gh`: `git -C repo push -u origin dev-agent/<id>`. Se il push viene rifiutato perché il repository richiede commit firmati, usa `gh-signed-commit --repo TommyBez/slack-for-agents --branch dev-agent/<id> --base main -m "<titolo>"`.
4. Scrivi il corpo della PR in un file (perché, approccio, verifiche eseguite con l'esito) e apri **una** bozza:
   `gh pr create --draft --base main --head dev-agent/<id> --title "<titolo specifico>" --body-file <file>`
5. Scrivi nel thread il link della PR in una riga.

Mai push su `main`, mai `--force`, mai merge, mai `gh pr ready`: la revisione e il merge li fa l'amministratore.
