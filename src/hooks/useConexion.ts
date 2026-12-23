"use client";

import { useEffect, useState } from "react";
import { EVENTO_COLA, ventasPendientes, type VentaPendiente } from "@/lib/offline";

/** ¿Hay internet? + ventas sin conexión que faltan subir (de este comercio) */
export function useConexion(comercioId?: string | null) {
  const [enLinea, setEnLinea] = useState(true);
  const [pendientes, setPendientes] = useState<VentaPendiente[]>([]);

  useEffect(() => {
    const act = () => setEnLinea(navigator.onLine);
    act();
    window.addEventListener("online", act);
    window.addEventListener("offline", act);
    return () => {
      window.removeEventListener("online", act);
      window.removeEventListener("offline", act);
    };
  }, []);

  useEffect(() => {
    if (!comercioId) return;
    const leer = () => ventasPendientes(comercioId).then(setPendientes);
    leer();
    window.addEventListener(EVENTO_COLA, leer);
    return () => window.removeEventListener(EVENTO_COLA, leer);
  }, [comercioId]);

  return { enLinea, pendientes };
}
