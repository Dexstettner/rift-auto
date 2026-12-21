/** @fileoverview Executa a suíte visual em navegadores Chromium locais com perfis temporários. */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const targets = {
  chrome: "Google/Chrome/Application/chrome.exe",
  edge: "Microsoft/Edge/Application/msedge.exe",
  brave: "BraveSoftware/Brave-Browser/Application/brave.exe",
  vivaldi: "Vivaldi/Application/vivaldi.exe",
  opera: "Programs/Opera GX/opera.exe",
  chromium: null
};
const roots = ["LOCALAPPDATA", "ProgramFiles", "ProgramFiles(x86)"]
  .map((key) => process.env[key])
  .filter(Boolean);
const results = {};
const output = path.resolve(__dirname, "../dist/visual");
fs.mkdirSync(output, { recursive: true });
for (const [id, relative] of Object.entries(targets)) {
  const explicit = process.env["RIFT_" + id.toUpperCase() + "_PATH"];
  const exe =
    explicit ||
    (relative && roots.map((root) => path.join(root, relative)).find((file) => fs.existsSync(file)));
  if (!exe) {
    results[id] = "não localizado";
    continue;
  }
  const run = spawnSync(process.execPath, [path.resolve(__dirname, "../tests/visual.cjs")], {
    stdio: "inherit",
    env: { ...process.env, RIFT_CHROMIUM_PATH: exe, RIFT_VISUAL_VARIANT: id },
    timeout: 300000
  });
  results[id] = run.status === 0 ? "aprovado" : "falhou";
  if (run.error) console.error(run.error.message);
}
console.table(results);
fs.writeFileSync(path.join(output, "matriz.json"), JSON.stringify(results, null, 2));
if (Object.values(results).includes("falhou") || !Object.values(results).includes("aprovado"))
  process.exitCode = 1;
