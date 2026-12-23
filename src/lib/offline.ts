"use client";

/**
 * Ventas sin conexión.
 * - Guarda en la compu (IndexedDB) una copia de los productos y la cola de ventas hechas sin internet.
 * - Cuando vuelve la conexión, sube las ventas en orden con registrar_venta (p_id_local evita duplicados).
 */
import { supabase, errMsg } from "./supabase";
import type { Pago, Venta } from "./types";

/* ---------------- IndexedDB mínimo (clave → valor) ---------------- */
const DB = "mostrador-offline";
const STORE = "kv";
let dbP: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  if (!dbP)
    dbP = new Promise((ok, mal) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => mal(r.error);
    });
  return dbP;
}
export async function idbGet<T>(clave: string): Promise<T | undefined> {
  try {
    const d = await db();
    return await new Promise((ok, mal) => {
      const r = d.transaction(STORE).objectStore(STORE).get(clave);
      r.onsuccess = () => ok(r.result as T | undefined);
      r.onerror = () => mal(r.error);
    });
  } catch {
    return undefined;
  }
}
export async function idbSet(clave: string, valor: unknown): Promise<void> {
  try {
    const d = await db();
    await new Promise<void>((ok, mal) => {
      const tx = d.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(valor, clave);
      tx.oncomplete = () => ok();
      tx.onerror = () => mal(tx.error);
    });
  } catch {
    /* sin almacenamiento: no se puede trabajar sin conexión */
  }
}

/* ---------------- detección de "sin internet" ---------------- */
export function esErrorDeRed(e: unknown): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  const m = (e instanceof Error ? e.message : typeof e === "string" ? e : (e as { message?: string })?.message ?? "").toLowerCase();
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed|err_internet|err_network|timeout/.test(m);
}

/* ---------------- cola de ventas pendientes ---------------- */
export interface VentaPendiente {
  id_local: string;
  comercio_id: string;
  caja_id: string;
  fecha: string; // ISO, cuándo se vendió
  items: { producto_id: string | null; nombre: string; precio: number; cantidad: number }[];
  descuento: number;
  pagos: Pago[]; // partes del ticket por medio (sin recargo), como las manda el punto de venta
  recibido: number;
  vuelto: number;
  total: number; // total cobrado (para mostrar)
  error?: string; // último error al intentar subirla (si no fue por falta de conexión)
}

const CLAVE_COLA = "ventas-pendientes";
export const EVENTO_COLA = "mostrador-cola";
const avisar = () => window.dispatchEvent(new Event(EVENTO_COLA));

export async function ventasPendientes(comercioId?: string): Promise<VentaPendiente[]> {
  const todas = (await idbGet<VentaPendiente[]>(CLAVE_COLA)) ?? [];
  return comercioId ? todas.filter((v) => v.comercio_id === comercioId) : todas;
}
export async function encolarVenta(v: VentaPendiente) {
  const cola = (await idbGet<VentaPendiente[]>(CLAVE_COLA)) ?? [];
  if (!cola.some((x) => x.id_local === v.id_local)) cola.push(v);
  await idbSet(CLAVE_COLA, cola);
  avisar();
}
async function actualizarCola(fn: (cola: VentaPendiente[]) => VentaPendiente[]) {
  const cola = (await idbGet<VentaPendiente[]>(CLAVE_COLA)) ?? [];
  await idbSet(CLAVE_COLA, fn(cola));
  avisar();
}

let subiendo = false;
/**
 * Sube las ventas pendientes del comercio, de la más vieja a la más nueva.
 * Se frena si no hay conexión o si una venta da error (para no desordenar la numeración).
 */
export async function sincronizarPendientes(comercioId: string): Promise<{ subidas: number; quedan: number; error?: string }> {
  if (subiendo) return { subidas: 0, quedan: (await ventasPendientes(comercioId)).length };
  subiendo = true;
  let subidas = 0;
  try {
    // renueva la sesión si venció mientras no había internet
    await supabase.auth.getSession();
    const cola = (await ventasPendientes(comercioId)).sort((a, b) => a.fecha.localeCompare(b.fecha));
    for (const v of cola) {
      const { error } = await supabase.rpc("registrar_venta", {
        p_items: v.items.map((i) =>
          i.producto_id
            ? { producto_id: i.producto_id, cantidad: i.cantidad, precio: i.precio }
            : { producto_id: null, nombre: i.nombre, precio: i.precio, cantidad: i.cantidad }
        ),
        p_descuento: v.descuento,
        p_pagos: v.pagos,
        p_recibido: v.recibido,
        p_vuelto: v.vuelto,
        p_id_local: v.id_local,
        p_fecha: v.fecha,
        p_caja: v.caja_id,
      });
      if (error) {
        if (esErrorDeRed(error)) break;
        const msg = errMsg(error);
        await actualizarCola((c) => c.map((x) => (x.id_local === v.id_local ? { ...x, error: msg } : x)));
        return { subidas, quedan: (await ventasPendientes(comercioId)).length, error: msg };
      }
      subidas++;
      await actualizarCola((c) => c.filter((x) => x.id_local !== v.id_local));
    }
  } finally {
    subiendo = false;
  }
  return { subidas, quedan: (await ventasPendientes(comercioId)).length };
}

/** Venta "provisoria" para el ticket mientras no hay conexión (número 0 = se numera al subirla) */
export function ventaProvisoria(
  v: VentaPendiente,
  extra: { usuario_id: string; usuario_nombre: string; subtotal: number; recargo: number; pagosCobrados: Pago[]; costos: Map<string, number> }
): Venta {
  return {
    id: v.id_local,
    numero: 0,
    fecha: v.fecha,
    subtotal: extra.subtotal,
    descuento: v.descuento,
    recargo: extra.recargo,
    total: v.total,
    costo_total: 0,
    pagos: extra.pagosCobrados,
    recibido: v.recibido,
    vuelto: v.vuelto,
    caja_id: v.caja_id,
    usuario_id: extra.usuario_id,
    usuario_nombre: extra.usuario_nombre,
    estado: "completada",
    venta_items: v.items.map((i) => ({
      producto_id: i.producto_id,
      nombre: i.nombre,
      codigo: "",
      categoria: "",
      cantidad: i.cantidad,
      precio: i.precio,
      costo: i.producto_id ? extra.costos.get(i.producto_id) ?? 0 : 0,
      subtotal: Math.round(i.precio * i.cantidad * 100) / 100,
    })),
  };
}

/* ---------------- copia local del contexto (perfil, caja, configuración) ---------------- */
export function guardarLocal(clave: string, valor: unknown) {
  try {
    localStorage.setItem("mostrador-" + clave, JSON.stringify(valor));
  } catch {
    /* lleno o bloqueado */
  }
}
export function leerLocal<T>(clave: string): T | undefined {
  try {
    const s = localStorage.getItem("mostrador-" + clave);
    return s ? (JSON.parse(s) as T) : undefined;
  } catch {
    return undefined;
  }
}
