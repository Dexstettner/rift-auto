/** @fileoverview Retenção do painel compilado após 280 navegações locais em Chromium. */
const { chromium } = require("playwright");
const { simulate } = require("./visual.cjs");
const fs = require("node:fs");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const assert = require("node:assert/strict");
const manifest = require("../dist/extension/manifest.json");
/** Mede sempre no mesmo painel, após coleta de lixo, e salva as evidências antes das asserções. */
async function run() {
  const browser = await chromium.launch({ executablePath: process.env.RIFT_CHROMIUM_PATH || undefined });
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(5000);
    await page.route(/^https?:/, (route) => route.abort());
    await page.addInitScript(simulate, { manifest, scale: 110 });
    await page.goto(pathToFileURL(resolve(__dirname, "../dist/extension/settings.html")).href);
    await page.waitForSelector("#menuGroups a");
    const ids = await page.locator("#menuGroups a").evaluateAll((links) => links.map((a) => a.hash.slice(1)));
    assert.equal(ids.length, 14);
    const cdp = await page.context().newCDPSession(page);
    const samples = [];
    for (let cycle = 1; cycle <= 20; cycle++) {
      for (const id of ids) {
        await page.evaluate((key) => {
          globalThis.location.hash = key;
        }, id);
        await page.waitForSelector("#" + id + ":not([hidden]) h2");
      }
      if (cycle % 5 === 0) {
        await cdp.send("HeapProfiler.collectGarbage");
        const counters = await cdp.send("Memory.getDOMCounters");
        const { usedSize } = await cdp.send("Runtime.getHeapUsage");
        samples.push({ cycle, usedSize, ...counters });
      }
    }
    const out = resolve(__dirname, "../dist/visual");
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(
      resolve(out, "memory.json"),
      JSON.stringify({ browser: browser.version(), version: manifest.version_name, samples, errors }, null, 2)
    );
    console.table(samples);
    assert.deepEqual(errors, []);
    const first = samples[0],
      last = samples.at(-1);
    assert.ok(last.jsEventListeners <= first.jsEventListeners + 20, "Acúmulo de listeners");
    assert.ok(last.nodes <= first.nodes + 250, "Acúmulo de nós");
    assert.ok(last.usedSize <= first.usedSize + 4194304, "Crescimento do heap acima de 4 MiB");
  } finally {
    await browser.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
