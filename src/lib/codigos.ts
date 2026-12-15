/**
 * Códigos internos para productos sin código de barras.
 * Formato: prefijo de la categoría + número correlativo → GAS-0001, GOL-0012, VAR-0003.
 */

/** "Gaseosas" → "GAS", "Golosinas y chocolates" → "GOL", "Lácteos" → "LAC". Sin categoría → "VAR". */
export function prefijoCategoria(categoria: string): string {
  const letras =
    (categoria ?? "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toUpperCase()
      .replace(/[^A-Z0-9 ]/g, " ")
      .trim()
      .split(/\s+/)[0] ?? "";
  return (letras.slice(0, 3) || "VAR").padEnd(3, "X");
}

/**
 * Próximos códigos libres para una categoría, mirando los que ya existen (y los que se reservan en la misma carga).
 * Se cuenta por prefijo, así dos categorías con el mismo prefijo nunca repiten número.
 */
export function siguienteCodigo(
  categoria: string,
  existentes: Iterable<string>,
): string {
  const pre = prefijoCategoria(categoria);
  const re = new RegExp(`^${pre}-(\\d+)$`);
  let max = 0;
  for (const c of existentes) {
    const m = (c ?? "").toUpperCase().match(re);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${pre}-${String(max + 1).padStart(4, "0")}`;
}
