import assert from "node:assert/strict";
import test from "node:test";

import {
  analyzeAndSavePage,
  buildOllamaRequest,
  normalizeToolPayload
} from "./direct-mode.mjs";

const page = {
  title: "Example AI — automazione intelligente",
  url: "https://example.com/product",
  description: "Una piattaforma di automazione AI.",
  text: "Example AI aiuta i team a creare workflow e agenti per il supporto clienti."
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

test("buildOllamaRequest usa il modello cloud richiesto e non abilita lo streaming", () => {
  const request = buildOllamaRequest(page);

  assert.equal(request.model, "gemma4:31b-cloud");
  assert.equal(request.stream, false);
  assert.equal(request.format.type, "object");
  assert.match(request.messages[1].content, /https:\/\/example\.com\/product/);
  assert.match(request.messages[1].content, /creare workflow e agenti/);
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

test("analyzeAndSavePage invia prima a Ollama e poi alla collection tools_ai", async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    if (url.includes("ollama")) {
      return new Response(
        JSON.stringify({ message: { content: JSON.stringify(modelPayload) } }),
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

  const record = await analyzeAndSavePage(page, fetchMock);

  assert.equal(record.id, "record-id");
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "https://ollama.eulab.cloud/api/chat");
  assert.equal(
    calls[1].url,
    "https://pocketbase.eulab.cloud/api/collections/tools_ai/records"
  );
  assert.equal(JSON.parse(calls[1].options.body).link, page.url);
});
