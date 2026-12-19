import assert from "node:assert/strict";
import test from "node:test";

import { AppError } from "./direct-mode.mjs";
import {
  SESSION_KEY,
  clearSession,
  handleAuthFailure,
  isSessionValid,
  readSession,
  writeSession
} from "./session.mjs";

// chrome.storage.local finto, con la stessa interfaccia a promesse
function fakeArea(initial = {}) {
  const data = { ...initial };
  return {
    data,
    async get(key) {
      return key in data ? { [key]: data[key] } : {};
    },
    async set(values) {
      Object.assign(data, structuredClone(values));
    },
    async remove(key) {
      delete data[key];
    }
  };
}

const inHours = (h) => new Date(Date.now() + h * 3600_000).toISOString();

test("writeSession salva solo { token, expiresAt }: nessuna password nello storage", async () => {
  const area = fakeArea();
  const expiresAt = inHours(8);
  await writeSession(area, {
    token: "tok",
    expiresAt,
    password: "password-di-prova",
    email: "a@example.invalid"
  });

  assert.deepEqual(Object.keys(area.data), [SESSION_KEY]);
  assert.deepEqual(area.data[SESSION_KEY], { token: "tok", expiresAt });
  assert.ok(!JSON.stringify(area.data).includes("password-di-prova"));
  assert.deepEqual(await readSession(area), { token: "tok", expiresAt });
});

test("readSession: sessione scaduta o malformata viene cancellata e vale 'da collegare'", async () => {
  for (const stored of [
    { token: "tok", expiresAt: inHours(-1) },
    { token: "tok", expiresAt: new Date(Date.now() + 10_000).toISOString() }, // dentro il margine
    { token: "", expiresAt: inHours(1) },
    { token: "tok", expiresAt: "boh" },
    "stringa"
  ]) {
    const area = fakeArea({ [SESSION_KEY]: stored });
    assert.equal(await readSession(area), null);
    assert.ok(!(SESSION_KEY in area.data), "token scaduto cancellato");
  }
  assert.equal(await readSession(fakeArea()), null);
});

test("writeSession rifiuta una sessione già scaduta; clearSession (Esci) cancella il token", async () => {
  const area = fakeArea();
  await assert.rejects(() => writeSession(area, { token: "tok", expiresAt: inHours(-1) }));
  assert.deepEqual(area.data, {});

  await writeSession(area, { token: "tok", expiresAt: inHours(2) });
  await clearSession(area);
  assert.deepEqual(area.data, {});
  assert.equal(isSessionValid({ token: "tok", expiresAt: inHours(2) }), true);
});

test("handleAuthFailure: 401 (expired) cancella il token e chiede di nuovo il login; altri errori no", async () => {
  const area = fakeArea();
  await writeSession(area, { token: "tok", expiresAt: inHours(2) });

  assert.equal(await handleAuthFailure(new AppError("rate_limited", "x"), area), false);
  assert.equal(await handleAuthFailure(new AppError("unavailable", "x"), area), false);
  assert.equal(await handleAuthFailure(new Error("boh"), area), false);
  assert.ok(SESSION_KEY in area.data, "il token resta se l'errore non è di autenticazione");

  assert.equal(await handleAuthFailure(new AppError("expired", "x"), area), true);
  assert.ok(!(SESSION_KEY in area.data), "401: token cancellato");
  assert.equal(await handleAuthFailure(new AppError("not_connected", "x"), area), true);
});
