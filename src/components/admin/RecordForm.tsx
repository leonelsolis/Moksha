import { saveRecord } from "@/app/actions/clients";
import { Icon } from "@/components/Icon";
import { ActionForm, SubmitButton } from "@/components/admin/ActionForm";
import {
  cellFieldName,
  isEmpty,
  listOf,
  otherFieldName,
  OTHER_VALUE,
  textOf,
  type RecordData,
  type RecordDefinition,
  type RecordField,
} from "@/lib/client-records";

/**
 * Una ficha de un rubro, dibujada a partir de su definición.
 *
 * No sabe nada de uñas ni de cejas: recorre las secciones y los campos que le
 * pasan y los dibuja. Agregar un casillero a una ficha es tocar
 * src/lib/client-records.ts y nada más; este archivo no se entera.
 *
 * Es un componente de servidor a propósito. Los campos son inputs comunes sin
 * estado —lo que se escribe lo guarda el navegador hasta que se envía—, así que
 * no hay nada que manejar en el cliente salvo el envío, que ya resuelve
 * `ActionForm`. Una ficha de cuarenta casilleros convertida en estado de React
 * sería cuarenta renders por cada tilde, a cambio de nada.
 */

export function RecordForm({
  clientId,
  definition,
  data,
  updatedLabel,
}: {
  clientId: number;
  definition: RecordDefinition;
  data: RecordData;
  /** "Actualizada el 3 de marzo por Sofi", si ya se guardó alguna vez. */
  updatedLabel: string | null;
}) {
  const empty = isEmpty(data);

  return (
    <details className="panel overflow-hidden" open={!empty || definition.alwaysOpen}>
      <summary className="group flex cursor-pointer list-none items-center justify-between gap-3 border-b border-line px-4 py-3 hover:bg-surface-sunken">
        <div className="min-w-0">
          <h2 className="text-sm font-medium">{definition.title}</h2>
          <p className="mt-0.5 truncate text-xs text-ink-muted">
            {updatedLabel ?? "Sin completar"}
          </p>
        </div>

        <Icon
          name="chevronDown"
          className="size-4 shrink-0 text-ink-muted transition-transform group-open:rotate-180"
        />
      </summary>

      <ActionForm action={saveRecord} className="p-4" feedback="bottom">
        <input type="hidden" name="clientId" value={clientId} />
        <input type="hidden" name="kind" value={definition.kind} />

        <p className="mb-4 text-xs text-ink-muted">{definition.hint}</p>

        <div className="space-y-5">
          {definition.sections.map((section) => (
            <section key={section.title}>
              <h3 className="eyebrow">{section.title}</h3>
              {section.hint ? (
                <p className="mb-2 mt-0.5 text-xs text-ink-muted">{section.hint}</p>
              ) : null}

              <div className="mt-2 space-y-3">
                {section.fields.map((field) => (
                  <RecordFieldInput key={field.name} field={field} data={data} />
                ))}
              </div>
            </section>
          ))}
        </div>

        <div className="mt-5 flex justify-end border-t border-line pt-4">
          <SubmitButton>{definition.saveLabel}</SubmitButton>
        </div>
      </ActionForm>
    </details>
  );
}

function RecordFieldInput({
  field,
  data,
}: {
  field: RecordField;
  data: RecordData;
}) {
  switch (field.kind) {
    case "text":
    case "date":
      return (
        <div className="sm:max-w-sm">
          <label className="field-label" htmlFor={field.name}>
            {field.label}
          </label>
          <input
            id={field.name}
            name={field.name}
            type={field.kind === "date" ? "date" : "text"}
            className="input"
            defaultValue={textOf(data, field.name)}
            maxLength={field.kind === "text" ? (field.max ?? 200) : undefined}
          />
          {field.hint ? (
            <p className="mt-1 text-xs text-ink-muted">{field.hint}</p>
          ) : null}
        </div>
      );

    case "textarea":
      return (
        <div>
          <label className="field-label" htmlFor={field.name}>
            {field.label}
          </label>
          <textarea
            id={field.name}
            name={field.name}
            rows={3}
            className="input"
            defaultValue={textOf(data, field.name)}
            maxLength={field.max ?? 1000}
          />
          {field.hint ? (
            <p className="mt-1 text-xs text-ink-muted">{field.hint}</p>
          ) : null}
        </div>
      );

    /*
     * Tres estados y no un checkbox: "sin preguntar" no es "no". Son tres
     * radios en lugar de un select porque en el papel es exactamente eso —dos
     * casilleros— y porque se completa de corrido, mirando a la clienta: un
     * select obliga a abrir, buscar y elegir en cada renglón.
     */
    case "yesno": {
      const value = textOf(data, field.name);

      return (
        <fieldset>
          <legend className="field-label">{field.label}</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {[
              { value: "si", label: "Sí" },
              { value: "no", label: "No" },
              { value: "", label: "Sin dato" },
            ].map((option) => (
              <label
                key={option.value || "vacio"}
                className="flex items-center gap-1.5 text-sm"
              >
                <input
                  type="radio"
                  name={field.name}
                  value={option.value}
                  defaultChecked={value === option.value}
                  className="accent-accent"
                />
                {option.label}
              </label>
            ))}
          </div>
          {field.hint ? (
            <p className="mt-1 text-xs text-ink-muted">{field.hint}</p>
          ) : null}
        </fieldset>
      );
    }

    case "choice": {
      const value = textOf(data, field.name);

      return (
        <fieldset>
          <legend className="field-label">{field.label}</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {field.options.map((option) => (
              <label key={option} className="flex items-center gap-1.5 text-sm">
                <input
                  type="radio"
                  name={field.name}
                  value={option}
                  defaultChecked={value === option}
                  className="accent-accent"
                />
                {option}
              </label>
            ))}

            {field.other ? (
              <label className="flex items-center gap-1.5 text-sm">
                <input
                  type="radio"
                  name={field.name}
                  value={OTHER_VALUE}
                  defaultChecked={value === OTHER_VALUE}
                  className="accent-accent"
                />
                Otra
              </label>
            ) : null}
          </div>

          {field.other ? <OtherInput field={field} data={data} /> : null}
        </fieldset>
      );
    }

    case "multi": {
      const values = listOf(data, field.name);

      return (
        <fieldset>
          <legend className="field-label">{field.label}</legend>
          <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
            {field.options.map((option) => (
              <label key={option} className="flex items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  name={field.name}
                  value={option}
                  defaultChecked={values.includes(option)}
                  className="accent-accent"
                />
                {option}
              </label>
            ))}

            {field.other ? (
              <label className="flex items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  name={field.name}
                  value={OTHER_VALUE}
                  defaultChecked={values.includes(OTHER_VALUE)}
                  className="accent-accent"
                />
                Otro
              </label>
            ) : null}
          </div>

          {field.other ? <OtherInput field={field} data={data} /> : null}
        </fieldset>
      );
    }

    /*
     * El cuadro de medidas. En el celular la tabla no entra, así que se
     * desplaza en horizontal en lugar de apilarse: apilada perdería lo único
     * que la hace legible, que es poder comparar la columna de un lado con la
     * del otro.
     */
    case "grid":
      return (
        <fieldset>
          <legend className="field-label">
            {field.label}
            {field.unit ? (
              <span className="ml-1 font-normal text-ink-muted">
                (en {field.unit})
              </span>
            ) : null}
          </legend>

          <div className="overflow-x-auto">
            <table className="w-full min-w-sm text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-ink-muted">
                  <th className="py-1.5 pr-3 font-medium" />
                  {field.columns.map((column) => (
                    <th key={column.key} className="py-1.5 pr-3 font-medium">
                      {column.label}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {field.rows.map((row) => (
                  <tr key={row.key} className="border-b border-line last:border-0">
                    <th
                      scope="row"
                      className="whitespace-nowrap py-1.5 pr-3 text-left text-sm font-normal text-ink-soft"
                    >
                      {row.label}
                    </th>

                    {field.columns.map((column) => {
                      const name = cellFieldName(field.name, row.key, column.key);

                      return (
                        <td key={column.key} className="py-1 pr-3">
                          <input
                            name={name}
                            type="text"
                            inputMode="decimal"
                            className="input tabular w-24 py-1"
                            defaultValue={textOf(data, name)}
                            maxLength={20}
                            aria-label={`${row.label}, ${column.label}`}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {field.hint ? (
            <p className="mt-1 text-xs text-ink-muted">{field.hint}</p>
          ) : null}
        </fieldset>
      );
  }
}

/** El renglón de texto que acompaña a un "Otra ___". */
function OtherInput({ field, data }: { field: RecordField; data: RecordData }) {
  const name = otherFieldName(field);

  return (
    <input
      name={name}
      type="text"
      className="input mt-1.5 sm:max-w-xs"
      placeholder="¿Cuál?"
      defaultValue={textOf(data, name)}
      maxLength={200}
      aria-label={`${field.label}: otra, cuál`}
    />
  );
}
