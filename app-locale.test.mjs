// Prova contro l'app locale del ramo eulab/proteggi-route (EUL-1858).
// Si esegue tramite `scripts/prova-app-locale.mjs`, che avvia PocketBase usa e getta e l'app con
// valori finti e imposta le variabili LOCAL_*. Senza quelle variabili le prove sono saltate,
// così `node --test` resta verde senza rete né servizi.
import assert from "node:assert/strict";
import test from "node:test";

import {
  AppError,
  DIRECT_MODE_CONFIG,
  analyzeAndSavePage,
  loginToApp,
  normalizeToolPayload,
  saveToApp
} from "./direct-mode.mjs";

const env = process.env;
const skip = env.LOCAL_APP_URL ? false : "serve l'app locale (scripts/prova-app-locale.mjs)";
const config = { ...DIRECT_MODE_CONFIG, appUrl: env.LOCAL_APP_URL };
const limitedConfig = { ...DIRECT_MODE_CONFIG, appUrl: env.LOCAL_APP_LIMITED_URL };
const EXT_ORIGIN = `chrome-extension://${env.LOCAL_EXT_ID}`;
const unique = `https://prova-${Date.now()}.example/tool`;

const page = { title: "Prova locale", url: unique, meta: {} };
const modelPayload = {
  brand: "ProvaBrand",
  category: "Automazione",
  link: unique,
  name: "Prova locale EUL-1858",
  source: "x",
  summary: {
    apiAvailable: false,
    category: "Automazione",
    concepts: ["prova"],
    derivedLink: unique,
    name: "Prova locale EUL-1858",
    normalizedName: "Prova locale EUL-1858",
    summary: "Tool di prova scritto dall'estensione contro l'app locale.",
    tags: ["prova"],
    useCases: ["verifica"]
  }
};

const pbTools = async (filter) => {
  const r = await fetch(
    `${env.LOCAL_PB_URL}/api/collections/tools_ai/records?perPage=50&filter=${encodeURIComponent(filter)}`
  );
  return (await r.json()).items;
};

test("app locale: password errata → messaggio di credenziali, nessun token", { skip }, async () => {
  await assert.rejects(
    () => loginToApp(env.LOCAL_USER_EMAIL, "sbagliata-di-prova", fetch, config),
    (error) => error instanceof AppError && error.code === "invalid_credentials"
  );
});

test("app locale: login → token ≤ 8 h → POST /api/tools con Bearer → record su PocketBase", { skip }, async () => {
  const session = await loginToApp(env.LOCAL_USER_EMAIL, env.LOCAL_USER_PASSWORD, fetch, config);
  assert.deepEqual(Object.keys(session).sort(), ["expiresAt", "token"]);
  const ms = Date.parse(session.expiresAt) - Date.now();
  assert.ok(ms > 0 && ms <= 8 * 3600_000 + 60_000, `scadenza ${ms} ms`);

  const record = await saveToApp(normalizeToolPayload(modelPayload, page), session.token, fetch, config);
  assert.equal(record.collectionName, "tools_ai");
  const rows = await pbTools(`link = "${unique}"`);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].source, "chrome-extension");
  assert.equal(rows[0].name, modelPayload.name);
});

test("app locale: analyzeAndSavePage con Ollama finto e app vera", { skip }, async () => {
  const link = `${unique}?flusso=1`;
  const session = await loginToApp(env.LOCAL_USER_EMAIL, env.LOCAL_USER_PASSWORD, fetch, config);
  let chats = 0;
  const router = async (url, options) => {
    if (url.startsWith(config.appUrl)) return fetch(url, options); // app vera
    if (url.includes("web_search")) {
      return Response.json({ results: [{ title: "t", url: "https://e.example", content: "c" }] });
    }
    chats += 1;
    return Response.json({
      message:
        chats === 1
          ? { role: "assistant", content: "", tool_calls: [{ function: { name: "web_search", arguments: { query: "q" } } }] }
          : { role: "assistant", content: JSON.stringify({ ...modelPayload, link, summary: { ...modelPayload.summary, derivedLink: link } }) }
    });
  };
  const record = await analyzeAndSavePage({ ...page, url: link }, "ollama-finta", session.token, router, config);
  assert.equal(record.link, link);
  assert.equal((await pbTools(`link = "${link}"`)).length, 1);
});

test("app locale: POST senza Bearer → 401 e nulla scritto; token non valido → 'expired'", { skip }, async () => {
  const link = `${unique}?anonimo=1`;
  const anon = await fetch(`${config.appUrl}/api/tools`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "anonimo", link })
  });
  assert.equal(anon.status, 401);
  assert.equal((await pbTools(`link = "${link}"`)).length, 0);

  await assert.rejects(
    () => saveToApp(normalizeToolPayload(modelPayload, page), "token-non-valido", fetch, config),
    (error) => error instanceof AppError && error.code === "expired"
  );
});

test("app locale: la scrittura anonima diretta su PocketBase è rifiutata", { skip }, async () => {
  const r = await fetch(`${env.LOCAL_PB_URL}/api/collections/tools_ai/records`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "diretto-anonimo", link: `${unique}?diretto=1`, source: "chrome-extension" })
  });
  assert.ok([400, 401, 403, 404].includes(r.status), `stato ${r.status}`);
  assert.equal((await pbTools(`link = "${unique}?diretto=1"`)).length, 0);
});

test("app locale: utente cancellato → il suo token vale 401 → 'expired'", { skip }, async () => {
  const session = await loginToApp(env.LOCAL_USER_EMAIL, env.LOCAL_USER_PASSWORD, fetch, config);
  const su = (
    await (
      await fetch(`${env.LOCAL_PB_URL}/api/collections/_superusers/auth-with-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identity: env.LOCAL_SU_EMAIL, password: env.LOCAL_SU_PASSWORD })
      })
    ).json()
  ).token;
  const list = await (
    await fetch(
      `${env.LOCAL_PB_URL}/api/collections/app_users/records?filter=${encodeURIComponent(`email = "${env.LOCAL_USER_EMAIL}"`)}`,
      { headers: { authorization: su } }
    )
  ).json();
  const del = await fetch(`${env.LOCAL_PB_URL}/api/collections/app_users/records/${list.items[0].id}`, {
    method: "DELETE",
    headers: { authorization: su }
  });
  assert.equal(del.status, 204);

  await assert.rejects(
    () => saveToApp(normalizeToolPayload(modelPayload, { url: `${unique}?cancellato=1` }), session.token, fetch, config),
    (error) => error instanceof AppError && error.code === "expired"
  );
  assert.equal((await pbTools(`link = "${unique}?cancellato=1"`)).length, 0);
});

test("app locale: CORS solo per l'ID dell'estensione (preflight)", { skip }, async () => {
  const preflight = (origin) =>
    fetch(`${config.appUrl}/api/tools`, {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type"
      }
    });
  const ok = await preflight(EXT_ORIGIN);
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get("access-control-allow-origin"), EXT_ORIGIN);
  const other = await preflight("chrome-extension://" + "z".repeat(32));
  assert.equal(other.headers.get("access-control-allow-origin"), null);
});

test("app locale: troppi tentativi di login → 429 → messaggio dedicato (istanza con limite 3)", { skip }, async () => {
  let last;
  for (let i = 0; i < 6 && !last; i += 1) {
    await loginToApp("nessuno@example.invalid", "sbagliata-di-prova", fetch, limitedConfig).catch((error) => {
      if (error.code === "rate_limited") last = error;
      else assert.equal(error.code, "invalid_credentials");
    });
  }
  assert.ok(last, "429 atteso entro 6 tentativi");
  assert.match(last.message, /Troppi tentativi di accesso: riprova tra/);
});
