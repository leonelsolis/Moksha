"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray, isNull } from "drizzle-orm";

import { db } from "@/db";
import { appointments, clientRecords, clients, clientVisits } from "@/db/schema";
import type { ActionState } from "@/lib/action-state";
import { requireUser } from "@/lib/auth";
import {
  findRecordDefinition,
  findVisitDefinition,
  sanitize,
  sanitizeVisit,
} from "@/lib/client-records";
import { displayName, findDuplicate, getClient } from "@/lib/clients";
import { isValidDateString } from "@/lib/dates";
import {
  MANUAL_NAME_MAX,
  normalizeDni,
  normalizeEmail,
  normalizeName,
  normalizePhone,
  isValidEmail,
} from "@/lib/validation";

/**
 * Alta y edición de fichas de clientas.
 *
 * Todo pide sesión y nada pide ser administración: ver y completar la ficha de
 * quien está sentada en la silla es el trabajo de la profesional, no una tarea
 * de administración. La única excepción es borrar, que sí es de administración
 * porque se lleva puesto el historial entero.
 *
 * La validación es la blanda, la misma de los turnos cargados a mano: lo único
 * obligatorio es el nombre. En el mostrador se anota lo que la clienta dice, y
 * un formulario que exige el DNI para empezar la ficha es un formulario que
 * termina sin completarse.
 */

function ok(message: string): ActionState {
  return { ok: true, message };
}

function error(message: string): ActionState {
  return { ok: false, message };
}

function refresh(clientId?: number) {
  revalidatePath("/admin/clientas");
  if (clientId) revalidatePath(`/admin/clientas/${clientId}`);
}

/** Tope de la nota libre de la ficha. */
const CLIENT_NOTES_MAX = 2000;

type ClientInput = {
  firstName: string;
  lastName: string;
  dni: string;
  phone: string;
  email: string;
  birthdate: string | null;
  notes: string;
};

/**
 * Lee y valida el formulario de datos de la clienta.
 *
 * Devuelve el mensaje de error, no los errores por campo: son seis campos en
 * una tarjeta y el problema siempre es evidente leyendo el mensaje. Los
 * errores por campo son para el formulario público, donde del otro lado hay
 * alguien que no conoce el sistema.
 */
function readClient(formData: FormData): ClientInput | string {
  const read = (key: string) => String(formData.get(key) ?? "");

  const firstName = normalizeName(read("firstName"));
  const lastName = normalizeName(read("lastName"));

  if (!firstName) return "Escribí al menos el nombre.";
  if (firstName.length > MANUAL_NAME_MAX) return "El nombre es demasiado largo.";
  if (lastName.length > MANUAL_NAME_MAX) return "El apellido es demasiado largo.";

  const dni = normalizeDni(read("dni"));
  if (dni && !/^\d{7,9}$/.test(dni)) {
    return "El DNI debe tener entre 7 y 9 números, sin puntos.";
  }

  const phone = normalizePhone(read("phone"));
  if (phone && !/^\+?\d{8,15}$/.test(phone)) {
    return "El teléfono debe tener entre 8 y 15 números.";
  }

  const email = normalizeEmail(read("email"));
  if (email && !isValidEmail(email)) return "Revisá el email, no parece válido.";

  const birthdateRaw = read("birthdate").trim();
  if (birthdateRaw && !isValidDateString(birthdateRaw)) {
    return "Revisá la fecha de nacimiento.";
  }

  return {
    firstName,
    lastName,
    dni,
    phone,
    email,
    birthdate: birthdateRaw || null,
    notes: read("notes").replace(/\r\n/g, "\n").trim().slice(0, CLIENT_NOTES_MAX),
  };
}

/**
 * Crea la ficha y entra directo a ella.
 *
 * Redirige en lugar de volver con un mensaje porque el alta nunca es el final
 * de lo que alguien venía a hacer: se carga a la clienta para completarle algo,
 * y dejarla en la lista obligaría a buscarla de nuevo.
 */
export async function createClient(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();

  const input = readClient(formData);
  if (typeof input === "string") return error(input);

  if (input.dni) {
    const duplicate = await findDuplicate(input.dni, "");
    if (duplicate) {
      return error(
        `Ese DNI ya es de la ficha de ${displayName(duplicate)}. Buscala en la lista en lugar de crear otra.`,
      );
    }
  }

  const [created] = await db
    .insert(clients)
    .values({ ...input, createdByUserId: user.id })
    .returning({ id: clients.id });

  refresh();
  redirect(`/admin/clientas/${created.id}`);
}

export async function updateClient(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireUser();

  const id = Number(formData.get("id"));
  if (!id) return error("Ficha no encontrada.");

  const client = await getClient(id);
  if (!client) return error("Ficha no encontrada.");

  const input = readClient(formData);
  if (typeof input === "string") return error(input);

  if (input.dni && input.dni !== client.dni) {
    const duplicate = await findDuplicate(input.dni, "", id);
    if (duplicate) {
      return error(`Ese DNI ya es de la ficha de ${displayName(duplicate)}.`);
    }
  }

  await db
    .update(clients)
    .set({ ...input, updatedAt: Math.floor(Date.now() / 1000) })
    .where(eq(clients.id, id));

  refresh(id);
  return ok("Datos guardados.");
}

/**
 * Guarda una ficha completa de un rubro.
 *
 * Es un solo `upsert` por ficha y no un guardado por campo: la ficha se lee y
 * se corrige entera, y un autoguardado por casillero convertiría cada tilde
 * mal puesta en un viaje al servidor.
 */
export async function saveRecord(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();

  const clientId = Number(formData.get("clientId"));
  const kind = String(formData.get("kind") ?? "");

  const definition = findRecordDefinition(kind);
  if (!definition) return error("Ficha desconocida.");

  const client = await getClient(clientId);
  if (!client) return error("Ficha no encontrada.");

  const data = sanitize(definition, formData);
  const now = Math.floor(Date.now() / 1000);

  /*
   * `onConflictDoUpdate` sobre el índice único (client_id, kind) resuelve el
   * alta y la edición de una: no hace falta leer antes para saber si la ficha
   * ya existía, y dos pestañas abiertas sobre la misma clienta no pueden
   * terminar creando dos filas del mismo rubro.
   */
  await db
    .insert(clientRecords)
    .values({
      clientId,
      kind,
      data: JSON.stringify(data),
      updatedAt: now,
      updatedByUserId: user.id,
    })
    .onConflictDoUpdate({
      target: [clientRecords.clientId, clientRecords.kind],
      set: {
        data: JSON.stringify(data),
        updatedAt: now,
        updatedByUserId: user.id,
      },
    });

  refresh(clientId);
  return ok(definition.savedMessage);
}

/** Agrega una fila a uno de los cuadros que se llenan visita tras visita. */
export async function addVisit(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();

  const clientId = Number(formData.get("clientId"));
  const kind = String(formData.get("kind") ?? "");

  const definition = findVisitDefinition(kind);
  if (!definition) return error("Cuadro desconocido.");

  const client = await getClient(clientId);
  if (!client) return error("Ficha no encontrada.");

  const date = String(formData.get("date") ?? "").trim();
  if (!isValidDateString(date)) return error("Poné la fecha de la visita.");

  const data = sanitizeVisit(definition, formData);

  // Una fila con fecha y nada más no dice nada y ensucia el historial.
  if (Object.keys(data).length === 0) {
    return error("Completá al menos un dato además de la fecha.");
  }

  await db.insert(clientVisits).values({
    clientId,
    kind,
    date,
    data: JSON.stringify(data),
    createdByUserId: user.id,
  });

  refresh(clientId);
  return ok("Visita anotada.");
}

/**
 * Borra una fila del historial.
 *
 * No pide ser administración: lo normal es que quien la anotó se haya
 * equivocado de clienta o de fecha y lo vea en el momento. Obligar a llamar a
 * alguien con más permisos para arreglar un renglón terminaría en una fila mal
 * cargada que queda para siempre.
 */
export async function deleteVisit(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireUser();

  const id = Number(formData.get("id"));
  const clientId = Number(formData.get("clientId"));
  if (!id) return error("Esa fila ya no está.");

  await db
    .delete(clientVisits)
    .where(and(eq(clientVisits.id, id), eq(clientVisits.clientId, clientId)));

  refresh(clientId);
  return ok("Fila borrada.");
}

/**
 * Adopta turnos viejos que son de esta clienta.
 *
 * Es lo que le da historial a una ficha recién creada. Se vincula lo que la
 * persona eligió de la lista propuesta, nunca todo lo que coincide: la
 * propuesta se arma por DNI o teléfono y esos datos se comparten (una madre
 * que saca el turno con su celular) o se tipean mal.
 *
 * El `IS NULL` en el WHERE no es decorativo: impide robarle un turno a otra
 * ficha que ya lo tenga vinculado, aunque el formulario mande ese id.
 */
export async function linkAppointments(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireUser();

  const clientId = Number(formData.get("clientId"));
  const ids = formData
    .getAll("appointmentIds")
    .map(Number)
    .filter((value) => Number.isInteger(value) && value > 0);

  if (!clientId) return error("Ficha no encontrada.");
  if (ids.length === 0) return error("Elegí al menos un turno.");

  const result = await db
    .update(appointments)
    .set({ clientId })
    .where(and(inArray(appointments.id, ids), isNull(appointments.clientId)));

  refresh(clientId);

  return result.rowsAffected === 0
    ? error("Esos turnos ya estaban vinculados a otra ficha.")
    : ok(
        `${result.rowsAffected} ${result.rowsAffected === 1 ? "turno vinculado" : "turnos vinculados"}.`,
      );
}

/** Desvincula un turno de la ficha. El turno queda intacto. */
export async function unlinkAppointment(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireUser();

  const id = Number(formData.get("id"));
  const clientId = Number(formData.get("clientId"));
  if (!id) return error("Turno no encontrado.");

  await db
    .update(appointments)
    .set({ clientId: null })
    .where(and(eq(appointments.id, id), eq(appointments.clientId, clientId)));

  refresh(clientId);
  return ok("Turno desvinculado.");
}

/**
 * Borra la ficha entera.
 *
 * Esto sí es de administración, y es lo único de este archivo que lo es: se
 * lleva puestas las fichas de todos los rubros y el historial completo, que es
 * justamente lo que no se puede reconstruir. Los turnos no se tocan —vuelven a
 * quedar sueltos, como estaban antes— porque son el registro de algo que
 * efectivamente pasó.
 */
export async function deleteClient(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  if (user.role !== "admin") {
    return error("Solo la administración puede borrar una ficha.");
  }

  const id = Number(formData.get("id"));
  if (!id) return error("Ficha no encontrada.");

  const client = await getClient(id);
  if (!client) return error("Ficha no encontrada.");

  // Primero sueltan los turnos: si fallara el borrado, lo peor que queda es un
  // turno sin ficha, que es el estado normal de todos los turnos de antes.
  await db
    .update(appointments)
    .set({ clientId: null })
    .where(eq(appointments.clientId, id));

  // Las fichas y el historial se van solos por el ON DELETE CASCADE.
  await db.delete(clients).where(eq(clients.id, id));

  refresh();
  redirect("/admin/clientas");
}
