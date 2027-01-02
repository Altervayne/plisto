import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "node_modules/**",
      "src-tauri/**",
      ".atlas/**",
      ".claude/**",
      "plugin-kit/**",
      "tools/**",
      "scripts/**",
      "spikes/**",
      "examples/**",
      "public/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx,js,mjs}"],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
    },
  },
  // Baseline: style-grade rules at warn so the gate is "no new problems".
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
      "no-useless-escape": "warn",
      "prefer-const": "warn",
      "no-empty": "warn",
      "no-irregular-whitespace": "warn",
      "@typescript-eslint/triple-slash-reference": "warn",
    },
  },
  // False positives: renderHook wrappers and probe helpers are not hooks, however they are named.
  {
    files: ["**/*.test.{ts,tsx}", "src/dev/**"],
    rules: { "react-hooks/rules-of-hooks": "off" },
  },
  {
    files: ["vite.config.ts", "vite.vis.config.ts", "eslint.config.js"],
    languageOptions: { globals: { ...globals.node } },
  },
  // Scoped size guards for decomposed folders (code.md section 2). Exempt a file
  // with an `eslint-disable max-lines -- reason` comment, never by raising the cap.
  {
    files: [
      "src/components/rating/**/*.{ts,tsx}",
      "src/lib/ratings/**/*.ts",
      "src/components/organize/**/*.{ts,tsx}",
      "src/components/splice/picker/**/*.{ts,tsx}",
      "src/state/trackEditor/**/*.ts",
      "src/components/albumTwins/**/*.{ts,tsx}",
      "src/components/fileWrites/stamp/**/*.{ts,tsx}",
      "src/components/home/items/**/*.{ts,tsx}",
      "src/components/home/pinned/**/*.{ts,tsx}",
      "src/components/home/picker/**/*.{ts,tsx}",
      "src/components/home/spin/**/*.{ts,tsx}",
      "src/components/home/spotlight/**/*.{ts,tsx}",
      "src/components/lyrics/editor/tuner/**/*.{ts,tsx}",
      "src/components/collection/browse/linger/**/*.{ts,tsx}",
      "src/components/year/**/*.{ts,tsx}",
      "src/components/collection/browse/sleeve/**/*.{ts,tsx}",
      "src/components/collection/browse/needle/**/*.{ts,tsx}",
      "src/components/player/windDown/**/*.{ts,tsx}",
      "src/components/gallery/**/*.{ts,tsx}",
      "src/state/gallery/**/*.ts",
      "src/state/genres/**/*.ts",
      "src/components/settings/genres/**/*.{ts,tsx}",
    ],
    rules: {
      "max-lines": ["error", { max: 300, skipBlankLines: true, skipComments: true }],
    },
  },
);
