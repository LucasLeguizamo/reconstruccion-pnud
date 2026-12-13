"use server";
// Radicar una PQRS (Ley 1755 de 2015, PARAMETROS §25): sin cuenta, con CAPTCHA y tope por conexión; puede ser anónima.
// El contacto va solo a personas_pii (Ley 1581); la PQRS queda encadenada por hash y vence en días hábiles.
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { q } from "@/lib/ch.ts";
import { codigoPqrs, normCelular, radicadoPqrs, validarPqrs, venceHabil, verificarCaptcha, TIPOS_PQRS } from "@/lib/ciudadano.ts";
import { objetivos } from "@/lib/ciudadano-objetivos.ts";
import { ciudadanoActual, secreto } from "@/lib/ciudadano-sesion.ts";
import { canonico, GENESIS, sha256 } from "@/lib/huella.ts";
import { entidadesPqrs } from "@/lib/pqrs.ts";
import { permitirEscrituraPublica } from "@/lib/publico/limites.ts";
import { aCH, insertar, prm, texto } from "@/lib/paneles.ts";

const R = "/pqrs";
function ir(p: Record<string, string>): never { redirect(`${R}?${new URLSearchParams(p).toString()}`); }

export async function radicarPqrs(f: FormData) {
  const h = await headers();
  const ip = h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const e = texto(f.get("e")), o = texto(f.get("o"));
  if (!permitirEscrituraPublica(ip).ok) ir({ e, o, err: "demasiados intentos desde esta conexión; probá en un minuto" });
  const s = secreto();
  if (!verificarCaptcha(texto(f.get("captcha_token")), texto(f.get("captcha")), s, Date.now())) ir({ e, o, err: "la respuesta anti-bots no es correcta o venció" });
  const anonima = f.get("anonima") === "on";
  const d = { tipo: texto(f.get("tipo")), entidad: texto(f.get("entidad")), asunto: texto(f.get("asunto")), descripcion: texto(f.get("descripcion")),
    anonima, correo: anonima ? "" : texto(f.get("correo")), celular: anonima ? "" : texto(f.get("celular")) };
  const errores = validarPqrs({ ...d, entidades: await entidadesPqrs() });
  if (!anonima && f.get("ley1581") !== "on") errores.push("autorizá el tratamiento de tus datos de contacto o marcá que es anónima");
  if (o && e && !(await objetivos(e)).some((x) => x.id === o)) errores.push("el proyecto elegido no existe en esa emergencia");
  if (errores.length) ir({ e, o, err: errores.join("; ") });

  const id = crypto.randomUUID(), ahora = aCH(), rad = radicadoPqrs(id, ahora);
  const { pqrs_plazo_dias } = await prm("*", ["pqrs_plazo_dias"] as const);
  const vence = venceHabil(ahora, pqrs_plazo_dias);
  const yo = anonima ? null : await ciudadanoActual();
  let contacto = "";
  if (!anonima) {
    contacto = `pii-pqrs-${id}`;
    await insertar("personas_pii", [{ id: contacto, relacion: "CONTACTO_PQRS", nombre: texto(f.get("nombre")), email: d.correo, telefono: normCelular(d.celular) ?? "",
      finalidad: "responder la PQRS (Ley 1755 de 2015)", consentimiento_ts: ahora, version: 1 }]);
  }
  const [prev] = await q<{ hash: string }>(`SELECT hash FROM pqrs WHERE version = 1 ORDER BY radicada_ts DESC, id DESC LIMIT 1`);
  const hash_anterior = prev?.hash ?? GENESIS;
  const hash = sha256(`${hash_anterior}|${canonico({ id, radicado: rad, tipo: d.tipo, entidad: d.entidad, objetivo: o, asunto: d.asunto, descripcion: d.descripcion, radicada_ts: ahora })}`);
  await insertar("pqrs", [{ id, radicado: rad, emergencia_id: e, tipo: d.tipo, entidad: d.entidad, objetivo: o, asunto: d.asunto, descripcion: d.descripcion,
    anonima: anonima ? 1 : 0, ciudadano_id: yo?.id ?? "", contacto_pii_id: contacto, estado: "RADICADA", vence, hash, hash_anterior, radicada_ts: ahora, version: 1 }]);
  ir({ v: "listo", radicado: rad, codigo: codigoPqrs(id, s), vence, tipo: TIPOS_PQRS[d.tipo as keyof typeof TIPOS_PQRS], entidad: d.entidad });
}
