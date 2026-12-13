import js from "@eslint/js";
import globals from "globals";
import tseslintPlugin from "@typescript-eslint/eslint-plugin";
import tseslintParser from "@typescript-eslint/parser";

const code = ["**/*.{js,mjs,cjs,ts,tsx}"];

export default [
  {
    ignores: ["dist/", "dist-electron/", "dist-test/", "release/", "renderer/", "package-lock.json"],
  },
  { ...js.configs.recommended, files: code },

  {
    files: code,
    languageOptions: {
      parser: tseslintParser,
      parserOptions: {
        ecmaVersion: "latest",
        sourceType: "module",
      },
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    plugins: {
      "@typescript-eslint": tseslintPlugin,
    },
    rules: {
      ...tseslintPlugin.configs.recommended.rules,
    },
  },
  {
    // TypeScript resolves names itself; plain JS still needs the rule.
    files: ["**/*.{ts,tsx}"],
    rules: { "no-undef": "off" },
  },
];
