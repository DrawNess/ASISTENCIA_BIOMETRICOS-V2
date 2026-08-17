# Migración de datos V1 → V2 y corte de producción

> Cómo pasar el histórico de `asistencia.db` (SQLite, NAS) al schema V2
> (Postgres) y cortar producción **sin perder una sola marca**. Complementa
> `MIGRACION_VPS_POSTGRES.md` de V1 (que migraba V1 tal cual; esto migra al
> schema nuevo).

---

## 1. Mapeo de datos

| V1 (SQLite)                             | V2 (Postgres)                                       | Transformación                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| —                                       | `empresa`                                           | Seed: Gemmatex (id=1)                                                                                                                                                                                                                                                                                                                                        |
| `dispositivos.codigo` (`''`, `'LLJ'`)   | `sucursal`                                          | `''` → sucursal `OF` (Oficina); `LLJ` → sucursal `LLJ` (Llojeta)                                                                                                                                                                                                                                                                                             |
| `dispositivos`                          | `dispositivo`                                       | `sn` igual; `sucursal_id` según `codigo`; fechas → timestamptz                                                                                                                                                                                                                                                                                               |
| `empleados.pin` (`'5'` / `'LLJ-5'`)     | `empleado`                                          | **Des-namespacing:** `LLJ-5` → sucursal LLJ + pin `5`; pin pelado → sucursal OF. `pin_real`/`sucursal` de V1 sirven de verificación cruzada                                                                                                                                                                                                                  |
| `empleados.entrada/salida_almuerzo/...` | `turno` + `empleado_horario`                        | Horario global → turno "Oficina" (2 bloques) default; overrides por empleado → turnos propios solo si difieren                                                                                                                                                                                                                                               |
| `marcaciones`                           | `marcacion`                                         | `pin` prefijado → `pin_raw` limpio; `punch_time` localtime → `punch_local` + `punch_time` UTC (tz America/La_Paz); `sn='MANUAL'` → `origen='manual'`, `dispositivo_id NULL`                                                                                                                                                                                  |
| `ajustes` (horarios, tolerancias)       | `turno` default + `regla_tolerancia` ámbito empresa |                                                                                                                                                                                                                                                                                                                                                              |
| `tolerancias_especiales`                | `regla_tolerancia` con rango de vigencia            |                                                                                                                                                                                                                                                                                                                                                              |
| `feriados`                              | `feriado`                                           | `recargo` default 2.0                                                                                                                                                                                                                                                                                                                                        |
| `usuarios`                              | `usuario`                                           | **username → email corporativo** vía tabla de mapeo manual en la config de migración (son 2-10 usuarios). Hash scrypt **se conserva y verifica** (`node:crypto` trae scrypt; verificador dual scrypt/argon2); re-hash a argon2id en el primer login. Rol `viewer` de V1 → `rrhh` sin `canEditMarks` o `trabajador`, según la persona (se decide en el mapeo) |
| `marca_auditoria`                       | `auditoria`                                         | acción/detalle → formato nuevo, `detalle` a JSONB                                                                                                                                                                                                                                                                                                            |
| `comandos_pendientes`                   | —                                                   | No se migran (histórico de cola sin valor); pendientes se re-encolan a mano si hiciera falta                                                                                                                                                                                                                                                                 |

## 2. Herramienta

Script propio en el monorepo — `pnpm cli migrar-v1 --sqlite asistencia.db
--map usuarios.json` (no pgloader: hay transformaciones de dominio, no solo
de tipos):

1. Lee SQLite en solo-lectura (`better-sqlite3`) y escribe vía Prisma.
2. `usuarios.json`: mapeo manual `username → {email, rol}` (pocos usuarios).
3. Inserta en orden: empresa → sucursales → áreas → dispositivos → empleados
   → turnos/horarios → reglas/feriados → usuarios → marcaciones → auditoría.
4. Todo con `ON CONFLICT DO NOTHING` → **re-ejecutable** (idempotente).
5. Al final imprime el cuadro de validación (§ 3).

El mismo módulo exporta el **fixture de regresión del motor** (ADR-005):
marcas + horarios + resultados calculados por V1 para un periodo conocido.

## 3. Validación (obligatoria antes del corte)

```
por cada tabla: COUNT(V1) vs COUNT(V2)          → iguales (marcaciones exacto)
empleados 'LLJ-*' de V1                          → todos en sucursal LLJ con pin limpio
homónimos (PIN 5 OF vs PIN 5 LLJ)                → dos filas distintas, marcas separadas
reporte de un mes conocido en V1 vs V2           → mismos retrasos/faltas/horas
                                                   (fixture de regresión del motor)
login de cada usuario                            → funciona con su clave actual
```

## 4. Corte de producción (adaptado de `MIGRACION_VPS_POSTGRES.md § 6`)

1. V2 desplegado en VPS, vacío, validado con el biométrico simulado.
2. **Mirror desde V1**: `MIRROR_URL` del receptor del NAS → receptor V2.
   V2 recibe tráfico real en sombra (días o semanas, sin riesgo).
3. Migrar histórico (§ 2) con copia fresca de `asistencia.db`.
4. Comparar reportes V1 vs V2 del periodo en paralelo → idénticos.
5. Re-ejecutar migración incremental (idempotente) para cerrar el gap.
6. **DNS:** `dms.gemmatex.store` → VPS (A record, DNS only si certbot, o
   mantener túnel apuntando al VPS). Llojeta no se toca (mismo dominio).
7. **Equipo oficina:** cambiar Dirección del Servidor
   `192.168.100.250` → `dms.gemmatex.store`.
8. Verificar en `/sincronizar` de V2 que **ambos SN** empujan.
9. NAS queda encendido en solo-lectura como rollback 2-4 semanas.

**Las marcas del corte no se pierden:** quedan en el buffer del equipo y se
re-empujan al reconectar (comportamiento verificado en V1).

## 5. Rollback

- DNS/equipo de vuelta al NAS (V1 intacto).
- Las marcas recibidas solo por V2 durante la ventana se reinyectan a V1
  vía export CSV → `INSERT OR IGNORE` (script en el mismo CLI), o
  simplemente se re-piden al equipo con `DATA QUERY ATTLOG` del rango.
