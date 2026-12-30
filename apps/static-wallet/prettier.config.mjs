import { parsers } from "prettier/plugins/typescript";
import ts from "typescript";
import { functionSpacing } from "../prettier-function-spacing.mjs";

export default {
  printWidth: 100,
  overrides: [
    { files: "src/lib/**/*.ts", options: { plugins: [functionSpacing(ts, parsers.typescript)] } },
  ],
};
