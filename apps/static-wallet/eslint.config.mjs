import { defineConfig } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypeScript from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  {
    files: ["**/*.{ts,tsx}"],
    extends: nextTypeScript,
    rules: { "@typescript-eslint/no-unused-vars": ["warn", { ignoreRestSiblings: true }] },
  },
  {
    rules: {
      "no-nested-ternary": "error",
      "no-else-return": ["error", { allowElseIf: false }],
    },
  },
  {
    files: ["**/*.tsx"],
    rules: {
      "max-lines-per-function": "error",
      "no-restricted-syntax": [
        "error",
        {
          selector:
            ":matches(JSXElement, JSXFragment) > JSXExpressionContainer > " +
            "CallExpression[callee.type='MemberExpression'][callee.property.name='map'] > " +
            ":matches(ArrowFunctionExpression, FunctionExpression).arguments[body.type='BlockStatement']:first-child",
          message: "Render one row from this map callback. Move row logic into a named component.",
        },
        {
          selector:
            'Program > :matches(ExportNamedDeclaration, ExportDefaultDeclaration)[declaration.type="FunctionDeclaration"] ~ ' +
            ':not(:matches(ExportNamedDeclaration, ExportDefaultDeclaration)[declaration.type="FunctionDeclaration"])',
          message: "Move this statement above the exported functions.",
        },
      ],
    },
  },
]);
