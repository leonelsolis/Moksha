/**
 * Qué dice cada ficha de clienta.
 *
 * Este módulo es la ficha de papel pasada a datos: define qué secciones y qué
 * casilleros tiene cada una, en el mismo orden en que están impresas. De acá
 * salen las tres cosas, y por eso no se desincronizan nunca:
 *
 *   · el formulario que se dibuja en el panel,
 *   · la validación de lo que se guarda,
 *   · cómo se lee una ficha ya guardada para mostrarla.
 *
 * Agregar un casillero es agregar un campo acá y nada más: no hay migración,
 * porque el contenido de la ficha va como JSON en una sola columna (ver la
 * nota de `clientRecords` en src/db/schema.ts).
 *
 * Sacar un casillero lo deja de mostrar y lo deja de guardar, pero NO borra lo
 * que ya estaba escrito en las fichas viejas: `sanitize` solo copia los campos
 * declarados, así que el valor queda en la base hasta que esa ficha se vuelva
 * a guardar. Es a propósito —nadie quiere perder el dato de una clienta porque
 * se reordenó un formulario— y es la razón por la que renombrar un campo es
 * peor que agregar uno nuevo: el nombre es la identidad del dato.
 *
 * No tiene "server-only": el formulario del navegador también lo importa para
 * saber qué dibujar.
 */

/* ── Los tipos de campo ─────────────────────────────────────────────────── */

/**
 * Un casillero de la ficha.
 *
 * `name` es la clave con la que el valor vive en el JSON y viaja en el
 * formulario. Tiene que ser único dentro de su ficha y no se renombra una vez
 * publicado, porque es lo único que ata el dato guardado a su casillero.
 */
export type RecordField =
  /** Una línea de texto. */
  | { kind: "text"; name: string; label: string; max?: number; hint?: string }
  /** Varias líneas: observaciones, descripciones. */
  | { kind: "textarea"; name: string; label: string; max?: number; hint?: string }
  /** Fecha suelta, 'YYYY-MM-DD'. */
  | { kind: "date"; name: string; label: string; hint?: string }
  /**
   * Los Sí / No de la ficha de salud.
   *
   * Tiene tres estados y no dos: "sin preguntar" no es lo mismo que "no". Una
   * ficha a medio llenar tiene que poder distinguirse de una que dice que no,
   * sobre todo en los casilleros que condicionan si se puede hacer el servicio.
   */
  | { kind: "yesno"; name: string; label: string; hint?: string }
  /** Una opción entre varias. */
  | {
      kind: "choice";
      name: string;
      label: string;
      options: string[];
      /** Agrega "Otra" con un campo de texto al lado. */
      other?: boolean;
      hint?: string;
    }
  /** Varias opciones a la vez. */
  | {
      kind: "multi";
      name: string;
      label: string;
      options: string[];
      other?: boolean;
      hint?: string;
    }
  /**
   * Un cuadrito de medidas: filas fijas por columnas fijas.
   *
   * Es el cuadro de los dedos en la ficha de uñas y el de las cejas derecha e
   * izquierda en la otra. Cada celda se guarda como un campo suelto llamado
   * `name.fila.columna`, así que agregar una fila no mueve de lugar a ninguna
   * de las que ya estaban cargadas.
   */
  | {
      kind: "grid";
      name: string;
      label: string;
      rows: { key: string; label: string }[];
      columns: { key: string; label: string }[];
      /** Se muestra en el encabezado de las columnas. Ej: "mm", "cm". */
      unit?: string;
      hint?: string;
    };

export type RecordSection = {
  title: string;
  /** Una línea bajo el título, cuando el título solo no alcanza. */
  hint?: string;
  fields: RecordField[];
};

export type RecordDefinition = {
  /** La clave con la que la ficha se guarda en `client_records.kind`. */
  kind: string;
  title: string;
  /** Para qué es esta ficha, en una línea. Se muestra arriba del formulario. */
  hint: string;
  sections: RecordSection[];
  /** Los cuadros que se llenan visita tras visita. Ver `VISIT_DEFINITIONS`. */
  visitKinds: string[];
  /**
   * Qué dice el cartel al guardar, y qué dice el botón.
   *
   * Están escritos y no armados con el título porque el título no concuerda
   * solo: "Datos de salud guardada" no se dice, y "Guardar datos de salud"
   * y "Guardar ficha de uñas" no salen de la misma plantilla.
   */
  savedMessage: string;
  saveLabel: string;
  /**
   * Si la ficha se muestra abierta aunque esté vacía.
   *
   * Es para los datos de salud: son los que condicionan si se puede hacer el
   * servicio, y tener que abrir un panel para enterarse de una alergia es
   * exactamente la forma en que no se leen.
   */
  alwaysOpen?: boolean;
};

/** El valor de un casillero tal como viaja y se guarda. */
export type RecordValue = string | string[];
export type RecordData = Record<string, RecordValue>;

/* ── Topes ──────────────────────────────────────────────────────────────── */

/** Una línea de la ficha. Lo que no entra acá es una observación, no un dato. */
const TEXT_MAX = 200;

/** Una observación. Es la historia de una uña, no una historia clínica. */
const TEXTAREA_MAX = 1000;

/** Una celda de un cuadro de medidas: "12", "12,5", "s/d". */
const CELL_MAX = 20;

/* ── Ficha de salud ─────────────────────────────────────────────────────── */

/**
 * Los datos de salud son de la persona, no del rubro.
 *
 * En el papel están impresos en la ficha de uñas, pero la tiroides, el
 * embarazo y las alergias no cambian según qué se venga a hacer, y una clienta
 * que solo se hace las cejas tiene que poder tenerlos cargados igual. Por eso
 * acá son una ficha propia que se muestra siempre, arriba de todo, en lugar de
 * estar repetida —y desincronizada— en cada rubro.
 */
export const HEALTH_RECORD: RecordDefinition = {
  kind: "health",
  title: "Datos de salud",
  hint: "Lo que condiciona qué se puede hacer y con qué productos. Se pregunta una vez y se revisa de vez en cuando.",
  visitKinds: [],
  savedMessage: "Datos de salud guardados.",
  saveLabel: "Guardar los datos de salud",
  alwaysOpen: true,
  sections: [
    {
      title: "Antecedentes",
      fields: [
        { kind: "yesno", name: "tiroides", label: "Tiroides" },
        { kind: "yesno", name: "diabetes", label: "Diabetes" },
        { kind: "yesno", name: "hipertension", label: "Hipertensión" },
        { kind: "yesno", name: "alergias", label: "Alergias (productos)" },
        { kind: "yesno", name: "embarazo", label: "Embarazo" },
        {
          kind: "text",
          name: "medicacion",
          label: "Medicación actual",
          hint: "Lo que esté tomando ahora, si corresponde.",
        },
        {
          kind: "textarea",
          name: "alergiasDetalle",
          label: "Detalle de alergias",
          hint: "A qué producto y qué le pasó. Es lo que evita repetirlo.",
        },
      ],
    },
  ],
};

/* ── Ficha de uñas ──────────────────────────────────────────────────────── */

export const NAILS_RECORD: RecordDefinition = {
  kind: "nails",
  title: "Ficha de uñas",
  hint: "El diagnóstico de la uña natural, las medidas y lo que se le viene haciendo.",
  visitKinds: ["nails"],
  savedMessage: "Ficha de uñas guardada.",
  saveLabel: "Guardar la ficha de uñas",
  sections: [
    {
      title: "Uña natural (diagnóstico)",
      fields: [
        {
          kind: "multi",
          name: "estado",
          label: "Estado",
          options: ["Sana", "Débil", "Quebradiza", "Descamada", "Estriada"],
          other: true,
        },
        {
          kind: "choice",
          name: "tipo",
          label: "Tipo",
          options: ["Grasa", "Normal", "Seca"],
        },
        { kind: "textarea", name: "observaciones", label: "Observaciones" },
      ],
    },
    {
      title: "Medidas / estructura",
      hint: "Las medidas de la uña natural, para no volver a medir en cada visita.",
      fields: [
        {
          kind: "grid",
          name: "medidas",
          label: "Medidas por dedo",
          unit: "mm",
          rows: [
            { key: "pulgar", label: "Pulgar" },
            { key: "indice", label: "Índice" },
            { key: "medio", label: "Medio" },
            { key: "anular", label: "Anular" },
            { key: "menique", label: "Meñique" },
          ],
          columns: [
            { key: "largo", label: "Largo" },
            { key: "ancho", label: "Ancho" },
          ],
        },
      ],
    },
    {
      title: "Hábitos",
      hint: "Lo que explica por qué una uña se levanta antes de tiempo.",
      fields: [
        {
          kind: "multi",
          name: "habitos",
          label: "Hábitos",
          options: [
            "Muerde uñas",
            "Se las arranca",
            "Trabaja con agua / químicos",
            "Golpes o uso de herramientas",
          ],
          other: true,
        },
      ],
    },
    {
      title: "Servicio / técnica",
      fields: [
        {
          kind: "multi",
          name: "tecnica",
          label: "Técnicas que se le hacen",
          options: [
            "Esmaltado semipermanente",
            "Kapping (refuerzo)",
            "Soft gel / Gel X",
            "Esculpidas (gel)",
            "Polygel",
            "Acrílicas",
            "Nivelación",
          ],
          other: true,
        },
      ],
    },
    {
      title: "Diseño",
      fields: [
        {
          kind: "choice",
          name: "forma",
          label: "Forma",
          options: [
            "Cuadrada",
            "Almendrada",
            "Coffin",
            "Ovalada",
            "Stiletto",
          ],
          other: true,
        },
        {
          kind: "choice",
          name: "largo",
          label: "Largo",
          options: ["Corto", "Medio", "Largo"],
        },
        { kind: "textarea", name: "color", label: "Color / diseño habitual" },
      ],
    },
    {
      title: "Observaciones generales",
      fields: [
        { kind: "textarea", name: "generales", label: "Observaciones" },
      ],
    },
  ],
};

/* ── Ficha de cejas y pestañas ──────────────────────────────────────────── */

export const BROWS_RECORD: RecordDefinition = {
  kind: "brows",
  title: "Ficha de cejas y pestañas",
  hint: "El diseño medido de la ceja y lo que se usó en cada técnica.",
  visitKinds: ["lashes_lifting", "brows_henna", "brows_smoothing"],
  savedMessage: "Ficha de cejas y pestañas guardada.",
  saveLabel: "Guardar la ficha de cejas y pestañas",
  sections: [
    {
      title: "Diseño de cejas",
      hint: "Las tres medidas del diseño, de cada lado. Es lo que permite repetirlo igual.",
      fields: [
        {
          kind: "grid",
          name: "diseno",
          label: "Medidas",
          unit: "cm",
          rows: [
            { key: "largo", label: "Largo total" },
            { key: "ancho", label: "Ancho (grosor)" },
            { key: "puntoAlto", label: "Punto alto (desde el inicio)" },
          ],
          columns: [
            { key: "derecha", label: "Derecha" },
            { key: "izquierda", label: "Izquierda" },
          ],
        },
      ],
    },
    {
      title: "Microblading",
      hint: "No es un cuadro de visitas: es una sesión y su retoque.",
      fields: [
        { kind: "date", name: "mbFecha", label: "Fecha de sesión" },
        { kind: "text", name: "mbColor", label: "Color / pigmento" },
        { kind: "text", name: "mbMarca", label: "Marca" },
        { kind: "date", name: "mbRetoque", label: "Fecha de retoque" },
        { kind: "text", name: "mbColorRetoque", label: "Color del retoque" },
      ],
    },
    {
      title: "Observaciones",
      fields: [
        { kind: "textarea", name: "observaciones", label: "Observaciones" },
      ],
    },
  ],
};

export const RECORD_DEFINITIONS: RecordDefinition[] = [
  HEALTH_RECORD,
  NAILS_RECORD,
  BROWS_RECORD,
];

export function findRecordDefinition(kind: string) {
  return RECORD_DEFINITIONS.find((definition) => definition.kind === kind) ?? null;
}

/* ── Los cuadros de visitas ─────────────────────────────────────────────── */

/**
 * Un cuadro que se llena visita tras visita.
 *
 * Son las tablas impresas al pie de las fichas. Cada fila es una visita y no
 * se vuelve a tocar, así que acá solo se define qué columnas tiene; la fecha
 * es columna de todos y vive aparte, en `client_visits.date`, porque es la
 * que ordena el historial.
 */
export type VisitDefinition = {
  kind: string;
  title: string;
  hint: string;
  /** El texto del botón que agrega una fila. */
  addLabel: string;
  columns: {
    name: string;
    label: string;
    kind: "text" | "textarea";
    max?: number;
    /** Ancho relativo de la columna en la tabla, de 1 a 4. */
    span?: number;
  }[];
};

export const VISIT_DEFINITIONS: VisitDefinition[] = [
  {
    kind: "nails",
    title: "Registro de visitas",
    hint: "Qué se le hizo cada vez y con qué. Es lo que se mira antes de empezar.",
    addLabel: "Anotar visita",
    columns: [
      { name: "servicio", label: "Servicio realizado", kind: "text", span: 2 },
      { name: "productos", label: "Productos / marca", kind: "text", span: 2 },
      { name: "observaciones", label: "Observaciones", kind: "textarea", span: 3 },
      { name: "proximo", label: "Próximo turno", kind: "text", span: 1 },
    ],
  },
  {
    kind: "lashes_lifting",
    title: "Lifting de pestañas",
    hint: "El molde y los tiempos de cada sesión.",
    addLabel: "Anotar lifting",
    columns: [
      { name: "molde", label: "Molde (tamaño)", kind: "text", span: 1 },
      { name: "paso1", label: "Paso 1 (exposición)", kind: "text", span: 1 },
      { name: "paso2", label: "Paso 2 (exposición)", kind: "text", span: 1 },
      { name: "observaciones", label: "Observaciones", kind: "textarea", span: 2 },
    ],
  },
  {
    kind: "brows_henna",
    title: "Henna de cejas",
    hint: "El color exacto y cuánto se dejó.",
    addLabel: "Anotar henna",
    columns: [
      { name: "color", label: "Color / mezcla", kind: "text", span: 2 },
      { name: "exposicion", label: "Exposición", kind: "text", span: 1 },
      { name: "observaciones", label: "Observaciones", kind: "textarea", span: 2 },
    ],
  },
  {
    kind: "brows_smoothing",
    title: "Alisado de cejas",
    hint: "Los tiempos de cada paso.",
    addLabel: "Anotar alisado",
    columns: [
      { name: "paso1", label: "Paso 1 (exposición)", kind: "text", span: 1 },
      { name: "paso2", label: "Paso 2 (exposición)", kind: "text", span: 1 },
      { name: "observaciones", label: "Observaciones", kind: "textarea", span: 2 },
    ],
  },
];

export function findVisitDefinition(kind: string) {
  return VISIT_DEFINITIONS.find((definition) => definition.kind === kind) ?? null;
}

/* ── Nombres derivados ──────────────────────────────────────────────────── */

/** El campo de texto que acompaña a un "Otra ___". */
export function otherFieldName(field: RecordField) {
  return `${field.name}_otra`;
}

/** El campo de una celda del cuadro de medidas. */
export function cellFieldName(gridName: string, row: string, column: string) {
  return `${gridName}.${row}.${column}`;
}

/* ── Leer y guardar ─────────────────────────────────────────────────────── */

/**
 * El JSON de la base pasado a algo con lo que se pueda dibujar.
 *
 * Nunca lanza. Una ficha con el JSON roto —que no debería pasar, pero es texto
 * en una columna— se muestra vacía en lugar de romper la pantalla entera de la
 * clienta, que es donde además están sus datos de salud.
 */
export function parseRecordData(raw: string | null | undefined): RecordData {
  if (!raw) return {};

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};

    const data: RecordData = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === "string") {
        data[key] = value;
      } else if (Array.isArray(value)) {
        data[key] = value.filter((item): item is string => typeof item === "string");
      }
    }
    return data;
  } catch {
    return {};
  }
}

/** El valor de un campo como texto, venga como venga. */
export function textOf(data: RecordData, name: string): string {
  const value = data[name];
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.join(", ");
  return "";
}

/** El valor de un campo de varias opciones. */
export function listOf(data: RecordData, name: string): string[] {
  const value = data[name];
  if (Array.isArray(value)) return value;
  if (typeof value === "string" && value) return [value];
  return [];
}

function clean(value: string, max: number) {
  // Sin saltos de línea en los campos de una línea, y recortado al tope. Los
  // topes son del formulario también, así que esto es la red de atrás: lo que
  // llega por fuera del navegador entra igual de acotado.
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

function cleanMultiline(value: string, max: number) {
  return value.replace(/\r\n/g, "\n").trim().slice(0, max);
}

/**
 * Lo que mandó el formulario, quedándose solo con lo declarado.
 *
 * Es la única puerta por la que se escribe una ficha. Un campo que no está en
 * la definición no entra, aunque venga en el `FormData`: sin esto, cualquiera
 * que mande un formulario armado a mano podría engordar el JSON de la ficha
 * con lo que quisiera.
 *
 * Lo ya guardado que no se declare más NO se arrastra: ver la nota de arriba
 * del archivo. Ese dato sigue en la base hasta que la ficha se vuelva a
 * guardar, y esta función es justamente ese momento.
 */
export function sanitize(
  definition: RecordDefinition,
  formData: FormData,
): RecordData {
  const data: RecordData = {};

  const readText = (name: string, max: number) =>
    clean(String(formData.get(name) ?? ""), max);

  for (const section of definition.sections) {
    for (const field of section.fields) {
      switch (field.kind) {
        case "text": {
          const value = readText(field.name, field.max ?? TEXT_MAX);
          if (value) data[field.name] = value;
          break;
        }

        case "textarea": {
          const value = cleanMultiline(
            String(formData.get(field.name) ?? ""),
            field.max ?? TEXTAREA_MAX,
          );
          if (value) data[field.name] = value;
          break;
        }

        case "date": {
          const value = String(formData.get(field.name) ?? "").trim();
          // Solo el formato; que sea una fecha real lo garantiza el input date
          // y, si no, una fecha imposible guardada acá no rompe ningún cálculo:
          // es un dato que se lee, no uno con el que se opera.
          if (/^\d{4}-\d{2}-\d{2}$/.test(value)) data[field.name] = value;
          break;
        }

        case "yesno": {
          const value = String(formData.get(field.name) ?? "");
          if (value === "si" || value === "no") data[field.name] = value;
          break;
        }

        case "choice": {
          const value = String(formData.get(field.name) ?? "");
          if (field.options.includes(value)) {
            data[field.name] = value;
          } else if (field.other && value === OTHER_VALUE) {
            data[field.name] = OTHER_VALUE;
          }

          if (field.other) {
            const other = readText(otherFieldName(field), TEXT_MAX);
            if (other) data[otherFieldName(field)] = other;
          }
          break;
        }

        case "multi": {
          const values = formData
            .getAll(field.name)
            .map(String)
            .filter((value) => field.options.includes(value));

          if (field.other && formData.getAll(field.name).includes(OTHER_VALUE)) {
            values.push(OTHER_VALUE);
          }

          if (values.length > 0) data[field.name] = values;

          if (field.other) {
            const other = readText(otherFieldName(field), TEXT_MAX);
            if (other) data[otherFieldName(field)] = other;
          }
          break;
        }

        case "grid": {
          for (const row of field.rows) {
            for (const column of field.columns) {
              const name = cellFieldName(field.name, row.key, column.key);
              const value = readText(name, CELL_MAX);
              if (value) data[name] = value;
            }
          }
          break;
        }
      }
    }
  }

  return data;
}

/** El valor con el que viaja la opción "Otra". */
export const OTHER_VALUE = "__otra";

/**
 * Cómo se lee una opción en pantalla: "Otra" muestra lo que se escribió.
 */
export function labelOfOption(
  data: RecordData,
  field: RecordField,
  value: string,
) {
  if (value !== OTHER_VALUE) return value;
  const other = textOf(data, otherFieldName(field));
  return other || "Otra";
}

/**
 * Si la ficha tiene algo escrito.
 *
 * Decide si se muestra como "sin completar": una ficha vacía y una recién
 * creada son lo mismo, y no tiene sentido anunciar una ficha de cejas en
 * blanco en la pantalla de una clienta que solo se hace las uñas.
 */
export function isEmpty(data: RecordData) {
  return Object.keys(data).length === 0;
}

/** Lo que mandó el formulario de una fila de visita. */
export function sanitizeVisit(
  definition: VisitDefinition,
  formData: FormData,
): RecordData {
  const data: RecordData = {};

  for (const column of definition.columns) {
    const raw = String(formData.get(column.name) ?? "");
    const value =
      column.kind === "textarea"
        ? cleanMultiline(raw, column.max ?? TEXTAREA_MAX)
        : clean(raw, column.max ?? TEXT_MAX);

    if (value) data[column.name] = value;
  }

  return data;
}
