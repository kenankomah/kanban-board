import { on } from "events";
import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        mainPurple: "#635fc7",
        mainPurpleHover: "#aba4ff",
        pageBackground: "#f4f7fd",
        greyText: "#828fa3",
        lightBlue: "#e4ebfa",
        modalButton: "rgba(99, 95, 199, 0.1)",
        modalButtonHover: "rgba(99, 95, 199, 0.25)",
        placeholder: "#afbccd",
      },
      backgroundImage: {
        logo: "url('/assets/logo-dark.svg')",
        "logo-mobile": "url('/assets/logo-mobile.svg')",
        chevron: "url('/assets/icon-chevron-down.svg')",
        ellipsis: "url('/assets/icon-vertical-ellipsis.svg')",
        check: "url('/assets/icon-check.svg')",
      },
      fontSize: {
        "modal-header": "1.25rem",
        "medium-text": "0.8125rem",
      },
    },
    screens: {
      mobile: "375px",
      tablet: "768px",
      laptop: "1024px",
      desktop: "1440px",
    },
  },
  plugins: [],
};
export default config;
