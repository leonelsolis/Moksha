import "server-only";

import { and, desc, eq, like, ne, or, sql, type SQL } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

import { db } from "@/db";
import {
  appointments,
  clientRecords,
  clients,
  clientVisits,
  professionals,
  type Client,
} from "@/db/schema";
import { normalizeDni, normalizePhone } from "./validation";

/**
 * Las clientas y sus fichas.
 *
 * Acá están las consultas; qué tiene adentro una ficha lo define
 * src/lib/client-records.ts.
 *
 * Nota sobre permisos: a diferencia de los turnos, las fichas NO están
 * acotadas por profesional. Una clienta es del local y no de quien la atendió
 * la última vez: la que le hace las cejas necesita ver que es alérgica a un
 * producto aunque esa alergia la haya anotado la que le hace las uñas. Lo que
 * sí se controla es que haya sesión, porque una ficha tiene datos de salud.
 */

/**
 * Los acentos que hay que ignorar al buscar un nombre.
 *
 * Buscar "sofi" tiene que encontrar a "Sofía". No lo hace solo: el `lower()`
 * de SQLite es ASCII y no toca la í, así que "sofi" no está dentro de "sofía"
 * y la clienta no aparece. Para quien busca eso es la aplicación rota, porque
 * nadie escribe los acentos en un buscador.
 *
 * No hay `unaccent` en SQLite ni manera de agregarlo en Turso, así que se
 * pliega a mano con `replace` anidados. Son las vocales acentuadas del
 * castellano, la ñ y la ü: alcanza para los nombres que se cargan acá y no
 * necesita ni una columna extra ni mantenerla sincronizada en cada guardado.
 */
const FOLDED: [string, string][] = [
  ["á", "a"],
  ["é", "e"],
  ["í", "i"],
  ["ó", "o"],
  ["ú", "u"],
  ["ü", "u"],
  ["ñ", "n"],
];

/** La misma transformación que `unaccent`, pero sobre lo que se escribió. */
function fold(value: string) {
  let folded = value.toLowerCase();
  for (const [from, to] of FOLDED) folded = folded.replaceAll(from, to);
  return folded;
}

/**
 * La expresión SQL que baja una columna a minúsculas y sin acentos.
 *
 * El `lower()` va primero y las vocales acentuadas se reemplazan después, así
 * que basta con listar las minúsculas: una "Í" ya llegó convertida en "í".
 */
function unaccent(column: SQLiteColumn | SQL) {
  let expression = sql`lower(${column})`;
  for (const [from, to] of FOLDED) {
    expression = sql`replace(${expression}, ${from}, ${to})`;
  }
  return expression;
}

/** Cuántas clientas se listan de una. Más que esto no se lee, se busca. */
export const CLIENTS_PAGE_SIZE = 40;

export type ClientListRow = Client & {
  /** Cuántos turnos tiene vinculados. */
  appointmentCount: number;
  /** El último turno atendido, si hay alguno. */
  lastVisit: string | null;
};

/**
 * Busca clientas por nombre, apellido, DNI o teléfono.
 *
 * El término se prueba contra todo a la vez porque quien busca no se acuerda
 * de qué dato tiene cargado: escribe "sofi" o escribe los últimos números del
 * teléfono y espera encontrarla igual.
 *
 * El teléfono y el DNI se normalizan antes de comparar —sin puntos, espacios
 * ni guiones— porque así están guardados: buscar "11 2345-6789" tiene que
 * encontrar al que está guardado como "1123456789".
 */
export async function searchClients(term: string): Promise<ClientListRow[]> {
  const query = term.trim();

  /*
   * Los turnos de cada clienta se cuentan con una subconsulta y no con un JOIN
   * + GROUP BY: el JOIN multiplicaría las filas y obligaría a agrupar por cada
   * columna de `clients`, que es justo lo que hace que agregar una columna a la
   * tabla rompa la consulta en silencio.
   */
  const appointmentCount = sql<number>`(
    SELECT COUNT(*) FROM ${appointments}
    WHERE ${appointments.clientId} = ${clients.id}
  )`.as("appointment_count");

  const lastVisit = sql<string | null>`(
    SELECT MAX(${appointments.date}) FROM ${appointments}
    WHERE ${appointments.clientId} = ${clients.id}
      AND ${appointments.status} = 'booked'
  )`.as("last_visit");

  const base = db
    .select({
      id: clients.id,
      firstName: clients.firstName,
      lastName: clients.lastName,
      dni: clients.dni,
      phone: clients.phone,
      email: clients.email,
      birthdate: clients.birthdate,
      notes: clients.notes,
      createdAt: clients.createdAt,
      updatedAt: clients.updatedAt,
      createdByUserId: clients.createdByUserId,
      appointmentCount,
      lastVisit,
    })
    .from(clients);

  if (!query) {
    return base
      .orderBy(clients.lastName, clients.firstName)
      .limit(CLIENTS_PAGE_SIZE);
  }

  const text = `%${fold(query)}%`;
  const digits = normalizePhone(query);

  const conditions = [
    like(unaccent(clients.firstName), text),
    like(unaccent(clients.lastName), text),
    like(unaccent(sql`${clients.firstName} || ' ' || ${clients.lastName}`), text),
    like(unaccent(clients.email), text),
  ];

  // Solo si lo que escribieron tiene números: `like '%%'` matchea todo y
  // devolvería la lista entera como si fueran resultados de la búsqueda.
  if (digits) {
    conditions.push(like(clients.phone, `%${digits}%`));
    conditions.push(like(clients.dni, `%${normalizeDni(query)}%`));
  }

  return base
    .where(or(...conditions))
    .orderBy(clients.lastName, clients.firstName)
    .limit(CLIENTS_PAGE_SIZE);
}

export async function getClient(id: number): Promise<Client | null> {
  const [client] = await db.select().from(clients).where(eq(clients.id, id)).limit(1);
  return client ?? null;
}

/** Las fichas cargadas de una clienta, por rubro. */
export async function getClientRecords(clientId: number) {
  const rows = await db
    .select()
    .from(clientRecords)
    .where(eq(clientRecords.clientId, clientId));

  return new Map(rows.map((row) => [row.kind, row]));
}

/**
 * Las filas de los cuadros de visitas, de la más nueva a la más vieja.
 *
 * Van todas juntas en una consulta y se reparten en memoria por cuadro: son
 * pocas por clienta y traerlas en cuatro consultas separadas no cambiaría
 * nada, salvo el número de viajes a la base.
 */
export async function getClientVisits(clientId: number) {
  const rows = await db
    .select()
    .from(clientVisits)
    .where(eq(clientVisits.clientId, clientId))
    .orderBy(desc(clientVisits.date), desc(clientVisits.id));

  const byKind = new Map<string, typeof rows>();
  for (const row of rows) {
    const list = byKind.get(row.kind);
    if (list) list.push(row);
    else byKind.set(row.kind, [row]);
  }

  return byKind;
}

/** Los turnos ya vinculados a esta clienta, del más nuevo al más viejo. */
export async function getClientAppointments(clientId: number) {
  return db
    .select({
      id: appointments.id,
      date: appointments.date,
      startMinute: appointments.startMinute,
      status: appointments.status,
      serviceName: appointments.serviceName,
      notes: appointments.notes,
      professionalName: professionals.name,
    })
    .from(appointments)
    .leftJoin(professionals, eq(appointments.professionalId, professionals.id))
    .where(eq(appointments.clientId, clientId))
    .orderBy(desc(appointments.date), desc(appointments.startMinute))
    .limit(50);
}

/**
 * Turnos que parecen de esta clienta pero todavía no están vinculados.
 *
 * Es el puente con todo lo que ya pasó: los turnos de siempre guardan el DNI y
 * el teléfono sueltos, sin ninguna ficha detrás. Esto los encuentra para poder
 * adoptarlos de una, en lugar de empezar cada ficha con el historial en cero.
 *
 * Se busca por DNI exacto o por teléfono exacto, nunca por nombre: dos "Sofía
 * González" son dos personas distintas, y meter los turnos de una en la ficha
 * de la otra es exactamente el error que no se puede cometer en una ficha con
 * datos de salud. Por eso también se propone y no se vincula solo.
 */
export async function getUnlinkedAppointments(client: Client) {
  const keys = [];
  if (client.dni) keys.push(eq(appointments.dni, client.dni));
  if (client.phone) keys.push(eq(appointments.phone, client.phone));

  // Sin DNI ni teléfono no hay forma segura de reconocerla: no se propone nada.
  if (keys.length === 0) return [];

  return db
    .select({
      id: appointments.id,
      date: appointments.date,
      startMinute: appointments.startMinute,
      status: appointments.status,
      serviceName: appointments.serviceName,
      firstName: appointments.firstName,
      lastName: appointments.lastName,
      professionalName: professionals.name,
    })
    .from(appointments)
    .leftJoin(professionals, eq(appointments.professionalId, professionals.id))
    .where(and(or(...keys), sql`${appointments.clientId} IS NULL`))
    .orderBy(desc(appointments.date))
    .limit(50);
}

/**
 * La ficha que corresponde a un turno, si la hay.
 *
 * Primero por el vínculo explícito y, si no lo tiene, por DNI o teléfono. Es
 * lo que permite que desde la agenda del día se llegue a la ficha de alguien
 * cuyo turno nadie vinculó todavía.
 */
export async function findClientForAppointment(appointmentId: number) {
  const [row] = await db
    .select({
      clientId: appointments.clientId,
      dni: appointments.dni,
      phone: appointments.phone,
    })
    .from(appointments)
    .where(eq(appointments.id, appointmentId))
    .limit(1);

  if (!row) return null;
  if (row.clientId) return getClient(row.clientId);

  const keys = [];
  if (row.dni) keys.push(eq(clients.dni, row.dni));
  if (row.phone) keys.push(eq(clients.phone, row.phone));
  if (keys.length === 0) return null;

  const [client] = await db.select().from(clients).where(or(...keys)).limit(1);
  return client ?? null;
}

/**
 * Si ya hay otra clienta con ese DNI o ese teléfono.
 *
 * El DNI lo garantiza además un índice único en la base; el teléfono no, a
 * propósito: una madre y una hija que comparten el celular son dos clientas
 * distintas y tienen que poder cargarse las dos. Por eso esto devuelve a quién
 * se parece y deja que la pantalla avise, en vez de rechazar el alta.
 */
export async function findDuplicate(
  dni: string,
  phone: string,
  exceptId?: number,
): Promise<Client | null> {
  const keys = [];
  if (dni) keys.push(eq(clients.dni, dni));
  if (phone) keys.push(eq(clients.phone, phone));
  if (keys.length === 0) return null;

  const [client] = await db
    .select()
    .from(clients)
    .where(
      exceptId ? and(or(...keys), ne(clients.id, exceptId)) : or(...keys),
    )
    .limit(1);

  return client ?? null;
}

/** Nombre y apellido para mostrar, sin el espacio de más cuando no hay apellido. */
export function displayName(client: Pick<Client, "firstName" | "lastName">) {
  return [client.firstName, client.lastName].filter(Boolean).join(" ");
}
