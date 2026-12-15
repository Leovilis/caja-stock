"use client";

import { ChangeEvent, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { Camera, Loader2, Sparkles, Trash2, Zap } from "lucide-react";
import { BotonCamara, EscanerCamara, variantesCodigo } from "@/components/EscanerCamara";
import { Modal, NumInput } from "@/components/ui";
import { llamar } from "@/lib/arca/cliente";
import { importarProductos, type ProductoInput } from "@/lib/db";
import { money } from "@/lib/format";
import type { Producto, Proveedor } from "@/lib/types";
import { siguienteCodigo } from "@/lib/codigos";

type Estado = "buscando" | "leyendo" | "listo" | "falta" | "error";
interface Fila {
  id: string;
  codigo: string;
  nombre: string;
  marca: string;
  categoria: string;
  costo: number;
  precio: number;
  stock: number;
  estado: Estado;
  fuente?: "base" | "foto";
  msg?: string;
}
interface Sugerencia {
  nombre: string;
  marca: string;
  categoria: string;
  codigo: string;
  fuente: "base" | "foto";
}

const BORRADOR = "carga-rapida-borrador";
const uid = () => Math.random().toString(36).slice(2, 10);
const redondear = (n: number) => Math.ceil(n / 10) * 10;
const norm = (t: string) => (t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

// Palabras del nombre que delatan la categoría cuando la base de productos no la trae
const PISTAS: [RegExp, string[]][] = [
  [/\b(coca|pepsi|sprite|fanta|7 ?up|seven|paso de los toros|schweppes|gaseosa|cola|tonica|manaos)\b/, ["gaseosas", "bebidas"]],
  [/\b(cerveza|quilmes|brahma|stella|heineken|corona|budweiser|andes|patagonia|imperial)\b/, ["cervezas", "bebidas alcoholicas", "bebidas"]],
  [/\b(agua|villavicencio|villa del sur|eco de los andes|glaciar|bonaqua)\b/, ["aguas", "bebidas"]],
  [/\b(jugo|cepita|ades|baggio|tang|clight|levite|isotonica|gatorade|powerade)\b/, ["jugos", "bebidas"]],
  [/\b(energizante|speed|monster|red bull)\b/, ["energizantes", "bebidas"]],
  [/\b(fernet|vino|vodka|whisky|aperitivo|gancia|campari|licor|ron|gin|sidra|champagne|espumante)\b/, ["bebidas blancas", "vinos", "bebidas alcoholicas", "bebidas"]],
  [/\b(galletita|galleta|oreo|criollita|rumba|express|traviata|pepitos|tentaciones|sonrisas|chocolinas)\b/, ["galletitas"]],
  [/\b(alfajor|havanna|jorgito|guaymallen|tatin|fantoche|capitan del espacio)\b/, ["alfajores", "golosinas"]],
  [/\b(chocolate|bombon|cofler|milka|block|aguila|shot|rocklets|kinder)\b/, ["chocolates", "golosinas"]],
  [/\b(caramelo|chicle|chupetin|gomita|mogul|beldent|topline|halls|pastilla|turron)\b/, ["golosinas", "caramelos"]],
  [/\b(papas|chizito|palitos|mani|doritos|cheetos|lays|pehuamar|saladix|snack|nachos)\b/, ["snacks"]],
  [/\b(helado|palito helado|frigor|grido)\b/, ["helados"]],
  [/\b(cigarrillo|marlboro|philip morris|camel|lucky|chesterfield|parliament)\b/, ["cigarrillos", "tabaco"]],
  [/\b(shampoo|jabon|desodorante|pasta dental|cepillo|toalla|panal|preservativo|algodon|crema)\b/, ["perfumeria", "higiene", "cuidado personal"]],
  [/\b(lavandina|detergente|limpiador|esponja|trapo|bolsa de residuo|insecticida|raid)\b/, ["limpieza"]],
  [/\b(leche|yogur|queso|manteca|dulce de leche|crema de leche)\b/, ["lacteos"]],
  [/\b(pila|encendedor|cargador|auricular)\b/, ["varios", "kiosco"]],
];

/** Elige una categoría de la lista del comercio a partir del nombre (o la que sugirió la IA) */
function adivinarCategoria(nombre: string, sugerida: string, categorias: string[]): string {
  const lista = categorias.map((c) => ({ c, n: norm(c) }));
  const exacta = lista.find((x) => x.n === norm(sugerida));
  if (exacta) return exacta.c;
  const n = norm(`${nombre} ${sugerida}`);
  for (const [re, cats] of PISTAS) {
    if (!re.test(n)) continue;
    for (const cat of cats) {
      const hit = lista.find((x) => x.n === cat || x.n.startsWith(cat.replace(/s$/, "")));
      if (hit) return hit.c;
    }
  }
  // la categoría (en singular) aparece en el nombre: "Galletitas" ↔ "galletita de agua"
  const porNombre = lista.find((x) => x.n.length > 3 && n.includes(x.n.replace(/(es|s)$/, "")));
  if (porNombre) return porNombre.c;
  return lista.find((x) => x.n === "varios")?.c ?? "Varios";
}

/** Achica la foto del celular (puede pesar 5 MB) a ~1024 px en JPEG antes de mandarla */
async function prepararFoto(archivo: File): Promise<string> {
  const url = URL.createObjectURL(archivo);
  try {
    const img = await new Promise<HTMLImageElement>((ok, mal) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => mal(new Error("No se pudo abrir la foto"));
      i.src = url;
    });
    const max = 1024;
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Carga rápida: escaneás (lector, cámara o foto del envase) y cada producto nuevo
 * queda precargado con nombre, marca y categoría. Al final completás costo, precio y stock y guardás todo junto.
 */
export function CargaRapidaModal({
  open,
  onClose,
  productos,
  categorias,
  proveedores,
  conProveedor,
}: {
  open: boolean;
  onClose: () => void;
  productos: Producto[];
  categorias: string[];
  proveedores: Proveedor[];
  conProveedor: boolean;
}) {
  const [filas, setFilas] = useState<Fila[]>([]);
  const [margen, setMargen] = useState(40);
  const [proveedor, setProveedor] = useState("");
  const [codigo, setCodigo] = useState("");
  const [camara, setCamara] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [conFoto, setConFoto] = useState(false); // la lectura con IA sólo aparece si el servidor tiene la clave
  const fotoRef = useRef<HTMLInputElement>(null);
  const fotoPara = useRef<string | null>(null); // fila a la que va la próxima foto (null = producto nuevo)
  const filasRef = useRef(filas);
  filasRef.current = filas;

  useEffect(() => {
    if (!open) return;
    fetch("/api/productos/identificar", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => setConFoto(!!j.foto))
      .catch(() => setConFoto(false));
  }, [open]);

  // Borrador: si se cierra o se recarga la página, no se pierde lo escaneado
  useEffect(() => {
    if (!open) return;
    try {
      const b = JSON.parse(localStorage.getItem(BORRADOR) ?? "null");
      if (b?.filas?.length) {
        setFilas(
          b.filas
            .filter((f: Fila) => f.codigo || f.nombre.trim()) // las filas vacías (ej: una foto que falló) no se recuperan
            .map((f: Fila) => (f.estado === "buscando" || f.estado === "leyendo" ? { ...f, estado: f.nombre ? "listo" : "falta" } : f))
        );
        if (b.margen) setMargen(b.margen);
      }
    } catch {
      /* sin borrador */
    }
  }, [open]);
  useEffect(() => {
    if (!open) return;
    try {
      if (filas.length) localStorage.setItem(BORRADOR, JSON.stringify({ filas, margen }));
      else localStorage.removeItem(BORRADOR);
    } catch {
      /* sin almacenamiento */
    }
  }, [filas, margen, open]);

  const cambiar = (id: string, cambios: Partial<Fila>) => setFilas((fs) => fs.map((f) => (f.id === id ? { ...f, ...cambios } : f)));

  function existente(c: string) {
    const vs = variantesCodigo(c);
    return productos.find((p) => vs.includes(p.codigo));
  }

  /** Agrega un código: si ya existe avisa; si es nuevo lo busca en la base pública */
  function agregarCodigo(c: string): { ok: boolean; texto: string } {
    c = c.trim();
    if (!c) return { ok: false, texto: "" };
    const ya = existente(c);
    if (ya) return { ok: false, texto: `Ya está cargado: ${ya.nombre}` };
    const repetido = filasRef.current.find((f) => variantesCodigo(c).includes(f.codigo));
    if (repetido) return { ok: false, texto: `Ya está en la lista${repetido.nombre ? `: ${repetido.nombre}` : ""}` };
    const id = uid();
    const fila: Fila = { id, codigo: c, nombre: "", marca: "", categoria: "", costo: 0, precio: 0, stock: 0, estado: "buscando" };
    setFilas((fs) => [fila, ...fs]);
    llamar<{ producto: Sugerencia | null }>("/api/productos/identificar", { body: { codigo: c } })
      .then(({ producto: s }) => {
        if (s) cambiar(id, { nombre: s.nombre, marca: s.marca, categoria: adivinarCategoria(s.nombre, s.categoria, categorias), estado: "listo", fuente: "base", msg: "" });
        else cambiar(id, { estado: "falta", msg: conFoto ? "No está en la base: sacale una foto o escribí el nombre" : "No está en la base: escribí el nombre" });
      })
      .catch((e) => cambiar(id, { estado: "falta", msg: (e as Error).message }));
    return { ok: true, texto: `✓ ${c} agregado` };
  }

  function pedirFoto(filaId: string | null) {
    fotoPara.current = filaId;
    fotoRef.current?.click();
  }

  async function fotoElegida(e: ChangeEvent<HTMLInputElement>) {
    const archivo = e.target.files?.[0];
    e.target.value = "";
    if (!archivo) return;
    let id = fotoPara.current;
    const esNueva = !id;
    if (!id) {
      id = uid();
      const nueva: Fila = { id, codigo: "", nombre: "", marca: "", categoria: "", costo: 0, precio: 0, stock: 0, estado: "leyendo" };
      setFilas((fs) => [nueva, ...fs]);
    } else cambiar(id, { estado: "leyendo", msg: "" });
    const filaId = id;
    try {
      const imagen = await prepararFoto(archivo);
      const cod = filasRef.current.find((f) => f.id === filaId)?.codigo ?? "";
      const { producto: s, usadas } = await llamar<{ producto: Sugerencia; usadas: number }>("/api/productos/identificar", {
        body: { imagen, codigo: cod, categorias },
      });
      const ya = s.codigo && !cod ? existente(s.codigo) : undefined;
      cambiar(filaId, {
        nombre: s.nombre,
        marca: s.marca,
        categoria: adivinarCategoria(s.nombre, s.categoria, categorias),
        codigo: cod || s.codigo,
        estado: "listo",
        fuente: "foto",
        msg: ya ? `Ojo: ese código ya es de "${ya.nombre}"` : s.codigo || cod ? "" : "Sin código de barras: al guardar se le asigna uno interno por categoría",
      });
      if (usadas && usadas % 50 === 0) toast(`Llevás ${usadas} fotos leídas con IA este mes`);
    } catch (err) {
      const msg = (err as Error).message;
      if (esNueva) {
        // la foto era para un producto nuevo y no se pudo leer: no dejamos una fila vacía
        setFilas((fs) => fs.filter((f) => f.id !== filaId || f.nombre.trim() || f.codigo));
        toast.error(msg);
      } else cambiar(filaId, { estado: "error", msg });
    }
  }

  async function guardar() {
    const validas = filas.filter((f) => f.nombre.trim());
    if (!validas.length) return toast.error("No hay productos con nombre para guardar");
    const sinPrecio = validas.filter((f) => !(f.precio > 0));
    if (sinPrecio.length) return toast.error(`Falta el precio de venta en ${sinPrecio.length} producto${sinPrecio.length > 1 ? "s" : ""}`);
    const ocupado = validas.find((f) => f.codigo && existente(f.codigo));
    if (ocupado) return toast.error(`El código ${ocupado.codigo} ya es de otro producto. Borralo de la lista o cambiá el código.`);
    // los que no tienen código de barras reciben uno interno: categoría + correlativo (GAS-0001)
    const usados = productos.map((p) => p.codigo).concat(validas.map((f) => f.codigo));
    const conCodigo = validas.map((f) => {
      if (f.codigo.trim()) return f;
      const codigo = siguienteCodigo(f.categoria || "Varios", usados);
      usados.push(codigo);
      return { ...f, codigo };
    });
    setGuardando(true);
    try {
      const r = await importarProductos(
        conCodigo.map(
          (f) =>
            ({
              codigo: f.codigo.trim(),
              nombre: f.nombre.trim(),
              marca: f.marca.trim(),
              categoria: f.categoria || "Varios",
              costo: f.costo,
              precio: f.precio,
              stock: f.stock,
              stock_min: 0,
              activo: true,
              proveedor_id: proveedor || null,
              motivo: "Carga rápida",
            }) as Partial<ProductoInput>
        )
      );
      toast.success(`${r.creados} producto${r.creados === 1 ? "" : "s"} cargado${r.creados === 1 ? "" : "s"}`);
      setFilas((fs) => fs.filter((f) => !f.nombre.trim()));
      if (filas.length === validas.length) onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  const pendientes = filas.filter((f) => f.estado === "buscando" || f.estado === "leyendo").length;
  const total = filas.filter((f) => f.nombre.trim()).length;

  return (
    <Modal open={open} onClose={onClose} title="Carga rápida de productos" size="xl">
      <div className="space-y-4">
        <p className="text-sm text-slate-600">
          Escaneá los productos nuevos con el lector o la cámara: el nombre y la marca se completan solos.{" "}
          {conFoto ? (
            <>
              Si alguno no aparece, sacale una <b>foto al frente del envase</b> y la IA lo lee.
            </>
          ) : (
            "Si alguno no aparece, escribí el nombre."
          )}{" "}
          Al final poné costo, precio y stock, y guardá todo junto.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <input
            className="input w-full font-mono sm:w-auto sm:min-w-0 sm:max-w-xs sm:flex-1"
            placeholder="Escaneá o escribí el código + Enter"
            value={codigo}
            onChange={(e) => setCodigo(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              const r = agregarCodigo(codigo);
              if (!r.ok && r.texto) toast.error(r.texto);
              setCodigo("");
            }}
            autoFocus
          />
          <BotonCamara onClick={() => setCamara(true)} texto="Escanear" />
          {conFoto && (
            <button type="button" className="btn-primary" onClick={() => pedirFoto(null)}>
              <Sparkles size={16} /> Foto del envase
            </button>
          )}
          <input ref={fotoRef} type="file" accept="image/*" capture="environment" hidden onChange={fotoElegida} />
        </div>

        <div className="flex flex-wrap items-end gap-3 rounded-xl bg-slate-50 p-3 text-sm">
          <label className="block">
            <span className="label">Margen para calcular el precio</span>
            <div className="flex items-center gap-1">
              <NumInput className="input w-20" value={margen} onChange={setMargen} />%
            </div>
          </label>
          {conProveedor && (
            <label className="block min-w-[12rem]">
              <span className="label">Proveedor (opcional)</span>
              <select className="input" value={proveedor} onChange={(e) => setProveedor(e.target.value)}>
                <option value="">—</option>
                {proveedores.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p className="w-full text-xs text-slate-500 sm:w-auto sm:flex-1">Al poner el costo, el precio se calcula con el margen y se redondea a $10. Lo podés cambiar a mano.</p>
        </div>

        {filas.length === 0 ? (
          <div className="rounded-xl border-2 border-dashed border-slate-200 py-10 text-center text-sm text-slate-400">
            <Zap className="mx-auto mb-2" size={28} />
            Escaneá el primer producto para empezar
          </div>
        ) : (
          <div className="max-h-[50vh] space-y-2 overflow-y-auto pr-1">
            <datalist id="cats-rapida">
              {categorias.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
            {filas.map((f) => (
              <div key={f.id} className={`rounded-xl border p-3 ${f.estado === "error" || f.estado === "falta" ? "border-amber-300 bg-amber-50/50" : "border-slate-200"}`}>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-12">
                  <div className="col-span-2 sm:col-span-5">
                    <span className="label flex items-center gap-1.5">
                      Nombre
                      {f.fuente === "base" && <span className="badge bg-brand-100 text-brand-700">base de productos</span>}
                      {f.fuente === "foto" && <span className="badge bg-violet-100 text-violet-700">leído con IA</span>}
                    </span>
                    <div className="relative">
                      <input
                        className="input pr-8"
                        value={f.nombre}
                        placeholder={f.estado === "buscando" ? "Buscando…" : f.estado === "leyendo" ? "Leyendo la foto…" : "Nombre del producto"}
                        onChange={(e) => cambiar(f.id, { nombre: e.target.value, estado: e.target.value ? "listo" : f.estado })}
                      />
                      {(f.estado === "buscando" || f.estado === "leyendo") && <Loader2 size={16} className="absolute right-2.5 top-2.5 animate-spin text-slate-400" />}
                    </div>
                  </div>
                  <label className="block sm:col-span-3">
                    <span className="label">Código</span>
                    <input className="input font-mono" value={f.codigo} onChange={(e) => cambiar(f.id, { codigo: e.target.value })} placeholder="se genera al guardar" />
                  </label>
                  <label className="block sm:col-span-2">
                    <span className="label">Marca</span>
                    <input className="input" value={f.marca} onChange={(e) => cambiar(f.id, { marca: e.target.value })} />
                  </label>
                  <label className="block sm:col-span-2">
                    <span className="label">Categoría</span>
                    <input className="input" list="cats-rapida" value={f.categoria} onChange={(e) => cambiar(f.id, { categoria: e.target.value })} />
                  </label>
                  <label className="block sm:col-span-3">
                    <span className="label">Costo</span>
                    <NumInput
                      value={f.costo}
                      onChange={(n) => cambiar(f.id, { costo: n, ...(n > 0 ? { precio: redondear(n * (1 + margen / 100)) } : {}) })}
                    />
                  </label>
                  <label className="block sm:col-span-3">
                    <span className="label">Precio de venta</span>
                    <NumInput value={f.precio} onChange={(n) => cambiar(f.id, { precio: n })} />
                  </label>
                  <label className="block sm:col-span-2">
                    <span className="label">Stock</span>
                    <NumInput value={f.stock} onChange={(n) => cambiar(f.id, { stock: n })} />
                  </label>
                  <div className="col-span-2 flex items-end justify-end gap-2 sm:col-span-4">
                    {conFoto && (
                      <button type="button" className="btn-ghost btn-sm" onClick={() => pedirFoto(f.id)} disabled={f.estado === "leyendo"} title="Leer el producto con una foto">
                        <Camera size={14} /> {f.fuente === "foto" ? "Otra foto" : "Foto"}
                      </button>
                    )}
                    <button type="button" className="btn-ghost btn-sm text-rose-600" onClick={() => setFilas((fs) => fs.filter((x) => x.id !== f.id))} title="Quitar de la lista">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
                {f.msg && <p className={`mt-1.5 text-xs ${f.estado === "error" || f.estado === "falta" ? "text-amber-700" : "text-slate-500"}`}>{f.msg}</p>}
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3">
          <div className="text-sm text-slate-600">
            {total} producto{total === 1 ? "" : "s"} para cargar
            {pendientes > 0 && <span className="text-slate-400"> · buscando {pendientes}…</span>}
            {total > 0 && (
              <span className="text-slate-400">
                {" "}
                · stock al costo {money(filas.reduce((s, f) => s + f.costo * f.stock, 0))}
              </span>
            )}
          </div>
          <div className="flex gap-2">
            {filas.length > 0 && (
              <button type="button" className="btn-ghost" onClick={() => confirm("¿Vaciar la lista?") && setFilas([])}>
                Vaciar
              </button>
            )}
            <button type="button" className="btn-primary" onClick={guardar} disabled={guardando || pendientes > 0 || !total}>
              Guardar {total > 0 ? total : ""} producto{total === 1 ? "" : "s"}
            </button>
          </div>
        </div>
      </div>

      <EscanerCamara open={camara} onClose={() => setCamara(false)} continuo titulo="Escaneá los productos nuevos" onCodigo={agregarCodigo} />
    </Modal>
  );
}
