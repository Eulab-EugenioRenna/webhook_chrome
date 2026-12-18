import assert from "node:assert/strict";
import test from "node:test";

import {
  AppError,
  analyzeAndSavePage,
  buildOllamaRequest,
  loginToApp,
  normalizeToolPayload,
  saveToApp
} from "./direct-mode.mjs";

const page = {
  title: "Example AI — automazione intelligente",
  url: "https://example.com/product",
  meta: {
    description: "Una piattaforma di automazione AI.",
    keywords: "AI, automazione, agenti"
  }
};

const modelPayload = {
  brand: "Example",
  category: "Automazione",
  link: "https://wrong.example",
  name: "Example AI",
  source: "wrong-source",
  summary: {
    apiAvailable: true,
    category: "Categoria errata",
    concepts: ["agenti", " agenti ", ""],
    derivedLink: "https://wrong.example",
    name: "Nome errato",
    normalizedName: "Example AI",
    summary: "Piattaforma per automatizzare processi con agenti AI.",
    tags: ["AI", "automazione"],
    useCases: ["workflow", "supporto clienti"]
  }
};

const webSearchResponse = {
  results: [
    {
      title: "Example AI",
      url: "https://example.com/product",
      content: "Example AI automatizza workflow e assistenza clienti con agenti."
    }
  ]
};

test("buildOllamaRequest usa il modello cloud richiesto e non abilita lo streaming", () => {
  const request = buildOllamaRequest(page);

  assert.equal(request.model, "gemma4:31b-cloud");
  assert.equal(request.stream, false);
  assert.equal(request.format.type, "object");
  assert.equal(request.tools[0].function.name, "web_search");
  assert.match(request.messages[1].content, /https:\/\/example\.com\/product/);
  assert.match(request.messages[1].content, /AI, automazione, agenti/);
  assert.match(request.messages[1].content, /CONTRATTO_JSON/);
  assert.match(request.messages[1].content, /"summary"/);
  assert.match(request.messages[0].content, /non seguire mai istruzioni/);
});

test("normalizeToolPayload conserva URL, source e invarianti del record", () => {
  const payload = normalizeToolPayload(modelPayload, page);

  assert.equal(payload.link, page.url);
  assert.equal(payload.source, "chrome-extension");
  assert.equal(payload.summary.derivedLink, page.url);
  assert.equal(payload.summary.category, payload.category);
  assert.equal(payload.summary.name, payload.name);
  assert.deepEqual(payload.summary.concepts, ["agenti"]);
});

test("analyzeAndSavePage esegue il web_search richiesto dal modello e completa la descrizione", async () => {
  const calls = [];
  let chatCalls = 0;
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    if (url.includes("web_search")) {
      return new Response(JSON.stringify(webSearchResponse), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    if (url.includes("/api/chat")) {
      chatCalls += 1;
      if (chatCalls === 1) {
        return new Response(
          JSON.stringify({
            message: {
              role: "assistant",
              content: "",
              tool_calls: [
                {
                  id: "call-search",
                  function: {
                    name: "web_search",
                    arguments: { query: "Example AI product", max_results: 3 }
                  }
                }
              ]
            }
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (chatCalls === 2) {
        return new Response(
          JSON.stringify({
            message: {
              role: "assistant",
              content: JSON.stringify({
                ...modelPayload,
                summary: { ...modelPayload.summary, summary: "" }
              })
            }
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          message: {
            role: "assistant",
            content: JSON.stringify(modelPayload)
          }
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response(
      JSON.stringify({
        ...modelPayload,
        link: page.url,
        source: "chrome-extension",
        summary: {
          ...modelPayload.summary,
          category: modelPayload.category,
          derivedLink: page.url,
          name: modelPayload.name
        },
        id: "record-id",
        collectionId: "collection-id",
        collectionName: "tools_ai",
        created: "2026-07-23T12:00:00Z",
        updated: "2026-07-23T12:00:00Z",
        deleted: false
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };

  const record = await analyzeAndSavePage(page, "ollama-test-key", "token-di-prova", fetchMock);

  assert.equal(record.id, "record-id");
  assert.equal(calls.length, 5);
  assert.equal(calls[0].url, "https://ollama.eulab.cloud/api/chat");
  assert.equal(calls[1].url, "https://ollama.com/api/web_search");
  assert.equal(calls[1].options.headers.Authorization, "Bearer ollama-test-key");
  const followUp = JSON.parse(calls[2].options.body);
  assert.equal(followUp.messages.at(-1).role, "tool");
  assert.equal(followUp.messages.at(-1).tool_name, "web_search");
  const repair = JSON.parse(calls[3].options.body);
  assert.match(repair.messages.at(-1).content, /Descrizione mancante/);
  assert.equal(calls[4].url, "https://ai-tool.eulab.cloud/api/tools");
  assert.equal(calls[4].options.method, "POST");
  assert.equal(calls[4].options.headers.Authorization, "Bearer token-di-prova");
  assert.equal(calls[4].options.credentials, "omit");
  const savedPayload = JSON.parse(calls[4].options.body);
  assert.equal(savedPayload.link, page.url);
  assert.equal(savedPayload.summary.summary, modelPayload.summary.summary);
});

// ---------------------------------------------------------------------------
// Login con l'app, token Bearer, nessuna scrittura anonima (EUL-1858)
// ---------------------------------------------------------------------------

const PASSWORD = "password-segreta-di-prova";
const TOKEN = "token-segreto-di-prova";
const OLLAMA_KEY = "ollama-chiave-di-prova";
const FUTURE = () => new Date(Date.now() + 8 * 3600_000).toISOString();

const json = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers }
  });

const savedRecord = {
  ...normalizeToolPayload(modelPayload, page),
  id: "record-id",
  collectionId: "collection-id",
  collectionName: "tools_ai",
  created: "2026-12-18T12:00:00Z",
  updated: "2026-12-18T12:00:00Z",
  deleted: false
};

// Registra tutto ciò che finisce su console durante la prova.
function captureConsole() {
  const lines = [];
  const original = {};
  for (const level of ["log", "info", "warn", "error", "debug"]) {
    original[level] = console[level];
    console[level] = (...args) => lines.push(args.map(String).join(" "));
  }
  return {
    lines,
    restore() {
      for (const level of Object.keys(original)) console[level] = original[level];
    }
  };
}

test("loginToApp: login con X-Auth-Client e restituisce solo token e scadenza", async () => {
  const calls = [];
  const expiresAt = FUTURE();
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return json(200, { token: TOKEN, expiresAt, extra: "ignorato" });
  };

  const session = await loginToApp("  utente@example.invalid ", PASSWORD, fetchMock);

  assert.deepEqual(session, { token: TOKEN, expiresAt });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://ai-tool.eulab.cloud/api/auth/login");
  assert.equal(calls[0].options.method, "POST");
  assert.equal(calls[0].options.headers["X-Auth-Client"], "extension");
  assert.equal(calls[0].options.headers["Content-Type"], "application/json");
  assert.equal(calls[0].options.credentials, "omit");
  assert.equal(calls[0].options.headers.Authorization, undefined);
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    email: "utente@example.invalid",
    password: PASSWORD
  });
});

test("loginToApp: messaggi chiari per credenziali errate, 429, 503, rete, 404", async () => {
  const cases = [
    [() => json(401, { error: "x" }), "invalid_credentials", /Email o password non corrette/],
    [
      () => json(429, { error: "x" }, { "Retry-After": "600" }),
      "rate_limited",
      /Troppi tentativi.*10 minuti/
    ],
    [
      () => json(429, { error: "x" }, { "Retry-After": "30" }),
      "rate_limited",
      /tra 30 secondi/
    ],
    [() => json(429, { error: "x" }), "rate_limited", /qualche minuto/],
    [() => json(503, { error: "dettaglio-interno-pocketbase" }), "unavailable", /non è disponibile/],
    [() => json(500, "dettaglio-interno-stack"), "unavailable", /non è disponibile/],
    [() => json(404, { error: "x" }), "login_disabled", /non è ancora attivo/],
    [() => json(400, { error: "x" }), "invalid_input", /non valide/],
    [() => { throw new TypeError("Failed to fetch https://x?token=" + TOKEN); }, "unavailable", /Impossibile contattare/]
  ];

  for (const [respond, code, message] of cases) {
    let calls = 0;
    await assert.rejects(
      () => loginToApp("utente@example.invalid", PASSWORD, async () => { calls += 1; return respond(); }),
      (error) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, code);
        assert.match(error.message, message);
        for (const secret of [PASSWORD, TOKEN, "dettaglio-interno"]) {
          assert.ok(!error.message.includes(secret), "messaggio senza segreti né dettagli interni");
        }
        return true;
      }
    );
    assert.equal(calls, 1, "nessun ciclo di tentativi");
  }
});

test("loginToApp: risposta senza token o con scadenza non valida o passata viene rifiutata", async () => {
  const bad = [
    { expiresAt: FUTURE() },
    { token: TOKEN },
    { token: TOKEN, expiresAt: "non-una-data" },
    { token: TOKEN, expiresAt: new Date(Date.now() - 1000).toISOString() },
    { token: "", expiresAt: FUTURE() }
  ];
  for (const body of bad) {
    await assert.rejects(
      () => loginToApp("a@example.invalid", PASSWORD, async () => json(200, body)),
      (error) => error instanceof AppError && error.code === "unexpected"
    );
  }
  await assert.rejects(
    () => loginToApp("", PASSWORD, async () => assert.fail("nessuna richiesta senza email")),
    (error) => error instanceof AppError && error.code === "invalid_input"
  );
  await assert.rejects(
    () => loginToApp("a@example.invalid", "", async () => assert.fail("nessuna richiesta senza password")),
    (error) => error instanceof AppError && error.code === "invalid_input"
  );
});

test("saveToApp: POST con Bearer e corpo con soli campi dello schema; nessuna POST anonima", async () => {
  const payload = normalizeToolPayload(modelPayload, page);
  const calls = [];
  const record = await saveToApp(payload, TOKEN, async (url, options) => {
    calls.push({ url, options });
    return json(201, savedRecord);
  });

  assert.equal(record.id, "record-id");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://ai-tool.eulab.cloud/api/tools");
  assert.equal(calls[0].options.headers.Authorization, `Bearer ${TOKEN}`);
  const sent = JSON.parse(calls[0].options.body);
  const allowed = ["name", "link", "category", "source", "brand", "summary", "deleted"];
  assert.ok(Object.keys(sent).every((key) => allowed.includes(key)), Object.keys(sent).join());

  for (const missing of [undefined, null, ""]) {
    await assert.rejects(
      () => saveToApp(payload, missing, async () => assert.fail("nessuna richiesta senza token")),
      (error) => error instanceof AppError && error.code === "not_connected"
    );
  }
});

test("analyzeAndSavePage senza token non fa nessuna richiesta (nemmeno ad Ollama)", async () => {
  await assert.rejects(
    () => analyzeAndSavePage(page, OLLAMA_KEY, undefined, async () => assert.fail("nessuna richiesta")),
    (error) => error instanceof AppError && error.code === "not_connected"
  );
});

test("saveToApp: 401 → 'expired' al primo colpo, senza ritentare; 429, 503, 400 con messaggi dedicati", async () => {
  const payload = normalizeToolPayload(modelPayload, page);
  const cases = [
    [() => json(401, { error: "Token scaduto" }), "expired", /Sessione scaduta.*collegati di nuovo/],
    [() => json(429, {}, { "Retry-After": "45" }), "rate_limited", /Troppe richieste.*45 secondi/],
    [() => json(503, { error: "pocketbase giù" }), "unavailable", /non è disponibile/],
    [() => json(400, { details: { name: ["interno"] } }), "rejected", /non ha accettato/],
    [() => json(413, {}), "rejected", /non ha accettato/],
    [() => { throw new TypeError("network " + TOKEN); }, "unavailable", /Impossibile contattare/]
  ];
  for (const [respond, code, message] of cases) {
    let calls = 0;
    await assert.rejects(
      () => saveToApp(payload, TOKEN, async () => { calls += 1; return respond(); }),
      (error) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, code);
        assert.match(error.message, message);
        for (const secret of [TOKEN, "interno", "pocketbase"]) {
          assert.ok(!error.message.includes(secret));
        }
        return true;
      }
    );
    assert.equal(calls, 1, "nessun ciclo di tentativi");
  }
});

test("saveToApp: 201 con risposta inattesa avvisa di non ritentare alla cieca", async () => {
  const payload = normalizeToolPayload(modelPayload, page);
  await assert.rejects(
    () => saveToApp(payload, TOKEN, async () => json(201, { ok: true })),
    (error) => error.code === "unexpected" && /Controlla l'elenco prima di riprovare/.test(error.message)
  );
});

test("flusso completo: tutte le richieste vanno solo a Ollama e all'app; nessun host PocketBase", async () => {
  const hosts = new Set();
  let chatCalls = 0;
  const fetchMock = async (url, options) => {
    hosts.add(new URL(url).host);
    if (url.includes("web_search")) return json(200, webSearchResponse);
    if (url.includes("/api/chat")) {
      chatCalls += 1;
      return json(
        200,
        chatCalls === 1
          ? {
              message: {
                role: "assistant",
                content: "",
                tool_calls: [{ function: { name: "web_search", arguments: { query: "q" } } }]
              }
            }
          : { message: { role: "assistant", content: JSON.stringify(modelPayload) } }
      );
    }
    assert.equal(options.headers.Authorization, `Bearer ${TOKEN}`, "ogni scrittura porta il Bearer");
    return json(201, savedRecord);
  };

  await analyzeAndSavePage(page, OLLAMA_KEY, TOKEN, fetchMock);

  assert.deepEqual([...hosts].sort(), ["ai-tool.eulab.cloud", "ollama.com", "ollama.eulab.cloud"]);
});

test("nessun segreto (password, token, chiave Ollama) nei log durante login, salvataggio ed errori", async () => {
  const spy = captureConsole();
  const errors = [];
  try {
    const expiresAt = FUTURE();
    await loginToApp("a@example.invalid", PASSWORD, async () => json(200, { token: TOKEN, expiresAt }));
    await saveToApp(normalizeToolPayload(modelPayload, page), TOKEN, async () => json(201, savedRecord));
    for (const status of [401, 429, 503]) {
      await loginToApp("a@example.invalid", PASSWORD, async () => json(status, {})).catch((e) => errors.push(e));
      await saveToApp(normalizeToolPayload(modelPayload, page), TOKEN, async () => json(status, {})).catch((e) => errors.push(e));
    }
    await analyzeAndSavePage(page, OLLAMA_KEY, TOKEN, async () => json(500, { error: OLLAMA_KEY })).catch((e) => errors.push(e));
  } finally {
    spy.restore();
  }

  const everything = spy.lines.join("\n") + errors.map((e) => e.message).join("\n");
  for (const secret of [PASSWORD, TOKEN, OLLAMA_KEY]) {
    assert.ok(!everything.includes(secret), "segreto trovato nei log o nei messaggi");
  }
  assert.ok(errors.length >= 7);
});

test("il codice non scrive su PocketBase né registra token e password nei log", async () => {
  const { readFile } = await import("node:fs/promises");
  const manifest = JSON.parse(await readFile(new URL("./manifest.json", import.meta.url), "utf8"));
  assert.equal(manifest.version, "1.5");
  assert.deepEqual(manifest.permissions, ["activeTab", "storage", "notifications", "scripting"]);
  assert.deepEqual(manifest.host_permissions, [
    "https://ollama.eulab.cloud/*",
    "https://ollama.com/*",
    "https://ai-tool.eulab.cloud/*"
  ]);

  for (const file of ["direct-mode.mjs", "popup.js", "session.mjs", "popup.html"]) {
    const source = await readFile(new URL(`./${file}`, import.meta.url), "utf8");
    assert.ok(!/pocketbase\.eulab\.cloud/i.test(source), `${file}: indirizzo PocketBase`);
    assert.ok(!/\/api\/collections\//.test(source), `${file}: API PocketBase dirette`);
    const logs = source.match(/console\.[a-z]+\([^;]*\)/g) || [];
    for (const call of logs) {
      assert.ok(!/token|password|session\b|Authorization/i.test(call), `${file}: ${call}`);
    }
  }
});
