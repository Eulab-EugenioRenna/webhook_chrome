# Send Page Info

L'estensione offre due flussi:

- invio di titolo e URL al webhook configurato;
- analisi diretta della pagina con `gemma4:31b-cloud` su
  `https://ollama.eulab.cloud`, seguita dal salvataggio nella collection
  PocketBase `tools_ai`.

La modalità diretta usa titolo, descrizione e testo visibile della scheda
corrente (limitato a 12.000 caratteri), poi salva lo stesso contratto dati usato
da AppSendTool, con `source: "chrome-extension"`.

## Installazione locale

Apri `chrome://extensions`, abilita la modalità sviluppatore e carica questa
cartella con **Carica estensione non pacchettizzata**. Dopo ogni modifica,
ricarica l'estensione dalla stessa pagina.

La creazione anonima dei record deve essere consentita dalle API rules della
collection `tools_ai`, come richiesto anche dall'attuale client AppSendTool.
