# ASISTENCIA BIOMÉTRICO — V2

> Reescritura desde cero del sistema de asistencia (BIOMETRICO-V1) como
> **producto comercializable**: Angular + NestJS + Prisma + Postgres,
> multi-tenant desde el schema, con identidad Gemmatex evolucionada.
> V1 queda intacto en producción (NAS) hasta que V2 lo reemplace.

---

## Decisiones cerradas (2026-08-16)

| Tema          | Decisión                                                                                                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stack         | **Angular 20 (frontend) + NestJS (API y receptor) + Prisma (ORM) + PostgreSQL 16** — TypeScript de punta a punta                                                                |
| UI            | **Tailwind 4 + PrimeNG (modo Tailwind)** con tokens Gemmatex — librerías hechas para tablas, modales, toasts y datepickers; **Chart.js** para gráficos; propio solo lo de marca |
| Login         | **Email corporativo + contraseña** (argon2id, sesión cookie httpOnly)                                                                                                           |
| Roles         | `trabajador` · `jefe_area` · `rrhh` · `admin`                                                                                                                                   |
| Permisos      | Sistema de solicitud con flujo **trabajador → jefe de área → RRHH**                                                                                                             |
| Transparencia | Cada quien ve **sus minutos de retraso**; el jefe los de su área; RRHH/admin todos                                                                                              |
| Horarios      | **Cada biométrico puede tener su propio horario** (ADR-013); el empleado hereda el de su equipo habitual salvo asignación personal                                              |
| Diseño        | **Evolución Gemmatex**: misma identidad (azul `#004ab1`, navy `#00123c`, logo), layout topbar + sidebar clara renovado, **configuración en modales**, dashboard por rol         |
| Día 1         | **Docker Compose desde el primer commit** — clonable y levantable en cualquier PC (`docker compose up`)                                                                         |

## Arranque rápido (cualquier PC con Docker)

```bash
git clone <repo> && cd ASISTENCIA_BIOMETRICO-V2
cp .env.example .env          # ajustar SEED_ADMIN_PASSWORD
docker compose up -d --build
```

Web: `http://localhost:8081` — login `admin@gemmatex.com.bo` + la clave del
`.env`. El receptor ADMS queda en `:8000` (accesible desde la LAN). Para
desarrollo con hot-reload ver [docs/08_ENTORNO_DEV.md](docs/08_ENTORNO_DEV.md).

## Documentos del plan (leer en orden)

| #   | Archivo                                                          | Para qué                                                            |
| --- | ---------------------------------------------------------------- | ------------------------------------------------------------------- |
| 1   | [docs/01_VISION_Y_DECISIONES.md](docs/01_VISION_Y_DECISIONES.md) | Objetivos, stack y ADRs (por qué cada cosa)                         |
| 2   | [docs/02_ARQUITECTURA.md](docs/02_ARQUITECTURA.md)               | Monorepo, apps, capas, roles y visibilidad, flujos                  |
| 3   | [docs/03_SCHEMA_POSTGRES.md](docs/03_SCHEMA_POSTGRES.md)         | Modelo de datos completo (multi-tenant, permisos, roles)            |
| 4   | [docs/04_MOTOR_V2.md](docs/04_MOTOR_V2.md)                       | Motor de jornadas: nocturnos, rotativos, permisos                   |
| 5   | [docs/05_DESIGN_SYSTEM.md](docs/05_DESIGN_SYSTEM.md)             | Evolución Gemmatex: tokens Tailwind, shell, modales, vistas por rol |
| 6   | [docs/06_FASES_Y_ROADMAP.md](docs/06_FASES_Y_ROADMAP.md)         | Fases F0–F5 con criterios de aceptación                             |
| 7   | [docs/07_MIGRACION_DESDE_V1.md](docs/07_MIGRACION_DESDE_V1.md)   | Migrar `asistencia.db` y corte sin perder marcas                    |
| 8   | [docs/08_ENTORNO_DEV.md](docs/08_ENTORNO_DEV.md)                 | Docker día 1, PC del trabajo, mirror con señal real, tooling        |
| 9   | [docs/09_CONEXION_BIOMETRICOS.md](docs/09_CONEXION_BIOMETRICOS.md) | Conectar equipos: LAN o dominio+túnel, config del equipo, verificación |
| 10  | [docs/10_DESPLIEGUE_VPS_STAGING.md](docs/10_DESPLIEGUE_VPS_STAGING.md) | Despliegue en el VPS y staging                                      |
| 11  | [docs/11_BACKUPS.md](docs/11_BACKUPS.md)                         | Backup diario de la base con rotación y cómo restaurar              |
| 12  | [docs/12_BIOMETRIA_ALGORITMOS_Y_COMPATIBILIDAD.md](docs/12_BIOMETRIA_ALGORITMOS_Y_COMPATIBILIDAD.md) | Investigación: algoritmos ZK, compatibilidad de plantillas, flota propia |
| 13  | [docs/13_PLAN_MARCAJE_GLOBAL.md](docs/13_PLAN_MARCAJE_GLOBAL.md)   | Plan por fases: "enrolar una vez, marcar en cualquier sucursal"     |
| 14  | [docs/14_TESIS_BIOMETRICOS_ZKTECO.md](docs/14_TESIS_BIOMETRICOS_ZKTECO.md) | Tesis técnica: protocolo push por dentro, formatos reales, versiones del mercado y trampas |
| 15  | [docs/15_CASO_DESFASE_HORARIO.md](docs/15_CASO_DESFASE_HORARIO.md) | Caso de estudio: el desfase horario de los equipos nuevos, paso a paso |
| 16  | [docs/16_VACACIONES.md](docs/16_VACACIONES.md)                   | Vacaciones: saldo por gestión, adelanto, días tomados (LGT)          |
| 17  | [docs/17_GUIA_PERMISOS.md](docs/17_GUIA_PERMISOS.md)             | Guía de Permisos: flujo, pantallas v2, hoja impresa, límites        |
| 18  | [docs/18_GUIA_AGENDA.md](docs/18_GUIA_AGENDA.md)                 | Guía de la Agenda: vistas, capas, eventos, tareas, citas, celular   |
| 19  | [docs/19_INTEGRACION_ERPNEXT.md](docs/19_INTEGRACION_ERPNEXT.md) | Integración con ERPNext: plan, dos modos de venta, decisiones        |
| 20  | [docs/20_GUIA_MI_ASISTENCIA.md](docs/20_GUIA_MI_ASISTENCIA.md)   | Guía de Mi asistencia: estados del día, panel, origen de marcas     |
| 21  | [docs/21_GUIA_ANUNCIOS.md](docs/21_GUIA_ANUNCIOS.md)             | Guía del tablón de Anuncios: muro, audiencias, fotos, rendimiento   |
| 22  | [docs/22_BITACORA_ERPNEXT.md](docs/22_BITACORA_ERPNEXT.md)       | Integración con ERPNext: qué se cambió en cada fase, en la app y en el ERP |
| 23  | [docs/23_ERPNEXT_PRODUCCION.md](docs/23_ERPNEXT_PRODUCCION.md)   | Integración con ERPNext: qué repetir en producción, en qué orden y por qué |
| 24  | [docs/24_GUIA_KARDEX.md](docs/24_GUIA_KARDEX.md)                 | Guía del kardex del trabajador, el sueldo y los documentos          |
| 25  | [docs/25_GUIA_INTEGRACION_ERPNEXT.md](docs/25_GUIA_INTEGRACION_ERPNEXT.md) | Integración con ERPNext: cómo funciona, qué datos usa y cuáles no, y cómo conectarla |
| 26  | [docs/26_GUIA_ADELANTOS.md](docs/26_GUIA_ADELANTOS.md) | Adelantos de sueldo y préstamos en cuotas: quién pide y aprueba, el tope y el camino hasta el ERP |
| 27  | [docs/27_GUIA_DESCUENTOS.md](docs/27_GUIA_DESCUENTOS.md) | Descuentos del mes y horas extra: el artículo 45, los adelantos y cómo llegan a la boleta del ERP |
| 28  | [docs/28_GUIA_SOLICITUDES.md](docs/28_GUIA_SOLICITUDES.md) | Solicitudes: permisos, vacaciones, anticipos, préstamos y horas extra en un lugar; RR.HH. califica los permisos |
| 31  | [docs/31_GUIA_HORAS_EXTRA.md](docs/31_GUIA_HORAS_EXTRA.md) | Horas extra: se piden por día desde las marcas, las aprueba RR.HH., reglas y fórmula, y cómo llegan a la planilla del ERP |
| 34  | [docs/34_GUIA_LLAVE_DE_INTEGRACION.md](docs/34_GUIA_LLAVE_DE_INTEGRACION.md) | La llave con la que el ERP lee la app: rutas y alcances, cómo levantarla y probarla en desarrollo, y cómo crearla en producción |
| 35  | [docs/35_GUIA_CONECTAR_APP_Y_ERP.md](docs/35_GUIA_CONECTAR_APP_Y_ERP.md) | Conectar la app y el ERP en los dos sentidos: pasos, cómo comprobar que quedó bien, errores con su causa y qué hacer después de copiar el ERP |

## Referencia obligada

La documentación de V1 sigue siendo la fuente de verdad del **protocolo ADMS**
y de las **lecciones aprendidas**:

- `../BIOMETRICO-V1/docs/PROTOCOLO_ADMS_ZK.md` — cómo habla el equipo
- `../BIOMETRICO-V1/docs/MOTOR_CALCULO_ASISTENCIA.md` — algoritmo v1 + casos borde
- `../BIOMETRICO-V1/docs/PARA_V2_DESDE_CERO.md` — trampas conocidas (§ 9)

## Regla de oro (heredada de V1)

> **El biométrico no responde, solo empuja.** Todo se diseña alrededor de ADMS
> push: el equipo es el cliente, nosotros el servidor. La única forma de pedirle
> algo es encolar un comando que él recogerá en su próximo `/getrequest`.
