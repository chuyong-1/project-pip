// Code checks: run `npm run lint`. Catches undefined names (e.g. after moving code between modules) and dead code.
import globals from "globals";

export default [
  { ignores: ["node_modules/**", ".venv/**", "data/**", ".wwebjs_auth/**", ".wwebjs_cache/**", "tools/*.cjs", ".nightcrew/**"] },
  {
    files: ["src/**/*.js", "src/**/*.mjs", "test/**/*.js", "test/**/*.mjs", "tools/**/*.mjs"],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: "module",
      globals: { ...globals.node, ...globals.browser }, // browser: code that runs inside WhatsApp Web via page.evaluate
    },
    rules: {
      "no-undef": "error",
      "no-unused-vars": ["warn", { args: "none", caughtErrors: "none" }],
      "no-unreachable": "error",
      "no-dupe-keys": "error",
      "no-redeclare": "error",
      "no-const-assign": "error",
    },
  },
];
