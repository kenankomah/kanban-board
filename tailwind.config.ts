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
        pageBackground: "#f2f2f2",
        greyText: "#828fa3",
      },
      backgroundImage: {
        logo: "url('/assets/logo-dark.svg')",
        "logo-mobile": "url('/assets/logo-mobile.svg')",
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
