/** @fileoverview Geometria e estabilidade visual da interface compilada em Chromium. */
const { chromium } = require("playwright");
const { pathToFileURL } = require("node:url");
const { resolve } = require("node:path");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const root = resolve(__dirname, "../dist/extension");
const variant = process.env.RIFT_VISUAL_VARIANT || "";
assert.ok(/^[a-z]*$/.test(variant));
const output = resolve(__dirname, "../dist/visual", variant);
const manifest = require("../dist/extension/manifest.json");
const url = (name) => pathToFileURL(resolve(root, name + ".html")).href;
const matrix = [
  [1440, 900, 90],
  [1440, 900, 100],
  [1440, 900, 110],
  [1440, 900, 125],
  [1440, 900, 130],
  [1366, 768, 100, 1.1],
  [1366, 768, 100, 1.25],
  [768, 900, 110],
  [360, 800, 100],
  [360, 900, 110],
  [360, 800, 130]
];
/** @param {object} config Preferências em memória. Nenhuma conexão externa. */
function simulate({ manifest, scale, profiles }) {
  const db = { settingsScale: scale, masterEnabled: true, riftEnergy: { mode: "long" } };
  if (profiles) db.riftProfiles = profiles;
  const event = { addListener() {}, removeListener() {} };
  const area = {
    get: async (keys) => {
      if (!keys) return { ...db };
      if (typeof keys === "string") keys = [keys];
      if (Array.isArray(keys)) return Object.fromEntries(keys.filter((k) => k in db).map((k) => [k, db[k]]));
      return Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, k in db ? db[k] : v]));
    },
    set: async (values) => Object.assign(db, values)
  };
  globalThis.browser = {
    storage: { local: area, session: { get: async () => ({}), set: async () => {} }, onChanged: event },
    runtime: {
      getManifest: () => manifest,
      getURL: (s) => s,
      onMessage: event,
      sendMessage: async (msg) => ({ ok: !Object.hasOwn(msg.patch ?? {}, "settingsScale") })
    },
    tabs: { query: async () => [], onActivated: event, onUpdated: event, onRemoved: event },
    permissions: { contains: async () => false, request: async () => false },
    alarms: { get: async () => null, create() {}, clear() {} }
  };
}

/** @returns {object} Quatro perfis locais com o esquema da extensão compilada. */
function sampleProfiles() {
  const sandbox = { crypto: globalThis.crypto, structuredClone };
  sandbox.window = sandbox;
  for (const file of ["constants", "helpers-core", "profiles"])
    require("node:vm").runInNewContext(fs.readFileSync(resolve(root, file + ".js"), "utf8"), sandbox);
  const p = sandbox.RiftProfiles,
    state = p.snapshot({});
  state.book.items = ["Forja até Imortal", "Aprimorar equipados", "Alquimia máxima", "Somente gemas"].map(
    (name, i) => ({
      name,
      cls: "",
      settings: state.settings,
      id: globalThis.crypto.randomUUID(),
      locked: i === 3
    })
  );
  return p.identify(state).book;
}
/** @returns {object} Coordenadas em CSS px após a navegação. */
function measure() {
  const d = globalThis.document;
  const rect = (selector) => d.querySelector(selector).getBoundingClientRect();
  const heading = rect("main section:not([hidden]) h2");
  const cards = Array.from(d.querySelectorAll("main section:not([hidden]) > .card")).filter(
    (el) => el.getClientRects().length
  );
  const cardShift = Math.max(
    0,
    ...cards.map((el) => Math.abs(el.getBoundingClientRect().left - heading.left))
  );
  return {
    cardShift,
    title: heading.left,
    main: rect("main h1").left,
    header: rect("header").left,
    bar: rect("#gameBar").left,
    width: rect("main").width,
    overflow: Math.max(0, d.documentElement.scrollWidth - d.documentElement.clientWidth),
    scale: Number(globalThis.getComputedStyle(d.body).zoom)
  };
}
/** @param {object} browser Chromium compartilhado. @param {number[]} config Dimensões, escala interna e DPI equivalente.
 * @param {object[]} report Evidências de cada tela. */
async function check(browser, [width, height, scale, dpi = 1], report) {
  const popup = width === 302;
  const viewport = { width: Math.round(width / dpi), height: Math.round(height / dpi) };
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: dpi,
    reducedMotion: "reduce",
    locale: "pt-BR"
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(5000);
  await context.route(/^https?:/, (route) => route.abort());
  const profiles = sampleProfiles();
  await context.addInitScript(simulate, { manifest, scale, profiles });
  const tag = width + "-" + scale + "-" + dpi;
  let current = "inicio";
  try {
    await page.goto(url(popup ? "popup" : "settings"));
    await page.evaluate(() => globalThis.document.fonts.ready);
    if (popup) {
      await page.waitForSelector("#master:enabled");
      const bounds = await page.locator("#settings").boundingBox();
      assert.ok(
        bounds && bounds.x >= 0 && bounds.x + bounds.width <= width && bounds.y + bounds.height <= height
      );
      assert.ok(
        await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth)
      );
      await page.screenshot({ path: resolve(output, "popup.png") });
      assert.deepEqual(errors, []);
      report.push({ tag, section: "popup", bounds });
      return;
    }
    await page.waitForFunction(
      (value) => globalThis.document.querySelector("#settingsScaleValue").textContent === value + "%",
      scale
    );
    if (viewport.width === 360) {
      await page.evaluate(() => globalThis.document.fonts.ready);
      await page.waitForLoadState("load");
      await page.evaluate(
        () =>
          new Promise((done) => {
            globalThis.requestAnimationFrame(() => done(true));
          })
      );
      assert.equal(await page.evaluate(() => globalThis.scrollY), 0, "Salto inicial da navegação");
      const debugStar = page.getByRole("button", { name: "Favorito · Debug e diagnóstico", exact: true });
      await debugStar.evaluate((node) => node.scrollIntoView({ block: "start" }));
      const visible = await debugStar.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        const header = globalThis.document.querySelector("header").getBoundingClientRect();
        return Math.min(rect.bottom, globalThis.innerHeight) - Math.max(header.bottom, rect.top);
      });
      assert.ok(visible >= 24, "Área de clique da estrela de Debug coberta pelo cabeçalho: " + visible);
      await page.evaluate(() => globalThis.scrollTo(0, 0));
    }
    const ids = await page.locator("#menuGroups a").evaluateAll((links) => links.map((a) => a.hash.slice(1)));
    const sections = await page.locator("main section").evaluateAll((list) => list.map((s) => s.id));
    assert.equal(ids.length, 14);
    assert.deepEqual(ids.toSorted(), sections.toSorted());
    const sizes = await page
      .locator("#menuToggle,#settingQuery,#showShortcuts")
      .evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().height));
    assert.equal(sizes.length, 3);
    assert.ok(sizes[0] > 0 && sizes.every((h) => Math.abs(h - sizes[0]) < 1), "Altura dos botões da busca");
    const group = page.locator("#menuGroups .groupToggle").first();
    await group.press("Enter");
    assert.equal(await group.getAttribute("aria-expanded"), "false");
    await group.press("Space");
    assert.equal(await group.getAttribute("aria-expanded"), "true");
    let origin, brand;
    for (const id of ids) {
      current = id;
      await page.evaluate((key) => {
        globalThis.location.hash = key;
      }, id);
      await page.waitForSelector("#" + id + ":not([hidden]) h2");
      assert.equal(await page.locator("main section:visible").count(), 1);
      assert.equal(await page.locator('#menuGroups a[aria-current="page"]').getAttribute("href"), "#" + id);
      await page.locator("#skipToPanel").focus();
      await page.keyboard.press("Enter");
      assert.ok(await page.locator("#" + id + " h2:focus").count(), "Foco perdido");
      await page.evaluate(() => globalThis.scrollTo(0, 0));
      if (id === "perfis") {
        const more = page.locator(".modelMore");
        await more.first().waitFor();
        assert.equal(await more.count(), 4);
        assert.equal(await page.locator(".modelExtra:visible").count(), 0);
        await more.last().press("Enter");
        assert.equal(await page.locator(".modelExtra:visible .modelDelete").count(), 0);
        await more.first().press("Enter");
        assert.equal(await page.locator(".modelExtra:visible").count(), 1);
        assert.equal(await page.locator(".modelExtra:visible .modelDelete").count(), 1);
        assert.ok((await page.evaluate(measure)).overflow <= 1);
        await more.first().press("Escape");
        assert.equal(await page.locator(".modelExtra:visible").count(), 0);
        assert.ok(await more.first().evaluate((el) => el === globalThis.document.activeElement));
        await page.evaluate(() => globalThis.scrollTo(0, 0));
      }
      if (id === "energia") {
        const cells = page.locator("#rescuePanel > .adaptiveGrid .stockCheck");
        const heights = await cells.evaluateAll((nodes) =>
          nodes.map((n) => n.getBoundingClientRect().height)
        );
        assert.equal(heights.length, 8);
        assert.ok(Math.max(...heights) - Math.min(...heights) < 1, "Alturas da recuperação");
        assert.equal(await page.locator('[data-repair="reload"]').count(), 0);
      }
      if (id === "inventario") {
        const gap = await page
          .locator("#workshop")
          .evaluate(
            (el) => el.getBoundingClientRect().top - el.previousElementSibling.getBoundingClientRect().bottom
          );
        assert.ok(gap > 8, "Espaço antes do inventário manual: " + gap);
      }
      const wrong = await page.locator('input[type="checkbox"]:visible').evaluateAll((nodes) =>
        nodes
          .filter((n) => {
            const css = globalThis.getComputedStyle(n);
            const card = n.closest(".check-pill")?.getBoundingClientRect();
            const control = n.getBoundingClientRect();
            if (card && (control.left < card.left - 1 || control.right > card.right + 1)) return true;
            return (
              n.role !== "switch" ||
              Math.abs(parseFloat(css.width) - 40) > 0.1 ||
              Math.abs(parseFloat(css.height) - 23) > 0.1
            );
          })
          .map((n) => n.id || n.outerHTML)
      );
      assert.deepEqual(wrong, []);
      const m = await page.evaluate(measure);
      report.push({ tag, section: id, ...m });
      origin ??= m;
      assert.ok(Math.abs(m.scale - scale / 100) < 0.001, "Escala ignorada");
      assert.ok(m.cardShift <= 1, "Cartão fora do eixo em " + m.cardShift + "px");
      assert.ok(Math.abs(m.bar - m.main) <= 1, "Barra e conteúdo desalinhados");
      assert.ok(m.overflow <= 1, "Excesso horizontal de " + m.overflow + "px");
      assert.ok(Math.abs(m.title - m.main) <= 1, "Título fora do eixo");
      for (const key of ["title", "main", "header", "bar", "width"])
        assert.ok(Math.abs(m[key] - origin[key]) <= 1, key + " mudou em " + (m[key] - origin[key]) + "px");
      if (width === 1440 && scale === 110) {
        const image = await page.locator(".brandBlock").screenshot({ animations: "disabled" });
        brand ??= image;
        assert.ok(brand.equals(image), "Marca ou status mudou entre abas");
        await page.screenshot({ path: resolve(output, id + ".png") });
      }
    }
    if (width === 1440 && scale === 110) {
      current = "rollback";
      await page.evaluate(() => {
        globalThis.location.hash = "visao";
      });
      const slider = page.locator("#settingsScaleRange");
      await slider.press("ArrowRight");
      await page.waitForSelector('#saveStatus[data-state="failed"]');
      assert.equal(await slider.inputValue(), "110");
      assert.equal(await page.locator("#settingsScaleValue").textContent(), "110%");
      assert.ok(Math.abs((await page.evaluate(measure)).scale - 1.1) < 0.001);
      await page.screenshot({ path: resolve(output, "rollback.png") });
    }
    assert.deepEqual(errors, []);
  } catch (error) {
    await page.screenshot({ path: resolve(output, "falha-" + tag + "-" + current + ".png") }).catch(() => {});
    throw Error(tag + " / " + current + " · " + error.message, { cause: error });
  } finally {
    await context.close();
  }
}
/** Executa a matriz sem dados do usuário e conserva resultados parciais se houver falha. */
async function run() {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.RIFT_CHROMIUM_PATH || undefined });
  const report = [],
    failures = [];
  try {
    for (const config of [...matrix, [302, 330, 100]]) {
      try {
        await check(browser, config, report);
      } catch (error) {
        failures.push(error.message);
        console.error(error.message);
      }
    }
  } finally {
    fs.writeFileSync(
      resolve(output, "resultados.json"),
      JSON.stringify(
        { version: manifest.version_name, browser: browser.version(), report, failures },
        null,
        2
      )
    );
    await browser.close();
  }
  assert.equal(failures.length, 0);
  console.log(report.length + " telas validadas · " + output);
}
module.exports = { simulate };
if (require.main === module)
  run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
