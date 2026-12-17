/** @fileoverview Regras para scripts próprios da extensão, ferramentas e testes. */
module.exports = [
  { ignores: ["fflate.js", "dist/**"] },
  {
    files: ["*.js", "scripts/*.cjs", "tests/*.cjs", "eslint.config.cjs"],
    languageOptions: { sourceType: "script" },
    rules: {
      "no-unused-vars": ["error", { args: "after-used", argsIgnorePattern: "^_", caughtErrors: "none" }],
      "no-unreachable": "error",
      "no-dupe-keys": "error",
      "no-redeclare": "error",
      "no-unused-expressions": "error",
      "no-constant-condition": "error",
      "no-useless-return": "error",
      "no-useless-catch": "error",
      "prefer-const": "error",
      eqeqeq: ["error", "always", { null: "ignore" }]
    }
  }
];
