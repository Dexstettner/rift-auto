/** @fileoverview Mede o mesmo conjunto explícito de fontes verificado pelo checkJs. */
const { spawnSync } = require("node:child_process");
const { existsSync } = require("node:fs");
const { resolve } = require("node:path");
const { include } = require("../tsconfig.check.json");
const root = resolve(__dirname, "..");
if (
  !include.length ||
  include.some((file) => !/^src\/[\w/-]+\.js$/.test(file) || !existsSync(resolve(root, file)))
)
  throw new Error("A cobertura requer caminhos explícitos e existentes em tsconfig.check.json.");
console.log("Cobertura dos módulos com checkJs estrito ·", include.length, "arquivos");
const result = spawnSync(
  process.execPath,
  [
    "--test",
    "--experimental-test-coverage",
    "--test-coverage-include-all",
    ...include.map((file) => "--test-coverage-include=" + file),
    "--test-coverage-lines=95",
    "--test-coverage-branches=85",
    "--test-coverage-functions=95",
    "tests/*.test.cjs"
  ],
  { cwd: root, stdio: "inherit" }
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
