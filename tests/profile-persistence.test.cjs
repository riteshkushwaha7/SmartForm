const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const saved = { profile: { first_name: "Ada", projects: "Compiler" } };
const listeners = [];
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
  { chrome, fetch: () => { throw Error("Unexpected network request"); }, setTimeout },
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
  assert.equal(data.settings.model, "nvidia/nemotron-3-super-120b-a12b:free");
  console.log("Profile updates and default model passed.");
})().catch((error) => { console.error(error); process.exitCode = 1; });
