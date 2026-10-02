/**
 * Datos que viven solo en el ERP (ADR-055) y su campo alla.
 *
 * La app borra su copia solo cuando el ERP ya tiene el dato: si no, se
 * pierde (asi se perdieron el genero y el salario la primera vez). Lo que no
 * tiene campo en el ERP se queda en la app. Del ERP se pregunta solo si hay
 * valor; el valor no se guarda ni se muestra.
 */
export const CAMPO_ERP_DE_SENSIBLE = {
  ci: 'employee_number',
  genero: 'gender',
  estadoCivil: 'marital_status',
  emailPersonal: 'personal_email',
  direccion: 'current_address',
  direccionMaps: null,
  tipoContrato: null,
  salarioBasico: 'custom_gx_basic_salary',
  banco: 'bank_name',
  numeroCuenta: 'bank_ac_no',
  titularCuenta: null,
} as const satisfies Record<string, string | null>;

/** Los campos del ERP que hay que consultar. */
export const CAMPOS_ERP_SENSIBLES: string[] = [
  ...new Set(
    Object.values(CAMPO_ERP_DE_SENSIBLE).filter((c): c is NonNullable<typeof c> => c !== null),
  ),
];

/** Los campos del ERP que tienen valor en una fila (vacio, null y 0 no cuentan). */
export function conValorEnErp(fila: Record<string, unknown>): Set<string> {
  return new Set(
    CAMPOS_ERP_SENSIBLES.filter(
      (c) => fila[c] !== null && fila[c] !== undefined && fila[c] !== '' && fila[c] !== 0,
    ),
  );
}

/** Si la app puede borrar su copia de un dato: solo si el ERP ya lo tiene. */
export function sePuedeQuitarDeLaApp(campo: string, enErp: ReadonlySet<string>): boolean {
  const delErp = (CAMPO_ERP_DE_SENSIBLE as Record<string, string | null>)[campo];
  return !!delErp && enErp.has(delErp);
}
