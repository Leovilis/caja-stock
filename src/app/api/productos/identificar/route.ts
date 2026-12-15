import { admin, respuestaError, usuarioDesdeRequest } from "@/lib/arca/servidor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 30;

/** Lo que se le devuelve a la carga rápida para precargar el producto */
interface Sugerencia {
  nombre: string;
  marca: string;
  categoria: string;
  codigo: string;
  fuente: "base" | "foto";
}

class ErrorIA extends Error {
  constructor(msg: string, public detalle: number = 400) {
    super(msg);
  }
}

const limpiar = (s: unknown, max = 120) =>
  String(s ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/* ------------------------------------------------------------------ */
/* 1) Base pública de productos (Open Food Facts): gratis, por código   */
/* ------------------------------------------------------------------ */
async function buscarEnBase(codigo: string): Promise<Sugerencia | null> {
  const variantes = [codigo];
  if (/^\d{12}$/.test(codigo)) variantes.push("0" + codigo);
  if (/^0\d{12}$/.test(codigo)) variantes.push(codigo.slice(1));
  for (const c of variantes) {
    try {
      const r = await fetch(
        `${process.env.PRODUCTOS_BASE_URL ?? "https://world.openfoodfacts.org"}/api/v2/product/${encodeURIComponent(c)}.json?fields=product_name,product_name_es,generic_name_es,brands,quantity`,
        { headers: { "User-Agent": "Mostrador/1.0 (mikiosko.com.ar)" }, signal: AbortSignal.timeout(5000), cache: "no-store" }
      );
      if (!r.ok) continue;
      const j = await r.json();
      const p = j?.product;
      if (j?.status !== 1 || !p) continue;
      const base = limpiar(p.product_name_es || p.product_name || p.generic_name_es);
      if (!base) continue;
      const marca = limpiar(String(p.brands ?? "").split(",")[0], 60);
      const cant = limpiar(p.quantity, 20).replace(/\s+(ml|g|l|kg|cc|gr)\b/i, "$1");
      const nombre = cant && !base.toLowerCase().includes(cant.toLowerCase()) ? `${base} ${cant}` : base;
      return { nombre, marca, categoria: "", codigo, fuente: "base" };
    } catch {
      /* sin respuesta: probamos la siguiente variante */
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* 2) Foto del envase → IA con visión (Claude)                          */
/* ------------------------------------------------------------------ */
const LIMITE = { basico: Number(process.env.IA_LIMITE_BASICO ?? 100), completo: Number(process.env.IA_LIMITE_COMPLETO ?? 300) };

async function contarUso(comercioId: string, plan: string) {
  const db = admin();
  const mes = new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).slice(0, 7);
  const { data, error } = await db.rpc("ia_sumar_uso", { p_comercio: comercioId, p_mes: mes, p_limite: plan === "completo" ? LIMITE.completo : LIMITE.basico });
  if (error) {
    // si todavía no se corrió supabase/carga_rapida.sql, no frenamos la carga: leemos la foto sin contar
    if (/could not find the function|does not exist/i.test(error.message)) {
      console.warn("ia_sumar_uso no existe: correr supabase/carga_rapida.sql", error.message);
      return 0;
    }
    throw new ErrorIA("No se pudo leer la foto en este momento. Probá de nuevo o escribí el nombre.", 500);
  }
  if (data === -1) throw new ErrorIA(`Llegaste al límite de fotos con IA de este mes. Podés seguir cargando a mano o por código.`, 429);
  return data as number;
}

async function identificarFoto(imagen: string, categorias: string[], codigo: string): Promise<Sugerencia> {
  const clave = process.env.ANTHROPIC_API_KEY;
  if (!clave) throw new ErrorIA("La lectura por foto no está activada (falta ANTHROPIC_API_KEY en el servidor)", 503);
  const m = imagen.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new ErrorIA("Imagen inválida");
  if (m[2].length > 1_600_000) throw new ErrorIA("La foto es demasiado grande");

  const instrucciones = `Sos el asistente de carga de productos de un kiosco/almacén de Argentina. Mirá la foto del envase y devolvé SOLO un JSON, sin texto alrededor, con esta forma:
{"nombre": "...", "marca": "...", "categoria": "...", "codigo": "..."}
Reglas:
- nombre: corto, como se lee en una góndola, en español, con tipo/sabor y contenido neto pegado a la unidad. Ej: "Coca-Cola sin azúcar 500ml", "Papas fritas clásicas 80g", "Alfajor triple chocolate", "Cerveza rubia lata 473ml". No repitas la marca si ya está en el nombre comercial (Coca-Cola, Sprite).
- marca: la marca comercial (Ej: "Lay's", "Quilmes", "Arcor"). Vacío si no se ve.
- categoria: elegí UNA de esta lista, la más parecida: ${categorias.join(", ") || "Varios"}. Si ninguna encaja, usá "Varios".
- codigo: los números del código de barras si se leen completos y claros en la foto; si no, "".
- Si la foto no muestra un producto, devolvé {"nombre": ""}.`;

  let r: Response;
  try {
    r = await fetch(process.env.IA_API_URL ?? "https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": clave, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: process.env.IA_MODELO ?? "claude-haiku-4-5",
        max_tokens: 300,
        messages: [
          {
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: m[1], data: m[2] } },
              { type: "text", text: instrucciones },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(25000),
    });
  } catch {
    throw new ErrorIA("La IA no respondió a tiempo. Probá de nuevo.", 504);
  }
  const j = await r.json().catch(() => null);
  if (!r.ok) {
    console.error("[IA]", r.status, JSON.stringify(j).slice(0, 500));
    throw new ErrorIA(r.status === 429 || r.status === 529 ? "La IA está saturada, probá en unos segundos" : "No se pudo leer la foto", 502);
  }
  const texto: string = (j?.content ?? []).map((c: { text?: string }) => c.text ?? "").join("");
  const json = texto.match(/\{[\s\S]*\}/)?.[0];
  let d: Record<string, unknown> = {};
  try {
    d = json ? JSON.parse(json) : {};
  } catch {
    d = {};
  }
  const nombre = limpiar(d.nombre);
  if (!nombre) throw new ErrorIA("No se reconoció un producto en la foto. Sacala más cerca, con el frente del envase.", 422);
  const leido = limpiar(d.codigo, 20).replace(/\D/g, "");
  return {
    nombre,
    marca: limpiar(d.marca, 60),
    categoria: limpiar(d.categoria, 40),
    codigo: codigo || (leido.length >= 8 ? leido : ""),
    fuente: "foto",
  };
}

/** GET → si la lectura por foto está activada (hay clave de la IA en el servidor) */
export async function GET() {
  return Response.json({ foto: !!process.env.ANTHROPIC_API_KEY });
}

/**
 * POST { codigo?, imagen?, categorias? }
 *  - sólo codigo → busca en la base pública (gratis)
 *  - imagen (data URL jpeg) → la lee la IA (cuenta para el límite mensual)
 */
export async function POST(req: Request) {
  try {
    const { perfil } = await usuarioDesdeRequest(req, { cualquierPlan: true });
    if (perfil.rol !== "admin") throw new ErrorIA("Sólo el administrador puede cargar productos", 403);
    const body = await req.json().catch(() => ({}));
    const codigo = limpiar(body.codigo, 40);
    const categorias: string[] = Array.isArray(body.categorias) ? body.categorias.slice(0, 80).map((c: unknown) => limpiar(c, 40)).filter(Boolean) : [];

    if (body.imagen) {
      if (!process.env.ANTHROPIC_API_KEY) throw new ErrorIA("La lectura por foto no está activada", 503);
      const { data: com } = await admin().from("comercios").select("plan").eq("id", perfil.comercio_id).maybeSingle();
      const usadas = await contarUso(perfil.comercio_id, com?.plan ?? "basico");
      const s = await identificarFoto(String(body.imagen), categorias, codigo);
      return Response.json({ producto: s, usadas });
    }
    if (!codigo) throw new ErrorIA("Falta el código o la foto");
    return Response.json({ producto: await buscarEnBase(codigo) });
  } catch (e) {
    return respuestaError(e);
  }
}
