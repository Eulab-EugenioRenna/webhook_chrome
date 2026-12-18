# Send Page Info

L'estensione offre due flussi:

- invio di titolo e URL al webhook configurato;
- analisi diretta della pagina con `gemma4:31b-cloud` su
  `https://ollama.eulab.cloud`, arricchimento tramite il tool nativo
  `web_search` di Ollama e salvataggio su AI Tool Deck (`https://ai-tool.eulab.cloud`) tramite la sua route `POST /api/tools`.

La modalità diretta usa URL, titolo e meta tag della scheda corrente, poi salva
lo stesso contratto dati usato da AppSendTool, con
`source: "chrome-extension"`.

Il flusso diretto invia prima pagina, contratto JSON e dichiarazione del tool
alla chat Ollama. Se il modello richiede `web_search`, l'estensione esegue la
query indicata, rimanda i risultati come messaggio `role: "tool"` e attende il
JSON finale prima di salvare.

Il web search richiede una Ollama API key, configurabile nel popup. La chiave
viene salvata in `chrome.storage.local` e non viene sincronizzata.

## Installazione e collegamento

1. Apri `chrome://extensions` e abilita **Modalità sviluppatore**.
2. **Carica estensione non pacchettizzata** e scegli questa cartella; dopo ogni modifica premi **Ricarica** sulla scheda dell'estensione.
3. Apri il popup, sezione «Modalità diretta»: inserisci email e password dell'account AI Tool Deck e premi **Collega** (stato «Connesso»).
4. Con la password non si salva nulla: nel browser resta solo un token che scade entro 8 ore; alla scadenza (o se l'app risponde «sessione scaduta») il popup chiede di nuovo il collegamento.
5. **Esci** cancella il token. Salva la Ollama API key nel popup (solo in locale) e usa **Analizza e salva su AI Tool Deck**.
6. L'ID dell'estensione (visibile su `chrome://extensions`) deve essere nella variabile `EXTENSION_ORIGINS` dell'app, altrimenti il collegamento fallisce con «Impossibile contattare AI Tool Deck».

La scrittura passa solo dall'app con il token: non esiste più alcuna scrittura anonima su PocketBase.

## Prove

`node --test` esegue le prove con servizi finti. La prova contro l'app locale
(PocketBase v0.40.6 usa e getta, valori finti) si lancia con
`APP_DIR=<checkout del ramo eulab/proteggi-route, con build> PB_BIN=<pocketbase> node scripts/prova-app-locale.mjs`.
