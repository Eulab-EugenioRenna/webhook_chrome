import { AppError, analyzeAndSavePage, loginToApp } from "./direct-mode.mjs";
import { clearSession, handleAuthFailure, readSession, writeSession } from "./session.mjs";

const webhookInput = document.getElementById("webhook");
const saveBtn = document.getElementById("save");
const sendBtn = document.getElementById("send");
const directBtn = document.getElementById("send-direct");
const ollamaApiKeyInput = document.getElementById("ollama-api-key");
const saveOllamaKeyBtn = document.getElementById("save-ollama-key");
const statusBadge = document.getElementById("status");
const authStatus = document.getElementById("auth-status");
const authMessage = document.getElementById("auth-message");
const loginForm = document.getElementById("login-form");
const loginEmail = document.getElementById("login-email");
const loginPassword = document.getElementById("login-password");
const loginSubmit = document.getElementById("login-submit");
const logoutBtn = document.getElementById("logout");

function showAuthMessage(text, isError = true) {
  authMessage.textContent = text;
  authMessage.classList.toggle("error", isError);
  authMessage.hidden = !text;
}

function renderAuth(connected) {
  authStatus.textContent = connected ? "Connesso" : "Da collegare";
  authStatus.style.backgroundColor = connected ? "#28a745" : "#dc3545";
  authStatus.style.color = "white";
  loginForm.hidden = connected;
  logoutBtn.hidden = !connected;
}

// Messaggi per l'utente: solo testi già filtrati (AppError), mai token o password.
function userMessage(error) {
  if (error instanceof AppError) return error.message;
  return error instanceof Error && error.message
    ? error.message
    : "Operazione non riuscita. Riprova.";
}

readSession(chrome.storage.local)
  .then((session) => renderAuth(Boolean(session)))
  .catch(() => renderAuth(false));

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = loginEmail.value.trim();
  const password = loginPassword.value;
  loginPassword.value = ""; // la password si invia e si scarta: non resta nel campo
  showAuthMessage("");
  loginSubmit.disabled = true;
  try {
    const session = await loginToApp(email, password);
    await writeSession(chrome.storage.local, session);
    loginEmail.value = "";
    renderAuth(true);
    showAuthMessage("Collegato.", false);
  } catch (error) {
    showAuthMessage(userMessage(error));
  } finally {
    loginSubmit.disabled = false;
  }
});

logoutBtn.addEventListener("click", async () => {
  await clearSession(chrome.storage.local);
  renderAuth(false);
  showAuthMessage("Disconnesso.", false);
});

function updateBadge(url) {
  if (url && url.startsWith("http")) {
    statusBadge.textContent = " Configurato";
    statusBadge.style.backgroundColor = "#28a745";
    statusBadge.style.color = "white";
  } else {
    statusBadge.textContent = " Non configurato";
    statusBadge.style.backgroundColor = "#dc3545";
    statusBadge.style.color = "white";
  }
}

// Carica lo stato
chrome.storage.sync.get("webhookUrl", (data) => {
  const url = data.webhookUrl;
  if (url) webhookInput.value = url;
  updateBadge(url);
});

chrome.storage.local.get("ollamaApiKey", (data) => {
  if (data.ollamaApiKey) {
    ollamaApiKeyInput.value = data.ollamaApiKey;
  }
});

saveOllamaKeyBtn.addEventListener("click", () => {
  const ollamaApiKey = ollamaApiKeyInput.value.trim();
  if (!ollamaApiKey) {
    alert("Inserisci una Ollama API key valida.");
    return;
  }

  chrome.storage.local.set({ ollamaApiKey }, () => {
    saveOllamaKeyBtn.textContent = "Salvata!";
    setTimeout(() => (saveOllamaKeyBtn.textContent = "Salva API key"), 1000);
  });
});

// Salvataggio
saveBtn.addEventListener("click", () => {
  const url = webhookInput.value.trim();
  if (!url.startsWith("http")) {
    alert("Inserisci un URL valido.");
    return;
  }
  chrome.storage.sync.set({ webhookUrl: url }, () => {
    updateBadge(url);
    saveBtn.textContent = "Salvato!";
    setTimeout(() => (saveBtn.textContent = "Salva"), 1000);
  });
});

// Invio
sendBtn.addEventListener("click", () => {
  chrome.storage.sync.get("webhookUrl", (data) => {
    const webhookUrl = data.webhookUrl;
    if (!webhookUrl) {
      alert("Configura prima il Webhook URL.");
      return;
    }

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs[0];
      const payload = {
        title: tab.title,
        url: tab.url
      };

      fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      })
        .then((res) => {
          if (res.status === 200) {
            chrome.notifications.create({
              type: "basic",
              iconUrl: "icon.png",
              title: "Link inviato",
              message:
                "Titolo e URL sono stati inviati al webhook correttamente."
            });
          } else {
            alert("Errore nell'invio: codice " + res.status);
          }
        })
        .catch((err) => {
          console.error("Errore:", err);
          alert("Errore nella richiesta: " + err.message);
        });
    });
  });
});

directBtn.addEventListener("click", async () => {
  directBtn.disabled = true;
  directBtn.textContent = "Analisi e salvataggio...";

  try {
    // Prima di analizzare: senza sessione valida non si spende tempo né chiamate AI.
    const session = await readSession(chrome.storage.local);
    if (!session) {
      renderAuth(false);
      throw new AppError(
        "not_connected",
        "Collega il tuo account AI Tool Deck (o riaccedi se la sessione è scaduta)."
      );
    }

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url || !/^https?:\/\//i.test(tab.url)) {
      throw new Error("Apri una normale pagina web prima di usare la modalità diretta.");
    }

    const [{ result: pageContext } = {}] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const metaContent = (selector) =>
          document.querySelector(selector)?.content?.trim() || "";

        return {
          meta: {
            description: metaContent('meta[name="description"]'),
            keywords: metaContent('meta[name="keywords"]'),
            ogDescription: metaContent('meta[property="og:description"]'),
            ogTitle: metaContent('meta[property="og:title"]'),
            siteName: metaContent('meta[property="og:site_name"]')
          }
        };
      }
    });

    const { ollamaApiKey } = await chrome.storage.local.get("ollamaApiKey");
    const record = await analyzeAndSavePage(
      {
        title: tab.title || tab.url,
        url: tab.url,
        meta: pageContext?.meta || {}
      },
      ollamaApiKey,
      session.token
    );

    chrome.notifications.create({
      type: "basic",
      iconUrl: "icon.png",
      title: "Tool salvato",
      message: `${record.name || tab.title || "La pagina"} è stato salvato in AI Tool Deck.`
    });
    window.close();
  } catch (error) {
    // Nel log solo il tipo di errore: niente messaggi grezzi, token o password.
    console.error("Errore modalità diretta:", error instanceof AppError ? error.code : "errore");
    if (await handleAuthFailure(error, chrome.storage.local)) {
      // 401 o nessuna sessione: token cancellato, si chiede un nuovo login (nessun ritentativo).
      renderAuth(false);
      showAuthMessage(userMessage(error));
    } else {
      alert(userMessage(error));
    }
  } finally {
    directBtn.disabled = false;
    directBtn.textContent = "Analizza e salva su AI Tool Deck";
  }
});
