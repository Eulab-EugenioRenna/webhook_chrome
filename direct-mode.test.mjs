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

  const record = await analyzeAndSavePage(page, "ollama-test-key", fetchMock);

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
  assert.equal(
    calls[4].url,
    "https://pocketbase.eulab.cloud/api/collections/tools_ai/records"
  );
  const savedPayload = JSON.parse(calls[4].options.body);
  assert.equal(savedPayload.link, page.url);
  assert.equal(savedPayload.summary.summary, modelPayload.summary.summary);
});
