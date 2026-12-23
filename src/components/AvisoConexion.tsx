"use client";

import { useCallback, useEffect, useState } from "react";
import { CloudOff, RefreshCw, AlertTriangle } from "lucide-react";
import { useConexion } from "@/hooks/useConexion";
import { sincronizarPendientes } from "@/lib/offline";

/** Franja que avisa cuando no hay internet y sube sola las ventas guardadas sin conexión */
export function AvisoConexion({ comercioId }: { comercioId: string }) {
  const { enLinea, pendientes } = useConexion(comercioId);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const n = pendientes.length;

  const sincronizar = useCallback(async () => {
    if (!navigator.onLine) return;
    setSubiendo(true);
    try {
      const r = await sincronizarPendientes(comercioId);
      setError(r.error ?? null);
    } finally {
      setSubiendo(false);
    }
  }, [comercioId]);

  useEffect(() => {
    sincronizar();
    window.addEventListener("online", sincronizar);
    const t = setInterval(sincronizar, 30_000);
    return () => {
      window.removeEventListener("online", sincronizar);
      clearInterval(t);
    };
  }, [sincronizar]);

  // vuelve a intentar apenas aparece una venta nueva en la cola (por si internet "volvió" sin avisar)
  useEffect(() => {
    if (n && enLinea && !subiendo && !error) sincronizar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n]);

  const ventas = `${n} venta${n === 1 ? "" : "s"}`;
  if (!enLinea)
    return (
      <div className="flex items-center gap-2 bg-amber-500 px-4 py-2 text-sm font-medium text-amber-950">
        <CloudOff size={16} className="shrink-0" />
        <span>
          Sin conexión — podés seguir vendiendo.
          {n > 0 && ` ${ventas} guardada${n === 1 ? "" : "s"} en esta compu, se suben solas cuando vuelva internet.`}
        </span>
      </div>
    );
  if (!n) return null;
  if (error)
    return (
      <div className="flex flex-wrap items-center gap-2 bg-red-600 px-4 py-2 text-sm text-white">
        <AlertTriangle size={16} className="shrink-0" />
        <span>
          No se pudo subir {n === 1 ? "una venta hecha" : `${ventas} hechas`} sin conexión: {error}
        </span>
        <button className="ml-auto rounded bg-white/20 px-2 py-0.5 font-medium hover:bg-white/30" onClick={sincronizar} disabled={subiendo}>
          Reintentar
        </button>
      </div>
    );
  return (
    <div className="flex items-center gap-2 bg-sky-600 px-4 py-2 text-sm text-white">
      <RefreshCw size={16} className={`shrink-0 ${subiendo ? "animate-spin" : ""}`} />
      <span>Subiendo {ventas} hecha{n === 1 ? "" : "s"} sin conexión…</span>
    </div>
  );
}

/** Instala el service worker que guarda la app para usarla sin internet (sólo en producción) */
export function RegistrarSW() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    const precargar = () => {
      const urls = performance
        .getEntriesByType("resource")
        .map((r) => r.name)
        .filter((u) => u.startsWith(location.origin + "/_next/static/"));
      navigator.serviceWorker.ready.then((reg) =>
        reg.active?.postMessage({ tipo: "precache", urls: [...urls, "/pos", location.pathname] })
      );
    };
    navigator.serviceWorker
      .register("/sw.js")
      .then(() => setTimeout(precargar, 3000))
      .catch(() => {});
  }, []);
  return null;
}
