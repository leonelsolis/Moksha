import Link from "next/link";
import { notFound } from "next/navigation";

import {
  deleteClient,
  linkAppointments,
  unlinkAppointment,
  updateClient,
} from "@/app/actions/clients";
import { Icon } from "@/components/Icon";
import { ActionForm, SubmitButton } from "@/components/admin/ActionForm";
import { RecordForm } from "@/components/admin/RecordForm";
import { VisitLog } from "@/components/admin/VisitLog";
import { db } from "@/db";
import { adminUsers } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import {
  findVisitDefinition,
  parseRecordData,
  RECORD_DEFINITIONS,
} from "@/lib/client-records";
import {
  displayName,
  getClient,
  getClientAppointments,
  getClientRecords,
  getClientVisits,
  getUnlinkedAppointments,
} from "@/lib/clients";
import { formatDateLong, formatMinute, nowInTz } from "@/lib/dates";
import { getSettings } from "@/lib/settings";

/**
 * La ficha completa de una clienta.
 *
 * El orden de la pantalla es el de la consulta real, no el del papel: primero
 * quién es y cómo contactarla, enseguida los datos de salud —que es lo que
 * condiciona si se puede hacer el servicio y con qué—, después la ficha de
 * cada rubro con su historial, y al final los turnos.
 *
 * Los datos de salud van arriba y siempre desplegados a propósito. En el papel
 * están en un recuadro de la ficha de uñas; acá tienen que verse sin abrir
 * nada, porque el costo de no leerlos es una reacción en la piel de alguien.
 */

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ id: string }>;
};

export async function generateMetadata({ params }: Props) {
  const { id } = await params;
  const client = await getClient(Number(id));
  return { title: client ? displayName(client) : "Ficha" };
}

export default async function ClientPage({ params }: Props) {
  const account = await requireUser();

  const { id } = await params;
  const clientId = Number(id);
  if (!Number.isInteger(clientId) || clientId <= 0) notFound();

  const client = await getClient(clientId);
  if (!client) notFound();

  const [settings, records, visits, appointments, unlinked, users] =
    await Promise.all([
      getSettings(),
      getClientRecords(clientId),
      getClientVisits(clientId),
      getClientAppointments(clientId),
      getUnlinkedAppointments(client),
      db
        .select({
          id: adminUsers.id,
          displayName: adminUsers.displayName,
          username: adminUsers.username,
        })
        .from(adminUsers),
    ]);

  const today = nowInTz(settings.timezone).date;
  const userById = new Map(users.map((user) => [user.id, user]));

  /** "Actualizada el 3 de marzo por Sofi", para el encabezado de cada ficha. */
  const updatedLabel = (kind: string) => {
    const record = records.get(kind);
    if (!record) return null;

    const who = record.updatedByUserId
      ? userById.get(record.updatedByUserId)
      : null;

    const name = who?.displayName || who?.username;
    const date = formatDateLong(
      new Date(record.updatedAt * 1000).toISOString().slice(0, 10),
      true,
    );

    return name ? `Actualizada el ${date} por ${name}` : `Actualizada el ${date}`;
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            href="/admin/clientas"
            className="inline-flex items-center gap-1 text-xs text-ink-soft underline-offset-4 hover:text-ink hover:underline"
          >
            <Icon name="chevronLeft" className="size-3.5" />
            Clientas
          </Link>

          <h1 className="mt-1 text-xl font-semibold tracking-tight">
            {displayName(client)}
          </h1>

          <p className="tabular mt-0.5 text-sm text-ink-soft">
            {[
              client.phone,
              client.dni ? `DNI ${client.dni}` : "",
              client.email,
            ]
              .filter(Boolean)
              .join(" · ") || "Sin datos de contacto cargados"}
          </p>
        </div>

        {client.phone ? (
          <a
            href={`https://wa.me/${client.phone.replace(/\D/g, "")}`}
            target="_blank"
            rel="noreferrer"
            className="btn btn-secondary btn-sm"
          >
            <Icon name="chat" className="size-4" />
            WhatsApp
          </a>
        ) : null}
      </div>

      {/* ── Datos de la persona ──────────────────────────────────────── */}

      <details className="panel overflow-hidden">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 hover:bg-surface-sunken">
          <h2 className="text-sm font-medium">Datos de contacto</h2>
          <Icon name="edit" className="size-4 text-ink-muted" />
        </summary>

        <ActionForm
          action={updateClient}
          className="border-t border-line p-4"
          feedback="bottom"
        >
          <input type="hidden" name="id" value={client.id} />

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="field-label" htmlFor="firstName">
                Nombre
              </label>
              <input
                id="firstName"
                name="firstName"
                type="text"
                className="input"
                defaultValue={client.firstName}
                required
                maxLength={120}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="lastName">
                Apellido
              </label>
              <input
                id="lastName"
                name="lastName"
                type="text"
                className="input"
                defaultValue={client.lastName}
                maxLength={120}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="phone">
                Celular
              </label>
              <input
                id="phone"
                name="phone"
                type="tel"
                inputMode="tel"
                className="input"
                defaultValue={client.phone}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="dni">
                DNI
              </label>
              <input
                id="dni"
                name="dni"
                type="text"
                inputMode="numeric"
                className="input"
                defaultValue={client.dni}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="birthdate">
                Fecha de nacimiento
              </label>
              <input
                id="birthdate"
                name="birthdate"
                type="date"
                className="input"
                defaultValue={client.birthdate ?? ""}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="email">
                Email
              </label>
              <input
                id="email"
                name="email"
                type="email"
                className="input"
                defaultValue={client.email}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="field-label" htmlFor="notes">
                Notas
              </label>
              <textarea
                id="notes"
                name="notes"
                rows={3}
                className="input"
                defaultValue={client.notes}
                maxLength={2000}
              />
              <p className="mt-1 text-xs text-ink-muted">
                Lo que no entra en ningún casillero: cómo le gusta que la
                atiendan, con quién viene, lo que sea útil saber antes.
              </p>
            </div>
          </div>

          <div className="mt-4 flex justify-end">
            <SubmitButton>Guardar datos</SubmitButton>
          </div>
        </ActionForm>
      </details>

      {/* ── Las fichas, cada una con sus cuadros de visitas ───────────── */}

      {RECORD_DEFINITIONS.map((definition) => (
        <div key={definition.kind} className="space-y-3">
          <RecordForm
            clientId={client.id}
            definition={definition}
            data={parseRecordData(records.get(definition.kind)?.data)}
            updatedLabel={updatedLabel(definition.kind)}
          />

          {definition.visitKinds.map((kind) => {
            const visitDefinition = findVisitDefinition(kind);
            if (!visitDefinition) return null;

            return (
              <VisitLog
                key={kind}
                clientId={client.id}
                definition={visitDefinition}
                rows={visits.get(kind) ?? []}
                today={today}
              />
            );
          })}
        </div>
      ))}

      {/* ── Turnos ───────────────────────────────────────────────────── */}

      <section className="panel overflow-hidden">
        <div className="border-b border-line px-4 py-3">
          <h2 className="text-sm font-medium">Turnos</h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Los turnos vinculados a esta ficha. Vincularlos no cambia nada del
            turno: es lo que arma el historial de la clienta.
          </p>
        </div>

        {appointments.length === 0 ? (
          <p className="px-4 py-3 text-sm text-ink-muted">
            Todavía no hay ningún turno vinculado.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {appointments.map((appointment) => (
              <li
                key={appointment.id}
                className="flex items-center justify-between gap-3 px-4 py-2.5"
              >
                <div className="min-w-0">
                  <p className="tabular text-sm">
                    {formatDateLong(appointment.date, true)} ·{" "}
                    {formatMinute(appointment.startMinute)}
                    {appointment.status !== "booked" ? (
                      <span className="ml-2 text-xs text-ink-muted">
                        (no se atendió)
                      </span>
                    ) : null}
                  </p>
                  <p className="truncate text-xs text-ink-muted">
                    {[appointment.serviceName, appointment.professionalName]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>

                <ActionForm action={unlinkAppointment} feedback="none">
                  <input type="hidden" name="id" value={appointment.id} />
                  <input type="hidden" name="clientId" value={client.id} />
                  <SubmitButton
                    className="btn btn-ghost btn-sm"
                    pendingLabel="…"
                    title="Sacar este turno de la ficha"
                  >
                    <Icon name="slash" className="size-3.5" />
                    <span className="sr-only">Desvincular el turno</span>
                  </SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ul>
        )}

        {/*
          Lo que vuelve útil una ficha recién creada: los turnos que ya están
          en la agenda con el mismo DNI o el mismo teléfono. Se proponen y se
          eligen a mano porque esos datos se comparten y se tipean mal, y meter
          el historial de otra persona en una ficha con datos de salud es el
          error que no se puede cometer acá.
        */}
        {unlinked.length > 0 ? (
          <ActionForm
            action={linkAppointments}
            className="border-t border-line bg-surface-sunken p-4"
            feedback="bottom"
          >
            <input type="hidden" name="clientId" value={client.id} />

            <p className="text-sm font-medium">
              Turnos que podrían ser de esta clienta
            </p>
            <p className="mb-2 mt-0.5 text-xs text-ink-muted">
              Coinciden en DNI o teléfono y no están en ninguna ficha. Marcá los
              que sean de ella.
            </p>

            <ul className="space-y-1">
              {unlinked.map((appointment) => (
                <li key={appointment.id}>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      name="appointmentIds"
                      value={appointment.id}
                      className="accent-accent"
                    />
                    <span className="tabular">
                      {formatDateLong(appointment.date, true)}
                    </span>
                    <span className="truncate text-xs text-ink-muted">
                      {[
                        `${appointment.firstName} ${appointment.lastName}`.trim(),
                        appointment.serviceName,
                        appointment.professionalName,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </label>
                </li>
              ))}
            </ul>

            <div className="mt-3 flex justify-end">
              <SubmitButton className="btn btn-secondary">
                Vincular los marcados
              </SubmitButton>
            </div>
          </ActionForm>
        ) : null}
      </section>

      {/* ── Borrar ───────────────────────────────────────────────────── */}

      {account.role === "admin" ? (
        <details className="panel overflow-hidden">
          <summary className="cursor-pointer list-none px-4 py-3 text-sm text-ink-soft hover:bg-surface-sunken">
            Borrar esta ficha
          </summary>

          <ActionForm action={deleteClient} className="border-t border-line p-4">
            <input type="hidden" name="id" value={client.id} />

            <p className="text-sm text-ink-soft">
              Se borran los datos, las fichas de todos los rubros y el historial
              de visitas. No se puede deshacer. Los turnos no se tocan: quedan
              en la agenda, sin ficha.
            </p>

            <div className="mt-3 flex justify-end">
              <SubmitButton className="btn btn-danger" pendingLabel="Borrando…">
                Borrar la ficha de {displayName(client)}
              </SubmitButton>
            </div>
          </ActionForm>
        </details>
      ) : null}
    </div>
  );
}
