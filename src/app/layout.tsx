import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Toaster } from "react-hot-toast";
import { AppProvider } from "@/context/AppContext";
import { RecuperarClave } from "@/components/RecuperarClave";
import "./globals.css";

// Tipografía de la aplicación: sobria, con números parejos para importes
const plex = localFont({
  src: [
    { path: "./fuentes/ibm-plex-sans-latin-400-normal.woff2", weight: "400" },
    { path: "./fuentes/ibm-plex-sans-latin-500-normal.woff2", weight: "500" },
    { path: "./fuentes/ibm-plex-sans-latin-600-normal.woff2", weight: "600" },
    { path: "./fuentes/ibm-plex-sans-latin-700-normal.woff2", weight: "700" },
  ],
  variable: "--font-plex",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Mostrador — caja y stock para tu negocio",
  description: "Caja y stock para tu negocio",
  manifest: "/manifest.webmanifest",
  // La aplicación (app.mikiosko.com.ar) no se indexa; la página de presentación lo pisa con index: true
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#07132A", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-AR" className={plex.variable}>
      <body>
        <AppProvider>
          {children}
          <RecuperarClave />
          <Toaster position="top-right" toastOptions={{ duration: 3000 }} />
        </AppProvider>
      </body>
    </html>
  );
}
