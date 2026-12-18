import Link from "next/link";

import { createClient } from "@/app/actions/clients";
import { Icon } from "@/components/Icon";
import { ActionForm, SubmitButton } from "@/components/admin/ActionForm";
import { requireUser } from "@/lib/auth";
import {
  CLIENTS_PAGE_SIZE,
  displayName,
  searchClients,
} from "@/lib/clients";
import { formatDateLong } from "@/lib/dates";

/**
 * Las fichas de clientas.
 *
 * La pantalla está armada alrededor de la búsqueda y no del listado: con el
 * tiempo son cientos de fichas y nadie entra acá a recorrerlas, entra a
 * encontrar a la que tiene sentada enfrente. Por eso el buscador está arriba y
 * enfocado, y el listado es apenas las últimas cargadas.
 *
 * El alta está abajo y plegada: crear una ficha nueva es lo que menos pasa, y
 * un formulario desplegado sobre la lista invita a cargar de nuevo a alguien
 * que ya estaba.
 */

export const dynamic = "force-dynamic";

export const metadata = { title: "Clientas" };

type Props = {
  searchParams: Promise<{ q?: string }>;
};

export default async function ClientsPage({ searchParams }: Props) {
  await requireUser();

  const { q = "" } = await searchParams;
  const term = q.trim();
  const rows = await searchClients(term);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Clientas</h1>
        <p className="mt-0.5 text-sm text-ink-soft">
          La ficha de cada una: salud, diagnóstico, medidas y qué se le hizo
          cada vez.
        </p>
      </div>

      {/* Un GET y no un server action: así la búsqueda queda en la URL y se
          puede compartir, recargar o volver atrás sin perderla. */}
      <form method="get" className="flex gap-2">
        <div className="relative flex-1">
          <Icon
            name="search"
            className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
          />
          <input
            name="q"
            type="search"
            className="input pl-8"
            placeholder="Nombre, apellido, DNI o teléfono"
            defaultValue={term}
            aria-label="Buscar una clienta"
          />
        </div>

        <button type="submit" className="btn btn-secondary">
          Buscar
        </button>
      </form>

      <section className="panel overflow-hidden">
        <div className="flex items-baseline justify-between gap-3 border-b border-line px-4 py-3">
          <h2 className="text-sm font-medium">
            {term ? "Resultados" : "Últimas fichas"}
          </h2>
          <p className="text-xs text-ink-muted">
            {rows.length === 0
              ? "Ninguna"
              : rows.length === 1
                ? "1 ficha"
                : `${rows.length} fichas${rows.length === CLIENTS_PAGE_SIZE ? " o más" : ""}`}
          </p>
        </div>

        {rows.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-ink-muted">
            {term
              ? "No hay ninguna ficha que coincida. Si es la primera vez que viene, cargala abajo."
              : "Todavía no hay fichas cargadas."}
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((client) => (
              <li key={client.id}>
                <Link
                  href={`/admin/clientas/${client.id}`}
                  className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-surface-sunken"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {displayName(client)}
                    </p>
                    <p className="tabular mt-0.5 truncate text-xs text-ink-muted">
                      {[
                        client.phone,
                        client.dni ? `DNI ${client.dni}` : "",
                      ]
                        .filter(Boolean)
                        .join(" · ") || "Sin datos de contacto"}
                    </p>
                  </div>

                  <div className="shrink-0 text-right">
                    {client.lastVisit ? (
                      <p className="text-xs text-ink-soft">
                        Última: {formatDateLong(client.lastVisit, true)}
                      </p>
                    ) : null}
                    <p className="text-xs text-ink-muted">
                      {client.appointmentCount === 0
                        ? "Sin turnos vinculados"
                        : client.appointmentCount === 1
                          ? "1 turno"
                          : `${client.appointmentCount} turnos`}
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <details className="panel overflow-hidden">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium hover:bg-surface-sunken">
          <Icon name="plus" className="size-4 text-ink-muted" />
          Cargar una clienta nueva
        </summary>

        <ActionForm action={createClient} className="border-t border-line p-4">
          <p className="mb-4 text-xs text-ink-muted">
            Lo único obligatorio es el nombre. El resto se completa cuando se
            tenga: la ficha sirve igual con lo que haya.
          </p>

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
                required
                maxLength={120}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="lastName">
                Apellido
                <span className="ml-1 font-normal text-ink-muted">(opcional)</span>
              </label>
              <input
                id="lastName"
                name="lastName"
                type="text"
                className="input"
                maxLength={120}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="phone">
                Celular
                <span className="ml-1 font-normal text-ink-muted">(opcional)</span>
              </label>
              <input
                id="phone"
                name="phone"
                type="tel"
                inputMode="tel"
                className="input"
              />
            </div>

            <div>
              <label className="field-label" htmlFor="dni">
                DNI
                <span className="ml-1 font-normal text-ink-muted">(opcional)</span>
              </label>
              <input
                id="dni"
                name="dni"
                type="text"
                inputMode="numeric"
                className="input"
              />
            </div>

            <div>
              <label className="field-label" htmlFor="birthdate">
                Fecha de nacimiento
                <span className="ml-1 font-normal text-ink-muted">(opcional)</span>
              </label>
              <input id="birthdate" name="birthdate" type="date" className="input" />
            </div>

            <div>
              <label className="field-label" htmlFor="email">
                Email
                <span className="ml-1 font-normal text-ink-muted">(opcional)</span>
              </label>
              <input id="email" name="email" type="email" className="input" />
            </div>
          </div>

          <div className="mt-4 flex justify-end">
            <SubmitButton pendingLabel="Creando…">Crear la ficha</SubmitButton>
          </div>
        </ActionForm>
      </details>
    </div>
  );
}
