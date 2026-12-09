import type { Config } from "tailwindcss";

// Paleta "góndola": la estructura (menú, títulos, textos) en petróleo, las acciones en el
// amarillo de las cenefas de precio y la plata que entra en verde. `slate` se redefine con un
// gris verdoso para que todas las pantallas tomen el tono sin tocar cada una.
// (Los nombres `noche` y `brand` quedaron de la paleta anterior: noche = petróleo, brand = cenefa.)
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-plex)", "system-ui", "sans-serif"],
      },
      colors: {
        // grises verdosos (góndola)
        slate: {
          50: "#F3F6F5",
          100: "#E9EEEC",
          200: "#D6DFDC",
          300: "#B6C4C0",
          400: "#83958F",
          500: "#5A6C67",
          600: "#43544F",
          700: "#30403C",
          800: "#1D2C2A",
          900: "#12221F",
          950: "#0A1816",
        },
        // petróleo: menú y estructura
        noche: { 700: "#245159", 800: "#18414A", 900: "#10343C", 950: "#0B2A30" },
        // cenefa: el amarillo de las etiquetas de precio, para las acciones
        brand: {
          50: "#FEF8E7",
          100: "#FCEDC0",
          200: "#F9DD8A",
          300: "#F6CB55",
          500: "#F2B632",
          600: "#1E5560",
          700: "#12221F",
          800: "#5C3F00",
        },
        info: { 600: "#2B5C86", 700: "#214A6E" },
      },
      boxShadow: {
        card: "0 1px 0 rgba(14,30,58,.04), 0 1px 3px rgba(14,30,58,.06)",
        pop: "0 24px 48px -12px rgba(8,20,40,.35)",
      },
    },
  },
  plugins: [],
};
export default config;
