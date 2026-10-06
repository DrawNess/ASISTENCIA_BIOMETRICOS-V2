# Fases y roadmap V2

> Orden de construcción con criterios de aceptación por fase. Regla heredada
> de V1: cada fase termina en algo usable. V1 sigue en producción hasta el
> corte (fin de F1). Plan aprobado el 2026-08-17: Fase 0 completada ese mismo dia.

---

## Fase 0 — Día 1: Docker + fundaciones

**Requisito explícito: desde el primer día, el proyecto se prueba en
cualquier PC (casa o trabajo) con `git clone` + `docker compose up`.**
Sin instalar Node ni pnpm en la máquina si no se quiere: los containers de
dev montan el código y corren watch/reload adentro.

**Entregables**

- [x] Monorepo pnpm workspaces: `apps/web` (Angular 20 + Tailwind 4),
      `apps/api` (NestJS), `apps/receptor` (NestJS), `libs/{domain,db,shared,ui}`
- [x] `docker/compose.yml` perfil **dev**: db (Postgres 16) + api + receptor +
      web (ng serve) con hot-reload; perfil **prod**: imágenes build + Caddy
- [x] `schema.prisma` completo (doc 03) + migration 001 + seed
      (Gemmatex, sucursales OF/LLJ, áreas, turno oficina, admin inicial)
- [x] Auth base: login **email + contraseña** (argon2id), sesión cookie,
      guards por rol, pantalla de login con la estética Gemmatex
- [x] Shell Angular: topbar + sidebar renovada filtrada por rol (doc 05 § 2)
- [x] **PrimeNG modo Tailwind + tema Gemmatex** (`libs/ui`): tokens aplicados
      a Table, Dialog, Toast, DatePicker — una tabla y un modal de ejemplo
      funcionando con el look correcto (valida la integración temprano)
- [x] **Fixture de regresión exportado de V1** (ADR-005): script que lee el
      `asistencia.db` real y produce el JSON de contrato del motor
- [x] Lint + Vitest + CI local (`pnpm check`); pino JSON; `/healthz`

**Aceptación:** en la PC del trabajo: `git clone` → `docker compose up` →
login como admin → shell Gemmatex navegable con datos seed. Tests verdes.

## Fase 1 — Paridad V1 (reemplaza al NAS)

Lo más riesgoso primero: receptor + motor.

**Entregables**

- [ ] Receptor `/iclock/*` completo (handshake, getrequest, cdata, devicecmd)
- [ ] Parsers ATTLOG/OPERLOG puros en `libs/domain/adms` + tests con bodies
      reales capturados de V1
- [ ] Cola de comandos con ciclo de vida + resync histórico + autodiscovery
      sin spam
- [ ] **Simulador de biométrico** (`tools/fake-device`): handshake, poll,
      push realtime, dumps de 128 en paquetes, ACKs — el receptor se
      desarrolla contra él, nunca contra producción
- [ ] Motor V2 en modo compatibilidad (turno 2 bloques) **pasando el fixture
      de regresión de V1 exacto**
- [ ] Web (roles admin/rrhh): dashboard, empleados, áreas, reportes (lista +
      planilla imprimible + Excel), marcas manuales con auditoría,
      **configuración completa en modales** (turnos, tolerancias, feriados,
      áreas, usuarios, dispositivos — incluido **horario propio por equipo**,
      ADR-013), log de auditoría
- [ ] Migración de datos V1 → V2 (doc 07) ensayada con copia real
- [ ] Mirror del NAS → V2 (señal real en sombra) y checklist de validación
      de V1 (`PARA_V2_DESDE_CERO.md § 8`) pasando completo

**Aceptación:** una semana en paralelo con reportes idénticos a V1 para el
mismo periodo → **corte de producción** (doc 07 § 4). El NAS queda de rollback.

## Fase 2 — Roles completos, permisos y autoservicio

El corazón nuevo pedido para V2.

**Entregables**

- [ ] Rol **trabajador**: onboarding de cuentas (email corporativo), vista
      "Mi asistencia" con sus minutos de retraso, calendario mensual, móvil-first
- [ ] Rol **jefe_area**: dashboard de su equipo (retrasos/ausentes del día y
      del mes), asignación de jefes por área (titular/suplente)
- [ ] **Gráficas** en dashboards (Chart.js): tendencia de retrasos por mes,
      asistencia por área, ranking del equipo
- [ ] **Flujo de permisos completo** (ADR-010): solicitud → bandeja del jefe
      → bandeja RRHH, con stepper visual, comentarios, rechazo con motivo,
      cancelación, alta directa por RRHH
- [ ] Notificaciones **in-app** (campana + badges de bandeja)
- [ ] Motor: permisos aprobados descuentan faltas; medio día
- [ ] Guards de alcance con tests (un trabajador no ve datos ajenos ni
      manipulando URLs/IDs)
- [ ] Auditoría de todo el flujo

**Aceptación:** un permiso real recorre trabajador → jefe → RRHH desde el
celular del trabajador; el día aprobado no aparece como falta en la planilla.

## Fase 3 — Motor avanzado

- [x] Turnos nocturnos cruzando medianoche (jornada operativa)
- [x] Dobles turnos / N bloques desde el editor de turnos
- [x] Patrones rotativos con ancla + calendario del ciclo
- [x] Feriado trabajado con recargo; horas extra con flag de aprobación
- [x] Timesheet mensual (grid empleados × días)
- [x] Matriz completa de tests del motor (doc 04 § 9) + recálculo batch CLI

**Aceptación:** un empleado nocturno (simulado con fake-device) reporta un
mes entero con horas y faltas correctas.

## Fase 4 — Operación confiable

- [ ] Monitoreo offline de equipos + alerta de reloj desfasado
- [ ] Notificaciones **email** (equipo offline, resumen diario de
      retrasos/ausencias, permisos pendientes); WhatsApp después
- [ ] Backup automático nocturno `pg_dump` + rotación + restore ensayado
- [ ] Enrolamiento central: alta de empleado en la web → `DATA UPDATE
  USERINFO` al equipo (probar primero en equipo de pruebas)
- [ ] Captura ATTPHOTO si el equipo la manda (foto por marca)
- [ ] Deploy VPS definitivo (Caddy + dominios, doc 07/08)

**Aceptación:** apagar un biométrico 15 min genera alerta; matar el VPS y
restaurar backup deja el sistema operativo en <30 min.

## Fase 5 — Comercial (SaaS / venta a otras empresas)

- [ ] Multi-tenant activo: alta de empresas, aislamiento por `empresaId` en
      guard global, **tests de fuga entre tenants**
- [ ] Licencias/activación por instalación
- [ ] White-label: branding por empresa sobre los tokens (doc 05 § 1)
- [ ] PDF server-side de la planilla (argumento de venta)
- [ ] Export nómina (CSV/integraciones)
- [ ] Instalador 1-click + onboarding guiado
- [ ] API pública documentada (OpenAPI) para integraciones

**Aceptación:** 2 empresas demo conviven sin verse; instalación limpia en un
VPS nuevo en <1 hora.

---

## Estado al 2026-09-29 — Frontend v2

Las páginas principales se rehicieron según las maquetas del usuario, con el
mismo flujo y casi la misma API (patrón en `05_DESIGN_SYSTEM.md` §8):

| Página | ADR | Guía |
|---|---|---|
| Inicio | ADR-033 a ADR-035 | — |
| Agenda | ADR-036, ADR-038 | [`18_GUIA_AGENDA.md`](18_GUIA_AGENDA.md) |
| Anuncios | ADR-037, ADR-039 | [`21_GUIA_ANUNCIOS.md`](21_GUIA_ANUNCIOS.md) |
| Kardex y documentos (tiene / no tiene) | ADR-054, ADR-055 | [`24_GUIA_KARDEX.md`](24_GUIA_KARDEX.md) |
| Finiquito estimado, adelantos de sueldo y préstamos en cuotas | ADR-058, ADR-059, ADR-062 | [`26_GUIA_ADELANTOS.md`](26_GUIA_ADELANTOS.md) |
| Vacaciones: kardex gestión por gestión, colectivas y hoja para firmar | ADR-022, ADR-060 | [`16_VACACIONES.md`](16_VACACIONES.md) |
| Descuentos del mes (artículo 45 y adelantos, a la planilla del ERP) | ADR-061 | [`27_GUIA_DESCUENTOS.md`](27_GUIA_DESCUENTOS.md) |
| Solicitudes: permisos, vacaciones, anticipos y préstamos en un lugar | ADR-063 | [`28_GUIA_SOLICITUDES.md`](28_GUIA_SOLICITUDES.md) |
| Mi asistencia | ADR-040, ADR-041 | [`20_GUIA_MI_ASISTENCIA.md`](20_GUIA_MI_ASISTENCIA.md) |
| Permisos (lista, detalle, nueva solicitud, hoja impresa) | ADR-042 a ADR-045 | [`17_GUIA_PERMISOS.md`](17_GUIA_PERMISOS.md) |

- **Merge:** todo está en `master` (74177b2, 2026-09-29).
- **Producción no está actualizada.** Falta el despliegue, que trae una
  migración; checklist en `10_DESPLIEGUE_VPS_STAGING.md` §10.
- **Pendientes chicos, ideas sin flujo todavía:**
  - "Solicitar corrección" y "Exportar" en Mi asistencia;
  - confirmar "Cancelar solicitud" en Permisos;
  - razón social y código del formato impreso configurables (hoy van fijos).

---

## Después del frontend — Integración con ERPNext (RRHH)

Conectar esta app con el ERPNext de Gemmatex (v16 + Frappe HR), para que la
planilla, las ventas y la contabilidad usen la asistencia, los permisos y el
organigrama de acá. Investigación, plan por fases y decisiones pendientes en
[`19_INTEGRACION_ERPNEXT.md`](19_INTEGRACION_ERPNEXT.md).

**Decidido (2026-09-29, ADR-046):**
- **Producto:** dos formas de venderla, **independiente** y **con ERPNext**,
  con **un solo código**. La integración es un módulo que se prende por
  instalación.
- **Datos:** el ERP manda en los datos de la persona y nuestra app en la
  asistencia, los permisos y el saldo de vacaciones.
- **Dónde se trabaja:** rama `feat/erpnext` (tag `antes-de-erpnext` = la
  versión independiente) y un segundo entorno de dev.
- Decisiones, análisis con datos reales y fases en `19_INTEGRACION_ERPNEXT.md`
  §0, §5 y §9.

**Hecho en `feat/erpnext`:**
- **Fase 1 (ADR-047):** conexión, emparejar personas y datos desde el ERP.
- **Fase 1b (ADR-048):** el contacto hacia el ERP, por una cola, y la
  actualización automática.
- **Fase 2 (ADR-049):** las marcas al ERP, todo el historial y las nuevas.
- **Fase 3 (ADR-050):** el día calculado al ERP, como asistencia
  confirmada.
- **Fase 4a (ADR-051):** los permisos aprobados al ERP, como licencias, con
  los tipos y las listas de feriados que la app deja listos.

Lo que se cambió en cada fase, en la app y en el ERP:
[`22_BITACORA_ERPNEXT.md`](22_BITACORA_ERPNEXT.md). Qué hay que repetir en
producción y por qué: [`23_ERPNEXT_PRODUCCION.md`](23_ERPNEXT_PRODUCCION.md).

---

## Riesgos y mitigaciones

| Riesgo                                                        | Mitigación                                                                                                                                                                     |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| El motor TS da números distintos a V1 y RRHH pierde confianza | Fixture de regresión exportado de la DB real (F0) + semana en paralelo comparando reportes antes del corte                                                                     |
| Romper la ingesta desarrollando el receptor                   | fake-device + mirror: nunca se desarrolla contra el equipo real; V1 intacto hasta el corte                                                                                     |
| Parsers ADMS con firmwares distintos (SpeedFace vs UDP…)      | Bodies reales de ambos SN capturados vía mirror como fixtures; `raw` guardado siempre                                                                                          |
| Tematizar PrimeNG al look Gemmatex sale mal o a medias        | Se valida en F0 con una tabla + un modal reales antes de construir features encima; si el modo Tailwind no rinde, fallback al theming clásico de PrimeNG con los mismos tokens |
| Onboarding de trabajadores (¿todos tienen email corporativo?) | ADR-009: el empleado funciona sin cuenta web; las cuentas de trabajador se crean gradualmente en F2; RRHH puede operar permisos por ellos                                      |
| Alcance infinito (SaaS antes de tiempo)                       | F1–F4 son single-tenant funcional; comercial recién en F5                                                                                                                      |

## Qué se decide después (no bloquea empezar)

- Nx encima de pnpm workspaces (solo si el build se vuelve lento).
- Proveedor de email transaccional y de WhatsApp API — fase 4.
- Dominio definitivo de la web (`asistencia.gemmatex.store`?) — fin de F1.
- JWT para API pública/móvil — fase 5.
- Particionado de `marcacion` — solo con cientos de equipos.
