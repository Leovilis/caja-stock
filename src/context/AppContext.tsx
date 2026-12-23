"use client";

import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase, errorConfig } from "@/lib/supabase";
import { esErrorDeRed, guardarLocal, leerLocal } from "@/lib/offline";
import type { Caja, Config, Licencia, Modulo, Perfil } from "@/lib/types";
import { CONFIG_DEFAULT, LICENCIA_DEFAULT, diasLicencia, mediosDe, moduloHabilitado, registrarMedios } from "@/lib/types";

interface AppState {
  user: User | null;
  perfil: Perfil | null;
  cargando: boolean;
  esAdmin: boolean;
  config: Config;
  caja: Caja | null; // turno de caja abierto (en tiempo real)
  licencia: Licencia;
  /** ¿El plan incluye este módulo? */
  modulo: (m: Modulo) => boolean;
  /** Días hasta el vencimiento de la licencia (null = sin vencimiento) */
  diasRestantes: number | null;
  /** La licencia venció o el comercio está suspendido: la app queda en modo consulta */
  vencida: boolean;
  /** Administrador general (gestiona los comercios clientes) */
  esSuperadmin: boolean;
  recuperandoClave: boolean; // el usuario entró desde el link "olvidé mi contraseña"
  finRecuperacion: () => void;
  salir: () => Promise<void>;
}

const Ctx = createContext<AppState | null>(null);

/** Usuario de la última sesión guardada en el navegador (para seguir vendiendo si no hay internet) */
function usuarioGuardado(): User | null {
  try {
    const k = Object.keys(localStorage).find((x) => x.startsWith("sb-") && x.endsWith("-auth-token"));
    const s = k ? JSON.parse(localStorage.getItem(k) ?? "null") : null;
    return (s?.user as User) ?? null;
  } catch {
    return null;
  }
}
const sinRed = () => typeof navigator !== "undefined" && !navigator.onLine;

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [cargandoAuth, setCargandoAuth] = useState(true);
  const [cargandoPerfil, setCargandoPerfil] = useState(false);
  const [config, setConfig] = useState<Config>(CONFIG_DEFAULT);
  const [caja, setCaja] = useState<Caja | null>(null);
  const [licencia, setLicencia] = useState<Licencia>(LICENCIA_DEFAULT);
  const [esSuperadmin, setEsSuperadmin] = useState(false);
  const [recuperandoClave, setRecuperando] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data, error }) => {
      // sin internet la sesión no se puede renovar: se sigue con el usuario guardado
      const offline = !data.session && (sinRed() || (error && esErrorDeRed(error)));
      setUser(data.session?.user ?? (offline ? usuarioGuardado() : null));
      setCargandoAuth(false);
    });
    const { data } = supabase.auth.onAuthStateChange((evento, session) => {
      if (evento === "PASSWORD_RECOVERY") setRecuperando(true);
      if (!session && evento !== "SIGNED_OUT" && sinRed() && usuarioGuardado()) return;
      setUser(session?.user ?? null);
      if (!session) {
        // otro usuario puede entrar en la misma pestaña: no arrastrar datos del comercio anterior
        setPerfil(null);
        setConfig(CONFIG_DEFAULT);
        setCaja(null);
        setLicencia(LICENCIA_DEFAULT);
        setEsSuperadmin(false);
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const cargarPerfil = useCallback(async (uid: string) => {
    const [{ data, error }, sa] = await Promise.all([
      supabase.from("perfiles").select("*").eq("id", uid).maybeSingle(),
      supabase.rpc("es_superadmin"),
    ]);
    if (error && esErrorDeRed(error)) {
      // sin internet: el último perfil conocido de este usuario
      const g = leerLocal<{ perfil: Perfil | null; sa: boolean }>("perfil-" + uid);
      setPerfil(g?.perfil ?? null);
      setEsSuperadmin(!!g?.sa);
    } else {
      setPerfil((data as Perfil) ?? null);
      setEsSuperadmin(sa.data === true);
      guardarLocal("perfil-" + uid, { perfil: data ?? null, sa: sa.data === true });
    }
    setCargandoPerfil(false);
  }, []);

  // Perfil (rol) + escucha cambios (ej: el admin te desactiva)
  const uid = user?.id;
  useEffect(() => {
    if (!uid) return;
    setCargandoPerfil(true);
    cargarPerfil(uid);
    const alVolver = () => cargarPerfil(uid);
    window.addEventListener("online", alVolver);
    const ch = supabase
      .channel("perfil-" + uid)
      .on("postgres_changes", { event: "*", schema: "public", table: "perfiles", filter: `id=eq.${uid}` }, () => cargarPerfil(uid))
      .subscribe();
    return () => {
      window.removeEventListener("online", alVolver);
      supabase.removeChannel(ch);
    };
  }, [uid, cargarPerfil]);

  // Configuración, plan del comercio y caja abierta, en vivo
  const activo = !!perfil?.activo;
  const comercioId = perfil?.comercio_id;
  useEffect(() => {
    if (!activo || !comercioId) return;
    const cargarConfig = async () => {
      const { data, error } = await supabase.from("config").select("*").eq("comercio_id", comercioId).maybeSingle();
      const d = error && esErrorDeRed(error) ? leerLocal<Partial<Config>>("config-" + comercioId) : data;
      if (d) setConfig({ ...CONFIG_DEFAULT, ...(d as Partial<Config>) });
      if (data) guardarLocal("config-" + comercioId, data);
    };
    const cargarCaja = async () => {
      const { data, error } = await supabase.from("cajas").select("*").eq("estado", "abierta").maybeSingle();
      if (error && esErrorDeRed(error)) setCaja(leerLocal<Caja | null>("caja-" + comercioId) ?? null);
      else {
        setCaja((data as Caja) ?? null);
        guardarLocal("caja-" + comercioId, data ?? null);
      }
    };
    const cargarLicencia = async () => {
      const { data, error } = await supabase.from("comercios").select("id, nombre, plan, vence, en_prueba, activo, contacto").eq("id", comercioId).maybeSingle();
      const d = error && esErrorDeRed(error) ? leerLocal<Partial<Licencia>>("licencia-" + comercioId) : data;
      if (d) setLicencia({ ...LICENCIA_DEFAULT, ...(d as Partial<Licencia>) });
      if (data) guardarLocal("licencia-" + comercioId, data);
    };
    cargarConfig();
    cargarCaja();
    cargarLicencia();
    const alVolver = () => {
      cargarConfig();
      cargarCaja();
      cargarLicencia();
    };
    window.addEventListener("online", alVolver);
    const ch = supabase
      .channel("global")
      .on("postgres_changes", { event: "*", schema: "public", table: "config" }, cargarConfig)
      .on("postgres_changes", { event: "*", schema: "public", table: "cajas" }, cargarCaja)
      .on("postgres_changes", { event: "*", schema: "public", table: "comercios", filter: `id=eq.${comercioId}` }, cargarLicencia)
      .subscribe();
    return () => {
      window.removeEventListener("online", alVolver);
      supabase.removeChannel(ch);
    };
  }, [activo, comercioId]);

  // nombres de los medios de cobro del comercio para tickets, reportes y caja
  useEffect(() => registrarMedios(mediosDe(config)), [config]);

  // Última actividad (la ve el administrador general en Clientes): al abrir, cada 10 minutos y al volver a la pestaña
  useEffect(() => {
    if (!activo) return;
    const marcar = () => {
      if (document.visibilityState === "visible") supabase.rpc("marcar_actividad").then(() => undefined, () => undefined);
    };
    marcar();
    const t = window.setInterval(marcar, 10 * 60 * 1000);
    document.addEventListener("visibilitychange", marcar);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", marcar);
    };
  }, [activo]);

  const diasRestantes = diasLicencia(licencia);
  const value: AppState = {
    user,
    perfil,
    cargando: cargandoAuth || cargandoPerfil,
    esAdmin: perfil?.rol === "admin" && perfil.activo,
    config,
    caja,
    licencia,
    modulo: (m) => moduloHabilitado(licencia, m),
    diasRestantes,
    vencida: !licencia.activo || (diasRestantes !== null && diasRestantes < 0),
    esSuperadmin,
    recuperandoClave,
    finRecuperacion: () => setRecuperando(false),
    salir: async () => {
      await supabase.auth.signOut();
    },
  };
  if (errorConfig) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <div className="card max-w-md p-6">
          <h2 className="text-lg font-semibold text-rose-600">Falta configurar Supabase</h2>
          <p className="mt-2 text-sm">{errorConfig}</p>
          <p className="mt-3 text-xs text-slate-500">
            Editá el archivo <code>.env.local</code> en la raíz del proyecto y reiniciá <code>npm run dev</code> (Next sólo lee ese archivo al arrancar).
          </p>
        </div>
      </div>
    );
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useApp fuera de AppProvider");
  return c;
}
