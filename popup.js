const webhookInput = document.getElementById("webhook");
const saveBtn = document.getElementById("save");
const sendBtn = document.getElementById("send");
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
