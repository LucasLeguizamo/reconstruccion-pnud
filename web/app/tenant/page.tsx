// Ingreso de validadores (ADR 0009): mismo login de PIN de ADR 0002, filtrado a los roles de control y con su entidad.
import { Suspense } from "react";
import { io } from "next/cache";
import { usuariosDemo, usuarioActual } from "@/lib/sesion.ts";
import { q } from "@/lib/ch.ts";
import { Encabezado } from "@/components/panel";
import { Entrar } from "../login/formulario";

const ROLES_TENANT = new Set(["COORDINADOR", "APROBADOR", "REVISOR_COMPRAS", "RECEPTOR", "PAGADOR", "SUPERVISOR", "COMUNICACIONES", "CONTROL"]);

export default function Page() {
  return (
    <main className="w-full">
      <Encabezado antetitulo="Validadores · PNUD, UNGRD y Contraloría" titulo="Ingreso de validadores"
        bajada="Elegí tu usuario y escribí el PIN de demo 1234. Contraloría (CONTROL) entra en solo lectura. Producción: OIDC con MFA (ADR 0002).">
        <Suspense fallback={<p className="text-white/80">Leyendo roles vigentes…</p>}><Lista /></Suspense>
      </Encabezado>
    </main>
  );
}

async function Lista() {
  await io();
  const [usuarios, actual, entidades] = await Promise.all([usuariosDemo(), usuarioActual(),
    q<{ usuario_id: string; entidad: string }>(`SELECT usuario_id, entidad FROM usuarios_entidad_vigente`)]);
  const ent = new Map(entidades.map((x) => [x.usuario_id, x.entidad]));
  const del = usuarios.filter((u) => u.roles.some((r) => ROLES_TENANT.has(r.rol)));
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {del.map((u) => (
        <Entrar key={u.id} id={u.id} nombre={`${u.nombre} · ${ent.get(u.id) ?? "sin entidad"}`} actual={actual?.id === u.id} volver="/tenant/panel"
          roles={u.roles.map((r) => `${r.rol}${r.emergencia_id === "*" ? "" : ` · ${r.emergencia_id}`}`)} />
      ))}
    </div>
  );
}
