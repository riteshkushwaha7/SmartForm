const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const saved = { profile: { first_name: "Ada", projects: "Compiler" } };
const listeners = [];
let mockFetch = () => { throw Error("Unexpected network request"); };
const chrome = {
  storage: {
    local: {
      async get(defaults) { return { ...defaults, ...saved }; },
      async set(values) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        Object.assign(saved, values);
      },
    },
  },
  runtime: { onMessage: { addListener(listener) { listeners.push(listener); } } },
};
vm.runInNewContext(
  fs.readFileSync(path.join(__dirname, "../extension/background.js"), "utf8"),
  { chrome, fetch: (...args) => mockFetch(...args), setTimeout },
);
function message(payload) {
  return new Promise((resolve) => {
    for (const listener of listeners) listener(payload, {}, resolve);
  });
}
(async () => {
  const results = await Promise.all([
    message({ type: "saveProfile", profile: { email: "ada@example.com" } }),
    message({ type: "saveProfile", profile: { projects: "Compiler, browser" } }),
  ]);
  assert.ok(results.every((result) => result.ok));
  assert.deepEqual(JSON.parse(JSON.stringify(saved.profile)), {
    first_name: "Ada",
    email: "ada@example.com",
    projects: "Compiler, browser",
  });
  const data = await message({ type: "getData" });
  assert.equal(data.settings.model, "openrouter/free");
  saved.settings = { provider: "openrouter", model: "nvidia/nemotron-3-super-120b-a12b:free", apiKey: "test-key" };
  const migrated = await message({ type: "getData" });
  assert.equal(migrated.settings.model, "openrouter/free");
  assert.equal(saved.settings.model, "openrouter/free");
  saved.settings = { provider: "openrouter", model: "google/gemma-4-26b-a4b-it:free", apiKey: "test-key" };
  let calls = 0;
  mockFetch = async (_, options) => {
    calls++;
    const body = JSON.parse(options.body);
    assert.equal(body.max_tokens, 1200);
    return calls === 1
      ? { ok: false, status: 429, json: async () => ({ error: { code: 429 } }) }
      : { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "OK" } }] }) };
  };
  const rateLimitResult = await message({ type: "generate", question: "Name?", pageContext: "Test form" });
  assert.equal(rateLimitResult.data.answer, "OK");
  assert.equal(calls, 2);
  calls = 0;
  mockFetch = async () => {
    calls++;
    return calls === 1
      ? { ok: false, status: 404, json: async () => ({ error: { code: 404 } }) }
      : { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "OK" } }] }) };
  };
  const unavailableResult = await message({ type: "generate", question: "Name?", pageContext: "Test form" });
  assert.equal(unavailableResult.data.answer, "OK");
  assert.equal(calls, 2);
  calls = 0;
  mockFetch = async () => {
    calls++;
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: calls === 1 ? "" : "OK" } }] }) };
  };
  const emptyResult = await message({ type: "generate", question: "Name?", pageContext: "Test form" });
  assert.equal(emptyResult.data.answer, "OK");
  assert.equal(calls, 2);
  console.log("Profile, model migration, 404, 429, and empty-response fallbacks passed.");
})().catch((error) => { console.error(error); process.exitCode = 1; });
