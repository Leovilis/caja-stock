"use client";

import { useMemo } from "react";
import { useQuery } from "./useQuery";
import { supabase } from "@/lib/supabase";
import { diasParaVencer, pendienteCompra, type Compra } from "@/lib/types";

/** Días de anticipación con que se avisa que vence una factura de proveedor */
export const AVISO_PAGOS_DIAS = 7;

/** Facturas de proveedores a cuenta corriente que todavía deben algo, con las vencidas y las que vencen en los próximos 7 días */
export function useDeudasProveedores(enabled = true) {
  const { data, cargando } = useQuery<Compra>(() => supabase.from("compras").select("*").eq("medio", "cuenta_corriente"), ["compras"], "", enabled);
  return useMemo(() => {
    const pendientes = data
      .filter((c) => pendienteCompra(c) > 0)
      .sort((a, b) => (a.vence ?? "9999").localeCompare(b.vence ?? "9999") || a.fecha.localeCompare(b.fecha));
    const vencidas = pendientes.filter((c) => c.vence && diasParaVencer(c.vence) < 0);
    const porVencer = pendientes.filter((c) => c.vence && diasParaVencer(c.vence) >= 0 && diasParaVencer(c.vence) <= AVISO_PAGOS_DIAS);
    const suma = (l: Compra[]) => Math.round(l.reduce((a, c) => a + pendienteCompra(c), 0) * 100) / 100;
    return { pendientes, vencidas, porVencer, montoVencido: suma(vencidas), montoPorVencer: suma(porVencer), alertas: vencidas.length + porVencer.length, cargando };
  }, [data, cargando]);
}

/** Texto corto del vencimiento: "vencida hace 3 días", "vence hoy", "vence en 5 días" */
export function textoVence(vence: string | null): { texto: string; tono: "red" | "amber" | "slate" } | null {
  if (!vence) return null;
  const d = diasParaVencer(vence);
  if (d < 0) return { texto: d === -1 ? "venció ayer" : `venció hace ${-d} días`, tono: "red" };
  if (d === 0) return { texto: "vence hoy", tono: "red" };
  if (d <= AVISO_PAGOS_DIAS) return { texto: d === 1 ? "vence mañana" : `vence en ${d} días`, tono: "amber" };
  return { texto: `vence en ${d} días`, tono: "slate" };
}
