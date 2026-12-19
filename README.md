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
6. L'ID dell'estensione (visibile su `chrome://extensions`) può essere messo nella variabile `EXTENSION_ORIGINS` dell'app (`chrome-extension://<id>`), ma **non è un interruttore**: il manifest dichiara `https://ai-tool.eulab.cloud/*` in `host_permissions`, e con quel permesso l'estensione è esente dal CORS, quindi il collegamento funziona anche senza l'ID. `EXTENSION_ORIGINS` è una difesa in più (l'app risponde con le intestazioni CORS solo a quell'origine). Il comportamento con il permesso non è stato provato in un Chrome reale da questo ambiente.
7. Per **spegnere l'accesso dell'estensione** non basta togliere l'ID da `EXTENSION_ORIGINS`: serve cambiare `APP_SESSION_SECRET` sull'app (chiude tutte le sessioni, anche i token già emessi e i cookie) oppure disattivare gli utenti `app_users` coinvolti.

La scrittura passa solo dall'app con il token: non esiste più alcuna scrittura anonima su PocketBase.

Sicurezza delle richieste all'app: nessun redirect viene seguito (password e token non partono mai verso un altro host); gli errori che non provengono dall'app mostrano un messaggio fisso (mai testo del modello); i campi sono troncati ai limiti dello schema dell'app e un indirizzo di pagina oltre 2000 caratteri ferma l'operazione prima di ogni richiesta.

## Prove

`node --test` esegue le prove con servizi finti. La prova contro l'app locale
(PocketBase v0.40.6 usa e getta, valori finti) si lancia con
`APP_DIR=<checkout del ramo eulab/proteggi-route, con build> PB_BIN=<pocketbase> node scripts/prova-app-locale.mjs`.
