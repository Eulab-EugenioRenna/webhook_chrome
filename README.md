# Send Page Info

L'estensione offre due flussi:

- invio di titolo e URL al webhook configurato;
- analisi diretta della pagina con `gemma4:31b-cloud` su
  `https://ollama.eulab.cloud`, arricchimento tramite il tool nativo
  `web_search` di Ollama e salvataggio nella collection PocketBase `tools_ai`.

La modalità diretta usa URL, titolo e meta tag della scheda corrente, poi salva
lo stesso contratto dati usato da AppSendTool, con
`source: "chrome-extension"`.

Il flusso diretto invia prima pagina, contratto JSON e dichiarazione del tool
alla chat Ollama. Se il modello richiede `web_search`, l'estensione esegue la
query indicata, rimanda i risultati come messaggio `role: "tool"` e attende il
JSON finale prima di scrivere su PocketBase.

Il web search richiede una Ollama API key, configurabile nel popup. La chiave
viene salvata in `chrome.storage.local` e non viene sincronizzata.

## Installazione locale

Apri `chrome://extensions`, abilita la modalità sviluppatore e carica questa
cartella con **Carica estensione non pacchettizzata**. Dopo ogni modifica,
ricarica l'estensione dalla stessa pagina.

La creazione anonima dei record deve essere consentita dalle API rules della
collection `tools_ai`, come richiesto anche dall'attuale client AppSendTool.
