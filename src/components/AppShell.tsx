"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ReactNode, useEffect, useRef, useState } from "react";
import {
  BarChart3,
  Boxes,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Receipt,
  Settings,
  ShoppingCart,
  Truck,
  Users,
  Wallet,
  ClipboardList,
  Store,
  X,
  PackagePlus,
  BookOpenCheck,
  Clock,
  Lock,
  Building2,
  KeyRound,
  Banknote,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { useApp } from "@/context/AppContext";
import { MARCA } from "@/lib/marca";
import { Loading } from "./ui";
import { AvisoConexion, RegistrarSW } from "./AvisoConexion";
import { CambiarClaveModal } from "./CambiarClaveModal";
import { useVencimientos } from "@/hooks/useVencimientos";
import { useDeudasProveedores } from "@/hooks/useDeudasProveedores";
import type { Modulo } from "@/lib/types";

const NAV: { href: string; label: string; icon: typeof Store; modulo?: Modulo; admin?: boolean; superadmin?: boolean; grupo: string }[] = [
  { grupo: "Atender", href: "/", label: "Inicio", icon: LayoutDashboard, modulo: "inicio", admin: true },
  { grupo: "Atender", href: "/pos", label: "Punto de venta", icon: ShoppingCart, modulo: "pos" },
  { grupo: "Atender", href: "/caja", label: "Caja", icon: Wallet, modulo: "caja" },
  { grupo: "Atender", href: "/ventas", label: "Ventas", icon: Receipt, modulo: "ventas" },
  { grupo: "Mercadería", href: "/productos", label: "Productos", icon: Package, modulo: "productos" },
  { grupo: "Mercadería", href: "/stock", label: "Stock", icon: Boxes, modulo: "stock", admin: true },
  { grupo: "Mercadería", href: "/compras", label: "Compras", icon: PackagePlus, modulo: "compras", admin: true },
  { grupo: "Mercadería", href: "/proveedores", label: "Proveedores", icon: Truck, modulo: "proveedores", admin: true },
  { grupo: "Mercadería", href: "/pagos", label: "Pagos a proveedores", icon: Banknote, modulo: "compras", admin: true },
  { grupo: "Números", href: "/gastos", label: "Gastos", icon: ClipboardList, modulo: "gastos", admin: true },
  { grupo: "Números", href: "/reportes", label: "Reportes", icon: BarChart3, modulo: "reportes", admin: true },
  { grupo: "Números", href: "/libro", label: "Libro consolidado", icon: BookOpenCheck, modulo: "libro", admin: true },
  { grupo: "Ajustes", href: "/usuarios", label: "Usuarios", icon: Users, modulo: "usuarios", admin: true },
  { grupo: "Ajustes", href: "/configuracion", label: "Configuración", icon: Settings, modulo: "configuracion", admin: true },
  { grupo: "Administración", href: "/clientes", label: "Clientes", icon: Building2, superadmin: true },
];

/** Rutas que sólo puede ver un administrador */
const SOLO_ADMIN = NAV.filter((n) => n.admin).map((n) => n.href);
/** Rutas del administrador general */
const SOLO_SUPERADMIN = NAV.filter((n) => n.superadmin).map((n) => n.href);

/** "2026-11-30" → "30/11/2026" */
const fechaCorta = (iso: string) => iso.split("-").reverse().join("/");

/** Módulo al que pertenece una ruta (o null si no es una sección del menú) */
const moduloDeRuta = (path: string) =>
  NAV.find((n) => (n.href === "/" ? path === "/" : path === n.href || path.startsWith(n.href + "/")))?.modulo ?? null;

export function AppShell({ children }: { children: ReactNode }) {
  const { user, perfil, cargando, esAdmin, salir, caja, config, licencia, modulo, diasRestantes, vencida, esSuperadmin } = useApp();
  const router = useRouter();
  const path = usePathname();
  const [abierto, setAbierto] = useState(false);
  // Menú compacto (sólo íconos) en pantallas grandes; se recuerda en este navegador
  const [compacto, setCompacto] = useState(true);
  useEffect(() => {
    try {
      const v = localStorage.getItem("menu-compacto");
      if (v !== null) setCompacto(v === "1");
    } catch {
      /* sin almacenamiento */
    }
  }, []);
  // Con el menú compacto, al pasar el mouse se despliega encima del contenido
  const [desplegado, setDesplegado] = useState(false);
  const demora = useRef<number>();
  const desplegar = (si: boolean) => {
    window.clearTimeout(demora.current);
    demora.current = window.setTimeout(() => setDesplegado(si), si ? 120 : 180);
  };
  useEffect(() => setDesplegado(false), [path]);
  const alternarMenu = () =>
    setCompacto((c) => {
      try {
        localStorage.setItem("menu-compacto", c ? "0" : "1");
      } catch {
        /* sin almacenamiento */
      }
      return !c;
    });
  const [miClave, setMiClave] = useState(false);
  // Vencimientos para revisar (contador en el menú "Stock")
  const { alertas: alertasVenc } = useVencimientos(!!perfil?.activo && esAdmin && modulo("stock"));
  // Facturas de proveedores vencidas o que vencen en 7 días (contador en "Pagos a proveedores")
  const { alertas: alertasPagos } = useDeudasProveedores(!!perfil?.activo && esAdmin && modulo("compras"));

  useEffect(() => {
    if (!cargando && !user) router.replace("/login");
  }, [cargando, user, router]);

  useEffect(() => {
    if (perfil && !esAdmin && SOLO_ADMIN.includes(path)) router.replace("/pos");
  }, [perfil, esAdmin, path, router]);

  // Secciones que no incluye el plan contratado
  const modRuta = moduloDeRuta(path);
  // sólo cuando ya se cargó el plan del comercio (si no, un F5 en Reportes manda a la caja)
  const fueraDelPlan = !!licencia.id && !!modRuta && !modulo(modRuta);
  useEffect(() => {
    if (perfil && fueraDelPlan) router.replace("/pos");
  }, [perfil, fueraDelPlan, router]);

  // Administrador general sin comercio: sólo administra clientes (no vende)
  const modoAdmin = esSuperadmin && !perfil?.activo;
  useEffect(() => {
    if (cargando || !user) return;
    if (!esSuperadmin && SOLO_SUPERADMIN.includes(path)) router.replace("/pos");
    else if (modoAdmin && !SOLO_SUPERADMIN.includes(path)) router.replace("/clientes");
  }, [cargando, user, esSuperadmin, modoAdmin, path, router]);

  useEffect(() => setAbierto(false), [path]);

  if (cargando || !user) return <Loading />;

  if (!modoAdmin && (!perfil || !perfil.activo)) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <div className="card max-w-sm p-6 text-center">
          <h2 className="text-lg font-semibold">Usuario sin acceso</h2>
          <p className="mt-2 text-sm text-slate-500">
            Tu cuenta ({user.email}) no está habilitada en ningún comercio. Pedile al administrador de tu comercio que te dé de alta o te reactive.
          </p>
          <button className="btn-ghost mt-4" onClick={salir}>
            Cerrar sesión
          </button>
        </div>
      </div>
    );
  }

  const items = modoAdmin
    ? NAV.filter((n) => n.superadmin)
    : NAV.filter((n) => (n.superadmin ? esSuperadmin : (esAdmin || !n.admin) && (!n.modulo || modulo(n.modulo))));
  const esBasico = licencia.plan === "basico";
  const contacto = licencia.contacto || "tu proveedor del sistema";
  // La prueba es una marca del comercio (en Clientes), independiente del plan
  const esPrueba = licencia.en_prueba;
  // WhatsApp para renovar: el número que figure en el contacto del aviso (o el de la marca)
  const telRenovar = (() => {
    const d = (licencia.contacto ?? "").replace(/\D/g, "");
    if (d.length >= 8) return d.startsWith("54") ? d : "549" + d.replace(/^0/, "");
    return MARCA.whatsapp;
  })();
  const botonRenovar = (claro: boolean, texto: string) =>
    telRenovar ? (
      <a
        href={`https://wa.me/${telRenovar}?text=${encodeURIComponent(
          `Hola! Soy de ${licencia.nombre || "mi comercio"}. ${texto}${licencia.vence ? ` (vence el ${fechaCorta(licencia.vence)})` : ""}.`
        )}`}
        target="_blank"
        rel="noreferrer"
        className={`ml-auto shrink-0 self-center whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold ${claro ? "bg-white text-rose-700 hover:bg-rose-50" : "bg-amber-900 text-white hover:bg-amber-950"}`}
      >
        {esPrueba ? "Contratar" : "Renovar"} por WhatsApp
      </a>
    ) : null;
  const quien = esPrueba ? "La prueba" : "La licencia";
  const aviso = modoAdmin ? null : !licencia.activo ? (
    <div className="flex items-start gap-2 bg-rose-600 px-4 py-2 text-sm text-white">
      <Lock size={16} className="mt-0.5 shrink-0" />
      <span>
        <b>El sistema está suspendido para este comercio.</b> Podés consultar todo y cerrar la caja, pero no registrar ventas ni cambios. Contactá a {contacto} para reactivarlo.
      </span>
      {botonRenovar(true, "Quiero reactivar Mostrador")}
    </div>
  ) : vencida ? (
    <div className="flex items-start gap-2 bg-rose-600 px-4 py-2 text-sm text-white">
      <Lock size={16} className="mt-0.5 shrink-0" />
      <span>
        <b>{esPrueba ? "El período de prueba" : "La licencia"} venció el {fechaCorta(licencia.vence!)}.</b> Podés consultar todo y cerrar la caja, pero no registrar ventas ni cambios. Contactá a {contacto} para seguir usándolo.
      </span>
      {botonRenovar(true, esPrueba ? "Quiero contratar Mostrador" : "Quiero renovar Mostrador")}
    </div>
  ) : diasRestantes !== null && diasRestantes <= 7 ? (
    <div className="flex items-start gap-2 bg-amber-100 px-4 py-2 text-sm text-amber-900">
      <Clock size={16} className="mt-0.5 shrink-0" />
      <span>
        {diasRestantes === 0 ? `${quien} vence hoy.` : `${quien} vence en ${diasRestantes} ${diasRestantes === 1 ? "día" : "días"}.`} Para seguir usándolo, contactá a {contacto}.
      </span>
      {botonRenovar(false, esPrueba ? "Quiero contratar Mostrador" : "Quiero renovar Mostrador")}
    </div>
  ) : null;
  const esPOS = path === "/pos";

  // menú agrupado: el encabezado de cada grupo sólo aparece si tiene alguna sección visible
  const grupos = items.reduce<{ grupo: string; items: typeof items }[]>((acc, it) => {
    const g = acc.find((x) => x.grupo === it.grupo);
    if (g) g.items.push(it);
    else acc.push({ grupo: it.grupo, items: [it] });
    return acc;
  }, []);

  const sidebar = (c: boolean) => (
    <nav
      className={`flex h-full flex-col overflow-y-auto overflow-x-hidden bg-noche-950 text-slate-300 ${
        c ? "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden" : "[scrollbar-color:rgba(255,255,255,.15)_transparent] [scrollbar-width:thin]"
      }`}
    >
      <div className={c ? "flex shrink-0 flex-col items-center gap-3 px-2 pb-3 pt-4" : "flex shrink-0 items-center gap-3 px-5 pb-4 pt-5"}>
        <div
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-brand-500 text-slate-900 shadow-[inset_0_-2px_0_rgba(122,83,0,.35)]"
          title={c ? (modoAdmin ? "Mostrador" : config.nombre) : undefined}
        >
          <Store size={19} />
        </div>
        {!c && (
          <div className="min-w-0">
            <div className="truncate text-[15px] font-semibold leading-tight text-white">{modoAdmin ? "Mostrador" : config.nombre}</div>
            <div className="text-xs text-slate-400">{modoAdmin ? "Administración general" : `Mostrador${esBasico ? " · Plan básico" : ""}`}</div>
          </div>
        )}
      </div>
      {!modoAdmin &&
        (c ? (
          <Link
            href="/caja"
            aria-label={caja ? "Caja abierta" : "Caja cerrada"}
            className={`group relative mx-auto mb-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition ${
              caja ? "border-emerald-400/25 bg-emerald-400/10 hover:bg-emerald-400/15" : "border-rose-400/30 bg-rose-500/10 hover:bg-rose-500/15"
            }`}
          >
            <span className={`h-2.5 w-2.5 rounded-full ${caja ? "bg-emerald-300 shadow-[0_0_0_3px_rgba(110,231,183,.22)]" : "bg-rose-400"}`} />
          </Link>
        ) : (
          <Link
            href="/caja"
            className={`mx-4 mb-2 flex items-center gap-2 rounded-lg border px-3 py-2 text-[13px] transition ${
              caja ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-100 hover:bg-emerald-400/15" : "border-rose-400/30 bg-rose-500/10 text-rose-200 hover:bg-rose-500/15"
            }`}
          >
            <span className={`h-2 w-2 shrink-0 rounded-full ${caja ? "bg-emerald-300 shadow-[0_0_0_3px_rgba(110,231,183,.22)]" : "bg-rose-400"}`} />
            <span className="font-medium">{caja ? "Caja abierta" : "Caja cerrada"}</span>
            {diasRestantes !== null && (
              <span className={`ml-auto text-[11px] ${diasRestantes < 0 ? "text-rose-300" : "text-slate-400"}`}>
                {diasRestantes < 0 ? "Licencia vencida" : `${esPrueba ? "Prueba" : "Hasta"} ${fechaCorta(licencia.vence!).slice(0, 5)}`}
              </span>
            )}
          </Link>
        ))}
      <div className={`flex-1 pb-3 ${c ? "px-2" : "px-3"}`}>
        {grupos.map(({ grupo, items: its }, gi) => (
          <div key={grupo} className={c ? (gi ? "mt-2 border-t border-white/[.08] pt-2" : "mt-2") : "mt-3"}>
            {!c && <div className="px-3 pb-1 text-[11px] font-medium text-slate-500">{grupo}</div>}
            <div className="space-y-px">
              {its.map(({ href, label, icon: Icon }) => {
                const activo = href === "/" ? path === "/" : path.startsWith(href);
                const badge =
                  href === "/pagos" && alertasPagos > 0
                    ? { n: alertasPagos, cls: "bg-amber-400 text-noche-950", t: "Facturas de proveedores vencidas o por vencer" }
                    : href === "/stock" && alertasVenc > 0
                      ? { n: alertasVenc, cls: "bg-rose-500 text-white", t: "Vencimientos para revisar" }
                      : null;
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={activo ? "page" : undefined}
                    aria-label={c ? label : undefined}
                    className={`group relative flex items-center rounded-lg text-sm transition ${c ? "mx-auto h-9 w-10 justify-center" : "gap-3 px-3 py-[7px]"} ${
                      activo ? "bg-white/[.07] font-medium text-white" : "text-slate-300 hover:bg-white/[.04] hover:text-white"
                    }`}
                  >
                    {activo && <span className={`absolute left-0 w-[3px] rounded-full bg-brand-300 ${c ? "inset-y-2" : "inset-y-1.5"}`} />}
                    <Icon size={c ? 19 : 17} className={activo ? "text-brand-300" : "text-slate-400 group-hover:text-slate-200"} />
                    {!c && label}
                    {badge &&
                      (c ? (
                        <span className={`absolute -right-0.5 -top-0.5 min-w-[16px] rounded-full px-1 text-center text-[10px] font-semibold leading-4 ${badge.cls}`}>
                          {badge.n}
                        </span>
                      ) : (
                        <span className={`ml-auto rounded-full px-1.5 text-[10px] font-semibold ${badge.cls}`} title={badge.t}>
                          {badge.n}
                        </span>
                      ))}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {c ? (
        <div className="flex shrink-0 flex-col items-center gap-0.5 border-t border-white/[.08] px-2 py-2.5">
          <div
            className="mb-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-noche-700 text-xs font-semibold text-white"
            title={modoAdmin ? user.email ?? "" : `${perfil!.nombre} (${perfil!.rol})`}
          >
            {(modoAdmin ? user.email ?? "A" : perfil!.nombre).slice(0, 1).toUpperCase()}
          </div>
          {(esAdmin || modoAdmin) && (
            <button onClick={() => setMiClave(true)} aria-label="Cambiar mi contraseña" className="group relative flex h-8 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[.04] hover:text-white">
              <KeyRound size={16} />
            </button>
          )}
          <button onClick={salir} aria-label="Cerrar sesión" className="group relative flex h-8 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[.04] hover:text-white">
            <LogOut size={16} />
          </button>
          <button onClick={alternarMenu} aria-label="Dejar el menú abierto" className="group relative hidden h-8 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[.04] hover:text-white lg:flex">
            <PanelLeftOpen size={16} />
          </button>
        </div>
      ) : (
        <div className="shrink-0 border-t border-white/[.08] p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-noche-700 text-xs font-semibold text-white">
              {(modoAdmin ? user.email ?? "A" : perfil!.nombre).slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-medium text-white">{modoAdmin ? user.email : perfil!.nombre}</div>
              <div className="text-xs capitalize text-slate-400">{modoAdmin ? "Administrador general" : perfil!.rol}</div>
            </div>
          </div>
          <div className="mt-3 flex flex-col gap-1.5">
            {(esAdmin || modoAdmin) && (
              <button onClick={() => setMiClave(true)} className="flex items-center gap-2 text-xs text-slate-400 hover:text-white">
                <KeyRound size={14} /> Cambiar mi contraseña
              </button>
            )}
            <button onClick={salir} className="flex items-center gap-2 text-xs text-slate-400 hover:text-white">
              <LogOut size={14} /> Cerrar sesión
            </button>
            <button onClick={alternarMenu} className="hidden items-center gap-2 text-xs text-slate-400 hover:text-white lg:flex">
              <PanelLeftClose size={14} /> {compacto ? "Dejar el menú abierto" : "Achicar el menú (sólo íconos)"}
            </button>
          </div>
        </div>
      )}
    </nav>
  );

  return (
    <div className="flex min-h-screen">
      <aside
        className={`fixed inset-y-0 left-0 z-40 hidden overflow-hidden transition-[width,box-shadow] duration-150 lg:block ${
          compacto && !desplegado ? "w-[68px]" : "w-60"
        } ${compacto && desplegado ? "shadow-[8px_0_32px_rgba(10,24,22,.35)]" : ""}`}
        onMouseEnter={() => compacto && desplegar(true)}
        onMouseLeave={() => compacto && desplegar(false)}
        onFocus={() => compacto && desplegar(true)}
        onBlur={(e) => compacto && !e.currentTarget.contains(e.relatedTarget as Node) && desplegar(false)}
      >
        <div className={`h-full ${compacto && !desplegado ? "w-[68px]" : "w-60"}`}>{sidebar(compacto && !desplegado)}</div>
      </aside>
      {abierto && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-950/60" onClick={() => setAbierto(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 overflow-y-auto">{sidebar(false)}</aside>
          <button className="absolute right-4 top-4 text-white" onClick={() => setAbierto(false)}>
            <X />
          </button>
        </div>
      )}
      <div className={`flex min-w-0 flex-1 flex-col ${compacto ? "lg:pl-[68px]" : "lg:pl-60"}`}>
        <header className="sticky top-0 z-30 flex items-center gap-3 bg-noche-950 px-4 py-3 text-white lg:hidden">
          <button onClick={() => setAbierto(true)} aria-label="Menú">
            <Menu />
          </button>
          <span className="font-semibold">{modoAdmin ? "Administración general" : config.nombre}</span>
        </header>
        {aviso}
        {!modoAdmin && perfil?.comercio_id && <AvisoConexion comercioId={perfil.comercio_id} />}
        <main className={esPOS ? "flex-1 p-3 lg:p-4" : "flex-1 p-4 lg:p-8"}>{children}</main>
      </div>
      <CambiarClaveModal email={miClave ? user.email ?? null : null} propia onClose={() => setMiClave(false)} />
      <RegistrarSW />
    </div>
  );
}
