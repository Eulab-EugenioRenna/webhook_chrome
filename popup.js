import { analyzeAndSavePage } from "./direct-mode.mjs";

const webhookInput = document.getElementById("webhook");
const saveBtn = document.getElementById("save");
const sendBtn = document.getElementById("send");
const directBtn = document.getElementById("send-direct");
const statusBadge = document.getElementById("status");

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
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url || !/^https?:\/\//i.test(tab.url)) {
      throw new Error("Apri una normale pagina web prima di usare PocketBase.");
    }

    const [{ result: pageContext } = {}] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const description =
          document.querySelector('meta[name="description"]')?.content ||
          document.querySelector('meta[property="og:description"]')?.content ||
          "";
        const text = (document.body?.innerText || "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 12000);

        return { description: description.trim(), text };
      }
    });

    const record = await analyzeAndSavePage({
      title: tab.title || tab.url,
      url: tab.url,
      description: pageContext?.description || "",
      text: pageContext?.text || ""
    });

    chrome.notifications.create({
      type: "basic",
      iconUrl: "icon.png",
      title: "Tool salvato",
      message: `${record.name || tab.title || "La pagina"} è stato salvato in PocketBase.`
    });
    window.close();
  } catch (error) {
    console.error("Errore modalità PocketBase:", error);
    alert(error instanceof Error ? error.message : "Errore durante il salvataggio.");
  } finally {
    directBtn.disabled = false;
    directBtn.textContent = "Analizza e salva su PocketBase";
  }
});
