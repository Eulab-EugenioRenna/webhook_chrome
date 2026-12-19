// Prova dell'estensione contro l'app LOCALE del ramo eulab/proteggi-route (EUL-1858).
//
// Uso:  APP_DIR=<checkout con build di eulab/proteggi-route> PB_BIN=<pocketbase v0.40.6> \
//         node scripts/prova-app-locale.mjs
//
// Tutto locale e usa e getta: PocketBase in cartella temporanea su 127.0.0.1, utenti, password e
// segreto di sessione FINTI generati a caso a ogni run (mai stampati), ID estensione finto in
// EXTENSION_ORIGINS. Nessun contatto con la produzione. Poi lancia app-locale.test.mjs.
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

const APP_DIR = process.env.APP_DIR && resolve(process.env.APP_DIR);
const PB_BIN = process.env.PB_BIN;
if (!APP_DIR || !existsSync(join(APP_DIR, ".next/BUILD_ID"))) {
  console.error("Imposta APP_DIR a un checkout di eulab/proteggi-route già costruito (npm run build).");
  process.exit(2);
}
if (!PB_BIN || !existsSync(PB_BIN)) {
  console.error("Imposta PB_BIN al binario pocketbase v0.40.6.");
  process.exit(2);
}
console.log(`PocketBase: ${spawnSync(PB_BIN, ["--version"], { encoding: "utf8" }).stdout.trim()}`);

const freePort = () =>
  new Promise((res, rej) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => res(port));
    });
    s.on("error", rej);
  });
const rnd = () => randomBytes(18).toString("base64url");

const PB_PORT = await freePort();
const APP_PORT = await freePort();
const LIMITED_PORT = await freePort();
const PB = `http://127.0.0.1:${PB_PORT}`;
const WORK = mkdtempSync(join(tmpdir(), "pb-eul1858-"));
const DIR = join(WORK, "pb_data");
const MIG = join(WORK, "pb_migrations");
mkdirSync(MIG);
for (const f of [
  "1797562345_snapshot_tools_ai.js",
  "1797562346_scout_auth.js",
  "1797562347_app_users.js",
  "1797562349_tools_ai_write_rules_scout.js"
]) {
  copyFileSync(join(APP_DIR, "pb_migrations", f), join(MIG, f));
}

const SU = { email: "admin@example.invalid", pass: rnd() };
const SCOUT = { email: "scout@example.invalid", pass: rnd() };
const USER = { email: "estensione@example.invalid", pass: rnd() };
const SESSION_SECRET = randomBytes(36).toString("base64url");
const EXT_ID = "abcdefghijklmnop".repeat(2);

const procs = [];
const pbCli = (args) =>
  spawnSync(PB_BIN, [...args, `--dir=${DIR}`, `--migrationsDir=${MIG}`], { encoding: "utf8" });
const pbApi = async (path, method = "GET", body, token) => {
  const r = await fetch(`${PB}${path}`, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: r.status, json: await r.json().catch(() => null) };
};
const waitFor = async (url) => {
  for (let i = 0; i < 120; i++) {
    try {
      await fetch(url);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error(`${url} non risponde`);
};
const startApp = (port, extraEnv) => {
  const child = spawn("npx", ["next", "start", "-p", String(port), "-H", "127.0.0.1"], {
    cwd: APP_DIR,
    env: {
      ...process.env,
      POCKETBASE_URL: PB,
      POCKETBASE_SCOUT_EMAIL: SCOUT.email,
      POCKETBASE_SCOUT_PASSWORD: SCOUT.pass,
      APP_AUTH_REQUIRED: "true",
      APP_SESSION_SECRET: SESSION_SECRET,
      WRITE_RATE_LIMIT_SESSION: "1000",
      WRITE_RATE_LIMIT_IP: "1000",
      GEMINI_API_KEY: "",
      GOOGLE_GENAI_API_KEY: "",
      ...extraEnv
    },
    stdio: "ignore"
  });
  procs.push(child);
};

let exitCode = 1;
try {
  const up = pbCli(["migrate", "up"]);
  if (up.status !== 0) throw new Error("migrate up fallita");
  if (pbCli(["superuser", "upsert", SU.email, SU.pass]).status !== 0) throw new Error("superuser");
  const pb = spawn(PB_BIN, ["serve", `--http=127.0.0.1:${PB_PORT}`, `--dir=${DIR}`, `--migrationsDir=${MIG}`, "--automigrate=false"], { stdio: "ignore" });
  procs.push(pb);
  await waitFor(`${PB}/api/health`);
  const su = (await pbApi("/api/collections/_superusers/auth-with-password", "POST", { identity: SU.email, password: SU.pass })).json.token;
  for (const [col, u] of [["scout", SCOUT], ["app_users", USER]]) {
    const r = await pbApi(`/api/collections/${col}/records`, "POST", { email: u.email, password: u.pass, passwordConfirm: u.pass, emailVisibility: false }, su);
    if (r.status !== 200) throw new Error(`crea ${col}: ${r.status}`);
  }
  startApp(APP_PORT, { EXTENSION_ORIGINS: `chrome-extension://${EXT_ID}`, LOGIN_RATE_LIMIT_IP: "100" });
  startApp(LIMITED_PORT, { EXTENSION_ORIGINS: `chrome-extension://${EXT_ID}`, LOGIN_RATE_LIMIT_IP: "3" });
  await Promise.all([`http://127.0.0.1:${APP_PORT}`, `http://127.0.0.1:${LIMITED_PORT}`].map((b) => waitFor(`${b}/api/auth/session`)));

  const test = spawnSync(
    process.execPath,
    ["--test", "--test-concurrency=1", fileURLToPath(new URL("../app-locale.test.mjs", import.meta.url))],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        LOCAL_APP_URL: `http://127.0.0.1:${APP_PORT}`,
        LOCAL_APP_LIMITED_URL: `http://127.0.0.1:${LIMITED_PORT}`,
        LOCAL_PB_URL: PB,
        LOCAL_EXT_ID: EXT_ID,
        LOCAL_USER_EMAIL: USER.email,
        LOCAL_USER_PASSWORD: USER.pass,
        LOCAL_SU_EMAIL: SU.email,
        LOCAL_SU_PASSWORD: SU.pass
      }
    }
  );
  exitCode = test.status ?? 1;
} finally {
  for (const p of procs) p.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 500));
  rmSync(WORK, { recursive: true, force: true });
}
process.exit(exitCode);
