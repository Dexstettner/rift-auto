#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const files = [
  ...fs
    .readdirSync(path.join(root, "src"), { recursive: true })
    .filter((file) => file.endsWith(".js"))
    .map((file) => path.join(root, "src", file)),
  ...fs
    .readdirSync(__dirname)
    .filter((file) => file.endsWith(".cjs"))
    .map((file) => path.join(__dirname, file))
].sort();

let failed = false;
for (const file of files) {
  const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  if (result.status !== 0) {
    failed = true;
    console.error(`ERRO ${path.relative(root, file)}`);
    if (result.stderr) process.stderr.write(result.stderr);
    if (result.stdout) process.stdout.write(result.stdout);
  } else {
    console.log(`OK   ${path.relative(root, file)}`);
  }
}

if (failed) {
  console.error("\nVerificação de sintaxe falhou.");
  process.exitCode = 1;
} else {
  console.log(`\nSintaxe válida em ${files.length} arquivo(s) JavaScript.`);
}
