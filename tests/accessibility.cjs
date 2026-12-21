/** @fileoverview Auditoria WCAG automatizada da build, sem carregar recursos remotos. */
const { chromium } = require("playwright");
const { simulate } = require("./visual.cjs");
const fs = require("node:fs");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const manifest = require("../dist/extension/manifest.json");
const out = resolve(__dirname, "../dist/visual");
const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
/** @param {object} page Aba de teste. @param {string} id Caso auditado.
 * @returns {Promise<object>} Falhas e verificações pendentes para análise humana. */
async function audit(page, id) {
  const report = await page.evaluate(async (tags) => {
    const results = await globalThis.axe.run(globalThis.document, {
      runOnly: { type: "tag", values: tags },
      resultTypes: ["violations", "incomplete"]
    });
    const compact = (list) =>
      list.map(({ id, impact, help, helpUrl, nodes }) => ({
        id,
        impact,
        help,
        helpUrl,
        nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary }))
      }));
    return {
      axe: results.testEngine.version,
      passed: results.passes.length,
      violations: compact(results.violations),
      incomplete: compact(results.incomplete)
    };
  }, tags);
  console.log(
    id,
    report.violations.map((v) => v.id),
    report.incomplete.length,
    "regras para revisão"
  );
  if (report.violations.length)
    await page.screenshot({ path: resolve(out, "axe-" + id + ".png"), fullPage: true });
  return { id, ...report };
}
/** Executa inspeções do popup e das abas em dois tamanhos, com os detalhes expandidos. */
async function run() {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.RIFT_CHROMIUM_PATH || undefined });
  const reports = [],
    errors = [];
  try {
    for (const width of [1440, 360, 302]) {
      const popup = width === 302;
      const page = await browser.newPage({
        viewport: { width, height: popup ? 330 : 900 },
        locale: "pt-BR",
        reducedMotion: "reduce"
      });
      page.setDefaultTimeout(5000);
      page.on("pageerror", (e) => errors.push(e.message));
      await page.route(/^https?:/, (r) => r.abort());
      await page.addInitScript(simulate, { manifest, scale: 110 });
      await page.goto(
        pathToFileURL(resolve(__dirname, "../dist/extension", popup ? "popup.html" : "settings.html")).href
      );
      await page.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
      await page.waitForSelector(popup ? "#master:enabled" : "#power:enabled");
      await page.evaluate(() => globalThis.document.fonts.ready);
      if (popup) reports.push(await audit(page, "popup"));
      else {
        const tabs = await page.locator("main section").evaluateAll((list) => list.map((s) => s.id));
        if (tabs.length !== 14) throw Error("Conferir catálogo de abas.");
        for (const tab of tabs) {
          await page.evaluate((id) => {
            globalThis.location.hash = id;
          }, tab);
          await page.waitForSelector("#" + tab + ":not([hidden]) h2");
          await page.locator("#" + tab + " details").evaluateAll((nodes) =>
            nodes.forEach((node) => {
              node.open = true;
            })
          );
          if (tab === "debug" && manifest.version_name?.includes("-beta."))
            await page.waitForSelector("#acceptCopy:enabled");
          await page.evaluate(
            () =>
              new Promise((done) => {
                globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(() => done(true)));
              })
          );
          reports.push(await audit(page, width + "-" + tab));
        }
      }
      await page.close();
    }
  } finally {
    fs.writeFileSync(
      resolve(out, "acessibilidade.json"),
      JSON.stringify(
        { version: manifest.version_name, browser: browser.version(), tags, errors, reports },
        null,
        2
      )
    );
    await browser.close();
  }
  if (errors.length || reports.some((r) => !r.passed || r.violations.length))
    throw Error("Confira dist/visual/acessibilidade.json");
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
