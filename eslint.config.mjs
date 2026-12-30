import next from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";
export default [
  {
    ignores: ["api/**", "mcp/**"],
  },
  ...next,
  ...typescript,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": "error",
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
];
