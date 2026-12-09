"use client";

import { useMemo, useState } from "react";
import toast from "react-hot-toast";
import { Download, Eye, Plus, Trash2 } from "lucide-react";
import { BotonCamara, EscanerCamara, variantesCodigo } from "@/components/EscanerCamara";
import { useApp } from "@/context/AppContext";
import { useQuery } from "@/hooks/useQuery";
import { supabase } from "@/lib/supabase";
import { crearProducto, datosFacturaCompra, registrarCompra } from "@/lib/db";
import { descargarCSV } from "@/lib/csv";
import { compraConFactura, filtrarCompras, ivaContenido, TIPOS_FACTURA_COMPRA, etiquetaFiltro } from "@/lib/fiscal";
import { FiltroFacturaSelector, useFiltroFactura } from "@/components/FiltroFactura";
import { money, number, fechaHora, round2, isoDate, parseIsoDate, finDia, inicioMes } from "@/lib/format";
import type { Compra, ItemCompra, MedioPago, Producto, Proveedor, TipoFacturaCompra } from "@/lib/types";
import { MEDIOS_PAGO, medioLabel, pendienteCompra } from "@/lib/types";
import Link from "next/link";
import { Badge, Empty, Field, Modal, NumInput, PageHeader, Stat } from "@/components/ui";

const norm = (s: string) => (s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

export default function ComprasPage() {
  const [desde, setDesde] = useState(isoDate(inicioMes()));
  const [hasta, setHasta] = useState(isoDate(new Date()));
  const [nueva, setNueva] = useState(false);
  const [detalle, setDetalle] = useState<Compra | null>(null);
  const [filtro, setFiltro] = useFiltroFactura();
  const { data: todas } = useQuery<Compra>(
    () =>
      supabase
        .from("compras")
        .select("*")
        .gte("fecha", parseIsoDate(desde).toISOString())
        .lte("fecha", finDia(parseIsoDate(hasta)).toISOString())
        .order("fecha", { ascending: false }),
    ["compras"],
    `${desde}-${hasta}`
  );
  const compras = useMemo(() => filtrarCompras(todas, filtro), [todas, filtro]);
  const detalleActual = detalle ? todas.find((c) => c.id === detalle.id) ?? detalle : null;
  const conFac = todas.filter(compraConFactura);
  const totalCon = conFac.reduce((a, c) => a + Number(c.total), 0);
  const ivaCredito = conFac.reduce((a, c) => a + Number(c.fac_iva || 0), 0);
  const total = compras.reduce((a, c) => a + Number(c.total), 0);
  const porProv = useMemo(() => {
    const m: Record<string, number> = {};
    compras.forEach((c) => (m[c.proveedor_nombre] = (m[c.proveedor_nombre] ?? 0) + c.total));
    return Object.entries(m).sort((a, b) => b[1] - a[1]);
  }, [compras]);

  return (
    <div>
      <PageHeader title="Compras" subtitle="Ingreso de mercadería de proveedores (suma stock y actualiza costos)">
        <input className="input w-auto" type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
        <input className="input w-auto" type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} />
        <button
          className="btn-ghost"
          onClick={() =>
            descargarCSV(
              `compras-${filtro}-${desde}_${hasta}`,
              compras.map((c) => ({
                fecha: fechaHora(c.fecha),
                proveedor: c.proveedor_nombre,
                factura: compraConFactura(c) ? `Factura ${c.fac_tipo}` : "Sin factura",
                numero: c.comprobante,
                neto: String(Number(c.total) - Number(c.fac_iva || 0)).replace(".", ","),
                iva: String(c.fac_iva || 0).replace(".", ","),
                total: String(c.total).replace(".", ","),
                pago: medioLabel(c.medio),
              }))
            )
          }
        >
          <Download size={16} /> CSV
        </button>
        <button className="btn-primary" onClick={() => setNueva(true)}>
          <Plus size={16} /> Nueva compra
        </button>
      </PageHeader>

      <div className="mb-4">
        <FiltroFacturaSelector value={filtro} onChange={setFiltro} />
      </div>

      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={`Total comprado${filtro === "ambas" ? "" : " · " + etiquetaFiltro(filtro).toLowerCase()}`} value={money(total)} tone="blue" hint={`${compras.length} compras`} />
        <Stat
          label="Con / sin factura"
          value={`${money(totalCon)} / ${money(todas.reduce((a, c) => a + Number(c.total), 0) - totalCon)}`}
          hint={ivaCredito > 0 ? `IVA crédito fiscal (facturas A): ${money(ivaCredito)}` : `${conFac.length} con factura · ${todas.length - conFac.length} sin`}
        />
        <Stat label="Principal proveedor" value={porProv[0]?.[0] ?? "—"} hint={porProv[0] ? money(porProv[0][1]) : ""} />
        <Stat
          label="Pendiente de pago"
          value={money(compras.reduce((a, c) => a + pendienteCompra(c), 0))}
          tone="amber"
          hint={
            <Link href="/pagos" className="underline">
              Compras a cuenta corriente del período · ver pagos
            </Link>
          }
        />
      </div>

      <div className="card overflow-x-auto">
        {compras.length === 0 ? (
          <Empty>Sin compras en el período</Empty>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Proveedor</th>
                <th>Factura</th>
                <th>Ítems</th>
                <th>Pago</th>
                <th className="text-right">Total</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {compras.map((c) => (
                <tr key={c.id}>
                  <td className="text-xs">{fechaHora(c.fecha)}</td>
                  <td className="font-medium">{c.proveedor_nombre}</td>
                  <td>
                    {compraConFactura(c) ? <Badge tone="green">F{c.fac_tipo}</Badge> : <Badge>Sin factura</Badge>}
                    {c.comprobante && <span className="ml-2 text-xs text-slate-500">{c.comprobante}</span>}
                  </td>
                  <td>{c.items.length}</td>
                  <td>
                    {medioLabel(c.medio)}
                    {c.pagado_desde_caja ? " (caja)" : ""}
                    {c.medio === "cuenta_corriente" &&
                      (pendienteCompra(c) > 0 ? (
                        <div>
                          <Badge tone="amber">Debe {money(pendienteCompra(c))}</Badge>
                        </div>
                      ) : (
                        <div>
                          <Badge tone="green">Pagada</Badge>
                        </div>
                      ))}
                  </td>
                  <td className="text-right font-semibold tabular-nums">{money(c.total)}</td>
                  <td>
                    <button className="text-slate-400 hover:text-brand-600" onClick={() => setDetalle(c)}>
                      <Eye size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <NuevaCompraModal open={nueva} onClose={() => setNueva(false)} />
      <Modal open={!!detalleActual} onClose={() => setDetalle(null)} title={`Compra a ${detalleActual?.proveedor_nombre ?? ""}`} size="lg">
        {detalleActual && (
          <>
          <DatosFactura key={detalleActual.id + detalleActual.fac_tipo + detalleActual.comprobante + detalleActual.fac_iva} compra={detalleActual} />
          <table className="table">
            <thead>
              <tr>
                <th>Producto</th>
                <th className="text-right">Cant.</th>
                <th className="text-right">Costo u.</th>
                <th className="text-right">Subtotal</th>
              </tr>
            </thead>
            <tbody>
              {detalleActual.items.map((i, k) => (
                <tr key={k}>
                  <td>{i.nombre}</td>
                  <td className="text-right">{number(i.cantidad)}</td>
                  <td className="text-right">{money(i.costo)}</td>
                  <td className="text-right">{money(i.subtotal)}</td>
                </tr>
              ))}
              <tr className="font-bold">
                <td colSpan={3}>Total</td>
                <td className="text-right">{money(detalleActual.total)}</td>
              </tr>
            </tbody>
          </table>
          </>
        )}
      </Modal>
    </div>
  );
}

function NuevaCompraModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { caja, config } = useApp();
  const { data: productos } = useQuery<Producto>(() => supabase.from("productos").select("*").eq("activo", true), ["productos"], "", open);
  // producto que todavía no existe: se crea desde la compra y queda en Productos con el stock comprado
  const [alta, setAlta] = useState<{ nombre: string; codigo: string; categoria: string; costo: number; margen: number; precio: number } | null>(null);
  const [creando, setCreando] = useState(false);
  const categorias = useMemo(
    () => [...new Set([...config.categorias_producto, ...productos.map((p) => p.categoria).filter(Boolean)])].sort(),
    [config.categorias_producto, productos]
  );
  const pareceCodigo = (t: string) => /^[0-9A-Za-z-]{6,}$/.test(t) && /\d/.test(t) && !/\s/.test(t);
  const abrirAlta = (texto: string) => {
    const t = texto.trim();
    setAlta({ nombre: pareceCodigo(t) ? "" : t, codigo: pareceCodigo(t) ? t : "", categoria: "", costo: 0, margen: 40, precio: 0 });
    setQ("");
  };
  const { data: proveedores } = useQuery<Proveedor>(() => supabase.from("proveedores").select("*").order("nombre"), ["proveedores"], "", open);
  const [provId, setProvId] = useState("");
  const [comprobante, setComprobante] = useState("");
  const [facTipo, setFacTipo] = useState<TipoFacturaCompra>("sin_factura");
  const [facIva, setFacIva] = useState(0);
  const [ivaManual, setIvaManual] = useState(false);
  const [items, setItems] = useState<ItemCompra[]>([]);
  const [q, setQ] = useState("");
  const [medio, setMedio] = useState<MedioPago | "cuenta_corriente">("efectivo");
  const [desdeCaja, setDesdeCaja] = useState(true);
  const [actCosto, setActCosto] = useState(true);
  const [mantenerMargen, setMantenerMargen] = useState(true);
  const [vence, setVence] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [camara, setCamara] = useState(false);

  const res = useMemo(() => {
    const t = norm(q.trim());
    if (!t) return [];
    const exacto = productos.find((p) => p.codigo === q.trim());
    if (exacto) return [exacto];
    return productos.filter((p) => norm(`${p.nombre} ${p.codigo}`).includes(t)).slice(0, 8);
  }, [q, productos]);

  const agregar = (p: Producto) => {
    setItems((it) => {
      const i = it.findIndex((x) => x.producto_id === p.id);
      if (i >= 0) {
        const c = [...it];
        c[i] = { ...c[i], cantidad: c[i].cantidad + 1, subtotal: round2((c[i].cantidad + 1) * c[i].costo) };
        return c;
      }
      return [...it, { producto_id: p.id, nombre: p.nombre, cantidad: 1, costo: Number(p.costo), subtotal: Number(p.costo) }];
    });
    setQ("");
  };
  const upd = (i: number, k: "cantidad" | "costo", v: number) =>
    setItems((it) => {
      const c = [...it];
      c[i] = { ...c[i], [k]: v };
      c[i].subtotal = round2(c[i].cantidad * c[i].costo);
      return c;
    });

  const total = round2(items.reduce((a, i) => a + i.subtotal, 0));
  const ivaFinal = facTipo === "A" ? (ivaManual ? facIva : ivaContenido(total)) : 0;
  const puedeCaja = !!caja && medio === "efectivo";

  async function crearYAgregar() {
    if (!alta) return;
    const nombre = alta.nombre.trim();
    const codigo = alta.codigo.trim();
    if (!nombre) return toast.error("Poné el nombre del producto");
    if (codigo) {
      const dup = productos.find((p) => variantesCodigo(codigo).includes(p.codigo));
      if (dup) return toast.error(`El código ya es de "${dup.nombre}"`);
    }
    setCreando(true);
    try {
      const id = await crearProducto({
        nombre,
        codigo,
        categoria: alta.categoria || "Varios",
        marca: "",
        costo: alta.costo,
        precio: alta.precio,
        stock: 0, // el stock lo suma la compra al registrarla
        stock_min: 0,
        proveedor_id: provId || null,
        activo: true,
        favorito: false,
        alicuota_iva: 21,
      });
      setItems((it) => [...it, { producto_id: id, nombre, cantidad: 1, costo: alta.costo, subtotal: alta.costo }]);
      toast.success(`"${nombre}" creado en Productos`);
      setAlta(null);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setCreando(false);
    }
  }

  async function guardar() {
    const prov = proveedores.find((p) => p.id === provId);
    if (!prov) return toast.error("Elegí el proveedor");
    if (!items.length) return toast.error("Agregá productos");
    setGuardando(true);
    try {
      await registrarCompra({
        proveedor_id: prov.id,
        comprobante,
        items: items.filter((i) => i.cantidad > 0).map((i) => ({ producto_id: i.producto_id, cantidad: i.cantidad, costo: i.costo, vence: i.vence })),
        medio,
        pagado_desde_caja: puedeCaja && desdeCaja,
        actualizar_costo: actCosto,
        mantener_margen: actCosto && mantenerMargen,
        fac_tipo: facTipo,
        fac_iva: ivaFinal,
        vence: medio === "cuenta_corriente" && vence ? vence : null,
      });
      toast.success("Compra registrada y stock actualizado");
      setItems([]);
      setComprobante("");
      setVence("");
      setFacTipo("sin_factura");
      setIvaManual(false);
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Nueva compra / ingreso de mercadería" size="xl">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Proveedor">
          <select className="input" value={provId} onChange={(e) => setProvId(e.target.value)}>
            <option value="">Elegir…</option>
            {proveedores.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Factura del proveedor">
          <select className="input" value={facTipo} onChange={(e) => setFacTipo(e.target.value as TipoFacturaCompra)}>
            {TIPOS_FACTURA_COMPRA.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label={facTipo === "sin_factura" ? "N° de remito (opcional)" : "N° de factura"}>
          <input className="input" placeholder={facTipo === "sin_factura" ? "" : "0003-00012345"} value={comprobante} onChange={(e) => setComprobante(e.target.value)} />
        </Field>
        <Field label="Forma de pago">
          <select className="input" value={medio} onChange={(e) => setMedio(e.target.value as typeof medio)}>
            {MEDIOS_PAGO.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
            <option value="cuenta_corriente">Cuenta corriente (a pagar)</option>
          </select>
        </Field>
        {medio === "cuenta_corriente" && (
          <Field label="Vence (opcional)">
            <input className="input" type="date" value={vence} onChange={(e) => setVence(e.target.value)} />
          </Field>
        )}
      </div>

      <div className="relative mt-4 flex gap-2">
        <EscanerCamara
          open={camara}
          continuo
          onClose={() => setCamara(false)}
          titulo="Escaneá la mercadería que entró"
          onCodigo={(c) => {
            const p = productos.find((x) => variantesCodigo(c).includes(x.codigo));
            if (!p) {
              abrirAlta(c);
              setCamara(false);
              return { ok: false, texto: `Código nuevo ${c}: completá el producto` };
            }
            agregar(p);
            return { ok: true, texto: `✓ ${p.nombre}` };
          }}
        />
        <BotonCamara onClick={() => setCamara(true)} className="order-2 shrink-0" />
        <input
          className="input order-1"
          placeholder="Escaneá o buscá productos para agregar…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (res[0]) agregar(res[0]);
              else if (q.trim()) abrirAlta(q);
            }
          }}
        />
        {q.trim() && (
          <div className="card absolute left-0 top-full z-10 mt-1 w-full overflow-hidden">
            {res.map((p) => (
              <button key={p.id} className="flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-slate-50" onClick={() => agregar(p)}>
                <span>{p.nombre}</span>
                <span className="text-slate-400">
                  stock {number(p.stock)} · costo {money(p.costo)}
                </span>
              </button>
            ))}
            {!productos.some((p) => variantesCodigo(q.trim()).includes(p.codigo)) && (
              <button className="flex w-full items-center gap-2 border-t border-slate-100 px-3 py-2 text-left text-sm font-medium text-brand-700 hover:bg-brand-50" onClick={() => abrirAlta(q)}>
                <Plus size={14} /> Crear producto nuevo «{q.trim()}»
              </button>
            )}
          </div>
        )}
      </div>

      {alta && (
        <div className="mt-3 rounded-xl border border-brand-200 bg-brand-50/50 p-3">
          <div className="mb-2 text-sm font-semibold">Producto nuevo (queda cargado en Productos)</div>
          <div className="grid gap-2 sm:grid-cols-6">
            <Field label="Nombre" className="sm:col-span-3">
              <input className="input" value={alta.nombre} autoFocus onChange={(e) => setAlta({ ...alta, nombre: e.target.value })} placeholder="Ej: Gaseosa lima 2,25L" />
            </Field>
            <Field label="Código" className="sm:col-span-3">
              <input className="input font-mono" value={alta.codigo} onChange={(e) => setAlta({ ...alta, codigo: e.target.value })} placeholder="Escanealo o dejalo vacío" />
            </Field>
            <Field label="Categoría" className="sm:col-span-2">
              <input className="input" list="cats-compra" placeholder="Varios" value={alta.categoria} onChange={(e) => setAlta({ ...alta, categoria: e.target.value })} />
              <datalist id="cats-compra">
                {categorias.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </Field>
            <Field label="Costo">
              <NumInput
                value={alta.costo}
                onChange={(n) => setAlta({ ...alta, costo: n, precio: n > 0 ? Math.ceil((n * (1 + alta.margen / 100)) / 10) * 10 : alta.precio })}
              />
            </Field>
            <Field label="Margen %">
              <NumInput
                value={alta.margen}
                onChange={(n) => setAlta({ ...alta, margen: n, precio: alta.costo > 0 ? Math.ceil((alta.costo * (1 + n / 100)) / 10) * 10 : alta.precio })}
              />
            </Field>
            <Field label="Precio venta" className="sm:col-span-2">
              <NumInput value={alta.precio} onChange={(n) => setAlta({ ...alta, precio: n })} />
            </Field>
          </div>
          <div className="mt-2 flex justify-end gap-2">
            <button className="btn-ghost btn-sm" onClick={() => setAlta(null)}>
              Cancelar
            </button>
            <button className="btn-primary btn-sm" disabled={creando} onClick={crearYAgregar}>
              <Plus size={14} /> Crear y agregar a la compra
            </button>
          </div>
        </div>
      )}

      <div className="mt-3 max-h-72 overflow-y-auto">
        {items.length === 0 ? (
          <Empty>Sin productos</Empty>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Producto</th>
                <th className="w-28">Cantidad</th>
                <th className="w-36">Costo unitario</th>
                <th className="w-40">Vence (opcional)</th>
                <th className="text-right">Subtotal</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {items.map((it, i) => (
                <tr key={it.producto_id}>
                  <td>{it.nombre}</td>
                  <td>
                    <NumInput className="input py-1" value={it.cantidad} onChange={(n) => upd(i, "cantidad", n)} />
                  </td>
                  <td>
                    <NumInput className="input py-1" value={it.costo} onChange={(n) => upd(i, "costo", n)} />
                  </td>
                  <td>
                    <input
                      type="date"
                      className="input py-1"
                      value={it.vence ?? ""}
                      onChange={(e) => setItems((x) => x.map((y, k) => (k === i ? { ...y, vence: e.target.value || undefined } : y)))}
                    />
                  </td>
                  <td className="text-right tabular-nums">{money(it.subtotal)}</td>
                  <td>
                    <button className="text-slate-400 hover:text-rose-600" onClick={() => setItems((x) => x.filter((_, k) => k !== i))}>
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-end justify-between gap-4 border-t border-slate-200 pt-4">
        <div className="space-y-1 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={actCosto} onChange={(e) => setActCosto(e.target.checked)} /> Actualizar costo de los productos
          </label>
          <label className={`flex items-center gap-2 ${actCosto ? "" : "opacity-40"}`}>
            <input type="checkbox" disabled={!actCosto} checked={mantenerMargen} onChange={(e) => setMantenerMargen(e.target.checked)} /> Si cambia el costo, mantener el margen (ajusta precio de venta)
          </label>
          <label className={`flex items-center gap-2 ${puedeCaja ? "" : "opacity-40"}`}>
            <input type="checkbox" disabled={!puedeCaja} checked={puedeCaja && desdeCaja} onChange={(e) => setDesdeCaja(e.target.checked)} /> Pagado con efectivo de la caja abierta
          </label>
        </div>
        <div className="text-right">
          {facTipo === "A" && (
            <div className="mb-2 flex items-center justify-end gap-2 text-sm">
              <span className="text-slate-500">IVA de la factura</span>
              <NumInput
                className="input w-32 py-1 text-right"
                value={ivaFinal}
                onChange={(n) => {
                  setIvaManual(true);
                  setFacIva(n);
                }}
              />
              {ivaManual && (
                <button className="text-xs text-brand-600 hover:underline" onClick={() => setIvaManual(false)}>
                  21%
                </button>
              )}
            </div>
          )}
          <div className="text-xs uppercase text-slate-500">Total</div>
          <div className="text-2xl font-bold tabular-nums">{money(total)}</div>
          <button className="btn-primary mt-2" disabled={guardando} onClick={guardar}>
            Registrar compra
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Datos de la factura del proveedor: se pueden cargar o corregir después (la factura llega días más tarde, etc.) */
function DatosFactura({ compra }: { compra: Compra }) {
  const [tipo, setTipo] = useState<TipoFacturaCompra>(compra.fac_tipo ?? "sin_factura");
  const [numero, setNumero] = useState(compra.comprobante ?? "");
  const [iva, setIva] = useState(Number(compra.fac_iva) || (compra.fac_tipo === "A" ? 0 : ivaContenido(Number(compra.total))));
  const [guardando, setGuardando] = useState(false);
  const cambio = tipo !== compra.fac_tipo || numero !== (compra.comprobante ?? "") || (tipo === "A" && iva !== Number(compra.fac_iva));

  async function guardar() {
    setGuardando(true);
    try {
      await datosFacturaCompra(compra.id, tipo, numero.trim(), tipo === "A" ? iva : 0);
      toast.success("Datos de factura actualizados");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="mb-4 grid items-end gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-[1fr_1fr_auto_auto]">
      <Field label="Factura del proveedor">
        <select className="input" value={tipo} onChange={(e) => setTipo(e.target.value as TipoFacturaCompra)}>
          {TIPOS_FACTURA_COMPRA.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="N° de factura / remito">
        <input className="input" value={numero} onChange={(e) => setNumero(e.target.value)} />
      </Field>
      {tipo === "A" ? (
        <Field label="IVA">
          <NumInput className="input w-32 text-right" value={iva} onChange={setIva} />
        </Field>
      ) : (
        <span />
      )}
      <button className="btn-primary" disabled={!cambio || guardando} onClick={guardar}>
        Guardar
      </button>
    </div>
  );
}
