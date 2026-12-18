// Sessione dell'account AI Tool Deck. In chrome.storage.local resta SOLO
// `{ token, expiresAt }`: la password non viene mai salvata (si chiede nel popup,
// si invia al login e si scarta). Nessuna funzione qui scrive nei log.
import { AppError } from "./direct-mode.mjs";

export const SESSION_KEY = "appSession";
const SKEW_MS = 30_000; // si considera scaduto un po' prima, per non fallire a metà salvataggio

export function isSessionValid(session, now = Date.now()) {
  if (!session || typeof session !== "object") return false;
  if (typeof session.token !== "string" || !session.token) return false;
  const expires = Date.parse(session.expiresAt);
  return Number.isFinite(expires) && expires - SKEW_MS > now;
}

export async function writeSession(area, session) {
  if (!isSessionValid(session)) {
    throw new Error("Sessione non valida.");
  }
  // copia esplicita: nessun altro campo (né password) finisce nello storage
  await area.set({
    [SESSION_KEY]: { token: session.token, expiresAt: session.expiresAt }
  });
}

export async function clearSession(area) {
  await area.remove(SESSION_KEY);
}

/** Restituisce la sessione valida o `null`; se è scaduta o malformata la cancella. */
export async function readSession(area, now = Date.now()) {
  const stored = (await area.get(SESSION_KEY))?.[SESSION_KEY];
  if (stored === undefined) return null;
  if (isSessionValid(stored, now)) {
    return { token: stored.token, expiresAt: stored.expiresAt };
  }
  await clearSession(area);
  return null;
}

/**
 * Dopo un errore di salvataggio: su 401 (`expired`) cancella il token. Restituisce
 * `true` se il popup deve chiedere di nuovo il login (sessione scaduta o assente).
 * Non ritenta nulla: il ritentativo lo decide l'utente dopo il nuovo login.
 */
export async function handleAuthFailure(error, area) {
  if (!(error instanceof AppError)) return false;
  if (error.code === "expired") {
    await clearSession(area);
    return true;
  }
  return error.code === "not_connected";
}
