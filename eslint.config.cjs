/** @fileoverview Regras para scripts próprios da extensão, ferramentas e testes. */
/** @param {string} names Nomes separados por espaço. @returns {object} Globais somente para leitura. */
const readonly = (names) => Object.fromEntries(names.split(" ").map((name) => [name, "readonly"]));

/** @type {import("eslint").Rule.RuleModule} Exige documentação das declarações de funções próprias. */
const documentedFunctions = {
  meta: {
    type: "suggestion",
    schema: [],
    messages: {
      missing: "Documente {{name}} com JSDoc.",
      parameter: "Documente o parâmetro {{name}} com @param."
    }
  },
  create(context) {
    return {
      FunctionDeclaration(node) {
        const comment = context.sourceCode
          .getCommentsBefore(node.parent.type === "ExportNamedDeclaration" ? node.parent : node)
          .at(-1);
        if (comment?.type !== "Block" || !comment.value.startsWith("*") || !comment.value.slice(1).trim()) {
          context.report({ node, messageId: "missing", data: { name: node.id.name } });
          return;
        }
        const tags = new Set(
          Array.from(comment.value.matchAll(/@param\s+\{(?:[^{}]|\{[^{}]*\})*\}\s+\[?([\w$]+)/g), (m) => m[1])
        );
        for (const param of node.params) {
          const name = param.name ?? param.left?.name ?? param.argument?.name;
          if (name && !tags.has(name))
            context.report({ node: param, messageId: "parameter", data: { name } });
        }
      }
    };
  }
};

module.exports = [
  {
    files: ["src/**/*.js", "scripts/*.cjs"],
    plugins: { rift: { rules: { "documented-functions": documentedFunctions } } },
    rules: { "rift/documented-functions": "error" }
  },
  {
    files: ["src/**/*.js"],
    languageOptions: {
      globals: readonly(
        "window localStorage chrome crypto document AbortSignal indexedDB location IDBKeyRange Image setTimeout TextEncoder TextDecoder MutationObserver importScripts URL clearTimeout console Request Option browser setInterval clearInterval confirm XMLHttpRequest fetch navigator AbortController"
      )
    }
  },
  {
    files: ["**/*.cjs"],
    languageOptions: {
      globals: readonly(
        "Response AbortSignal __dirname structuredClone module setTimeout TextEncoder TextDecoder URL DOMException queueMicrotask clearTimeout Event require console EventTarget setImmediate process Blob"
      )
    }
  },
  { ignores: ["src/vendor/**", "dist/**"] },
  {
    files: ["src/**/*.js", "scripts/*.cjs", "tests/*.cjs", "eslint.config.cjs"],
    languageOptions: { sourceType: "script" },
    rules: {
      "no-unused-vars": [
        "error",
        { args: "all", argsIgnorePattern: "^_", caughtErrors: "all", reportUsedIgnorePattern: true }
      ],
      "no-undef": "error",
      "no-const-assign": "error",
      "no-dupe-args": "error",
      "no-dupe-else-if": "error",
      "no-duplicate-case": "error",
      "no-fallthrough": "error",
      "no-self-assign": "error",
      "no-unsafe-finally": "error",
      "no-unsafe-optional-chaining": "error",
      "no-promise-executor-return": "error",
      "no-async-promise-executor": "error",
      "no-unreachable-loop": "error",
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
  },
  { files: ["src/**/*.js"], languageOptions: { sourceType: "module" } }
];
