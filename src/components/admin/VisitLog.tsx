import { addVisit, deleteVisit } from "@/app/actions/clients";
import { Icon } from "@/components/Icon";
import { ActionForm, SubmitButton } from "@/components/admin/ActionForm";
import {
  parseRecordData,
  textOf,
  type VisitDefinition,
} from "@/lib/client-records";
import type { ClientVisit } from "@/db/schema";
import { formatDateLong } from "@/lib/dates";

/**
 * Uno de los cuadros que se llenan visita tras visita.
 *
 * Arriba el historial, de lo más nuevo a lo más viejo, y abajo el renglón para
 * anotar lo de hoy. Ese orden es el del uso real: se abre la ficha para mirar
 * qué se le hizo la última vez —y con qué producto— antes de empezar, y recién
 * después se anota.
 *
 * Las filas no se editan, se borran y se vuelven a cargar. Es un registro de lo
 * que pasó: una fila mal cargada se corrige, pero poder editar el historial de
 * meses atrás solo sirve para que deje de ser confiable.
 */

export function VisitLog({
  clientId,
  definition,
  rows,
  today,
}: {
  clientId: number;
  definition: VisitDefinition;
  rows: ClientVisit[];
  /** La fecha de hoy del negocio, para precargar el renglón nuevo. */
  today: string;
}) {
  return (
    <section className="panel overflow-hidden">
      <div className="border-b border-line px-4 py-3">
        <h3 className="text-sm font-medium">{definition.title}</h3>
        <p className="mt-0.5 text-xs text-ink-muted">{definition.hint}</p>
      </div>

      {rows.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line bg-surface-sunken text-left text-xs text-ink-muted">
                <th className="whitespace-nowrap px-4 py-2 font-medium">Fecha</th>
                {definition.columns.map((column) => (
                  <th key={column.name} className="px-3 py-2 font-medium">
                    {column.label}
                  </th>
                ))}
                <th className="px-3 py-2">
                  <span className="sr-only">Borrar</span>
                </th>
              </tr>
            </thead>

            <tbody>
              {rows.map((row) => {
                const data = parseRecordData(row.data);

                return (
                  <tr key={row.id} className="border-b border-line last:border-0">
                    <td className="tabular whitespace-nowrap px-4 py-2 align-top text-ink-soft">
                      {formatDateLong(row.date, true)}
                    </td>

                    {definition.columns.map((column) => (
                      <td
                        key={column.name}
                        className="px-3 py-2 align-top whitespace-pre-line"
                      >
                        {textOf(data, column.name) || "—"}
                      </td>
                    ))}

                    <td className="px-3 py-2 align-top text-right">
                      <ActionForm action={deleteVisit} feedback="none">
                        <input type="hidden" name="id" value={row.id} />
                        <input type="hidden" name="clientId" value={clientId} />
                        <SubmitButton
                          className="btn btn-ghost btn-sm"
                          pendingLabel="…"
                          title="Borrar esta fila"
                        >
                          <Icon name="trash" className="size-3.5" />
                          <span className="sr-only">Borrar la fila</span>
                        </SubmitButton>
                      </ActionForm>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="px-4 py-3 text-sm text-ink-muted">
          Todavía no hay nada anotado acá.
        </p>
      )}

      <ActionForm
        action={addVisit}
        className="border-t border-line bg-surface-sunken p-4"
        resetOnSuccess
        feedback="bottom"
      >
        <input type="hidden" name="clientId" value={clientId} />
        <input type="hidden" name="kind" value={definition.kind} />

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="field-label" htmlFor={`${definition.kind}-date`}>
              Fecha
            </label>
            <input
              id={`${definition.kind}-date`}
              name="date"
              type="date"
              className="input"
              defaultValue={today}
              required
            />
          </div>

          {definition.columns.map((column) => (
            <div
              key={column.name}
              className={column.kind === "textarea" ? "sm:col-span-2" : undefined}
            >
              <label
                className="field-label"
                htmlFor={`${definition.kind}-${column.name}`}
              >
                {column.label}
              </label>

              {column.kind === "textarea" ? (
                <textarea
                  id={`${definition.kind}-${column.name}`}
                  name={column.name}
                  rows={2}
                  className="input"
                  maxLength={column.max ?? 1000}
                />
              ) : (
                <input
                  id={`${definition.kind}-${column.name}`}
                  name={column.name}
                  type="text"
                  className="input"
                  maxLength={column.max ?? 200}
                />
              )}
            </div>
          ))}
        </div>

        <div className="mt-3 flex justify-end">
          <SubmitButton className="btn btn-secondary" pendingLabel="Anotando…">
            <Icon name="plus" className="size-4" />
            {definition.addLabel}
          </SubmitButton>
        </div>
      </ActionForm>
    </section>
  );
}
