# Plan: "Enrolar una vez, marcar en cualquier sucursal"

> Hoja de ruta aprobable por fases. La base técnica y la matriz de
> compatibilidad de la flota están en
> [12_BIOMETRIA_ALGORITMOS_Y_COMPATIBILIDAD.md](12_BIOMETRIA_ALGORITMOS_Y_COMPATIBILIDAD.md).
> Estado: **propuesto** (nada de esto está implementado aún).

## Resumen ejecutivo

Hoy un empleado existe por `(empresa, sucursal, pin)` y solo puede marcar en
equipos de su sucursal; si marca en otra, el sistema crea un duplicado. El
objetivo de producto es que una persona enrolada una vez pueda marcar en
cualquier sucursal y el sistema la reconozca como la misma.

La solución tiene dos mitades independientes:

1. **Software (Fase 1)**: atribuir la marca a la persona correcta sin importar
   en qué equipo marque. No toca biometría — sirve ya, para quien esté
   enrolado manualmente en más de un equipo.
2. **Biometría (Fases 2–3)**: que el enrolamiento viaje solo. Los equipos ya
   nos empujan sus plantillas (`BIODATA`) y todos los de la flota soportan
   **BioPhoto** (la foto viaja y cada equipo genera su plantilla local — la
   vía oficial ZKTeco entre versiones de algoritmo distintas). La cara es la
   biometría que viaja; la huella solo entre equipos de la misma versión
   (v10 ↔ v10, v13 ↔ v13).

---

## Estado real y verificación (actualización 2026-09-16)

Verificado contra la base y los equipos de **producción** (solo lectura).

### Hoy no se guarda nada biométrico (confirmado)

Se revisó el esquema de producción tabla por tabla: **no existe ninguna tabla ni
columna de plantillas/fotos biométricas**, y el receptor descarta `BIODATA`/
`BIOPHOTO` (`push_ignorado`, "no guardamos biometria"). El servidor solo guarda,
por persona: identidad (PIN + nombre), marcas (equipo, hora, método `verify`) y
la **ficha técnica** del equipo en `dispositivo.info` (capacidades y versiones,
no contenido). Cada persona está enrolada **por separado en cada equipo**; las
plantillas viven solo dentro de cada equipo y no se comparten. Por eso el
marcaje global aún no existe: para lograrlo hay que **empezar a guardar** (Fase 2),
lo que dispara la decisión de política (consentimiento, cifrado, contratos).

Escala de producción al 2026-09-16: 6 equipos reales + 1 de prueba (todos
autorizados/online), ~29 k marcas, 56 empleados. **9 PINs repetidos entre
sucursales** → la Fase 1 necesita el manejo de ambigüedad (abajo) y un índice
`(empresa, pin)` (hoy el índice es por sucursal).

### El mapa real de grupos (SN de producción)

La compatibilidad se agrupa por **versión de algoritmo**, no por ciudad:

| Grupo | Equipos (SN) | Huella | Cara |
| --- | --- | --- | --- |
| **v13** | Cochabamba `NYU…541`, Santa Cruz `NYU…456`, El Alto Ceibo `BWS…178`, El Alto Satélite `BWS…024` | ZKFinger 13 — copia **directa** entre los 4 | VL 40.1 |
| **v10** | La Paz Illampu `SPK…016`, Almacén `UDP…078` | ZKFinger 10 — copia directa entre los 2 | VL 35.4 |

- **Huella:** viaja directa dentro de cada grupo; **no cruza** v13↔v10 (dos islas).
- **Cara:** viaja entre **todos** por el puente BioPhoto (foto → plantilla local
  en el destino). Es el camino **universal** de la flota.

### Investigación de casos parecidos (2026-09)

Los servidores ADMS open source (skylinebiz/adms en Node, s0x90 en Go, varios en
Laravel) son **solo de recepción**: reciben ATTLOG, no empujan plantillas. La
réplica de biometría entre equipos es territorio de **BioTime** (propietario de
ZKTeco). Conclusión: recibir marcas está trillado y es seguro; **la réplica de
plantillas es el diferenciador ("el gancho") y no tiene precedente público**, así
que se valida contra los equipos reales, no por especificación. La FAQ oficial de
ZKTeco confirma la vía del puente por foto entre versiones distintas.

### Los cuatro puntos a comprobar antes de apostar

1. **Sintaxis del comando por firmware.** Los M2F de Ceibo/Satélite hablan push
   **2.4.1** (clásico) y rechazan la sintaxis 3.x con `Return=-1004`. La plantilla
   v13 es la misma, pero **el comando para empujarla difiere** del que acepta el
   SenseFace 2A (3.1.x). Hay que probar cada sintaxis.
2. **Que el equipo donde se enrola entregue la FOTO** (`BIOPHOTO`), no solo la
   plantilla — sin foto no hay puente entre versiones de cara.
3. **Que los MB-VL viejos** (Illampu/Almacén, fw `3.0.6S`) **acepten la foto y
   generen plantilla** (`DATA UPDATE BIOPHOTO … PostBackTmpFlag=1`). Prueba de
   fuego para meterlos al esquema por cara.
4. **Capacidad** de cada equipo (`MaxFaceCount`/`MaxUserCount`) — los MB-VL son
   chicos: el alcance de réplica es por empleado, no "toda la empresa".

### Orden recomendado (piloto de menor a mayor riesgo)

1. **Fase 1 (software) primero** — garantizada, sin política de por medio.
2. **Piloto de réplica facial:** (A) copia de plantilla v13 **directa
   Ceibo↔Satélite** (o desde Santa Cruz) — el caso ganador; (B) el **puente por
   foto** hacia un MB-VL — la prueba que decide si la cara cubre toda la flota.
3. **Política de datos biométricos** cerrada antes de la Fase 2.

---

## Fase 0 — Base (✔ ya en producción)

- Receptor multi-generación: push clásico, 2.4.1 y PUSH 3.x con detección
  automática (`esPush3x` por versión mayor).
- Plug-and-play: auto-registro, setup inicial (histórico + registrados),
  auto-curado por handshake, mudanza de empleados al asignar sucursal.
- Perfilado automático de equipos: `dispositivo.info` con modelo, firmware,
  `FPVersion`, `FaceVersion`, `MultiBioVersion`, `MultiBioPhotoSupport`
  (vía registry, OPTIONS o comando `INFO`).
- Flota completa mapeada (doc 12 § 2): cara en los 5 equipos con BioPhoto;
  huellas en dos islas (MB-VL v10, SenseFace/M2F v13).

## Fase 1 — Marcaje global (solo software, chico)

**Qué:** un ajuste por empresa (`ajuste.clave = 'marcaje_global'`, la tabla
`ajuste` ya existe y está sin uso) que cambia la resolución de marcas en el
receptor.

**Resolución de empleado al llegar una marca** (en orden):

1. Empleado en la sucursal del equipo (comportamiento actual). Si existe → él.
2. Si no existe y el flag está activo: buscar por `(empresa, pin)` entre
   empleados **activos** de toda la empresa.
   - Exactamente 1 → atribuirle la marca (no se crea duplicado).
   - 0 → placeholder en la sucursal del equipo (como hoy).
   - Más de 1 (pin repetido entre sucursales) → placeholder + evento de
     auditoría `marca.pin_ambiguo` (es ambiguo; que lo resuelva RRHH).

**Además:**

- Toggle en Configuración → Empresa: "Los empleados pueden marcar en
  cualquier sucursal". Al activarlo, la UI lista los PIN duplicados entre
  sucursales (la única disciplina que exige el modo global).
- Detalle de marcas/reportes: mostrar en qué equipo/sucursal se hizo cada
  marca (la columna `dispositivoId` ya existe).
- Motor y jornadas: sin cambios — ya calculan por empleado y el horario
  aplicado es el del empleado (ADR-013).

**Aceptación:** con el flag activo, un empleado de Santa Cruz enrolado a mano
en Illampu marca allá y aparece en SU jornada, sin empleado duplicado. Con el
flag apagado, todo se comporta exactamente como hoy.

## Fase 2 — Bóveda biométrica (medio)

**Qué:** guardar lo que los equipos ya empujan, para poder replicarlo.

- **Política primero**: guardar plantillas/fotos biométricas es un cambio de
  política (hoy se descartan a propósito). Requisitos: consentimiento
  informado del empleado, cláusula en contratos con clientes, cifrado en
  reposo (clave en `.env`, fuera del repo), borrado automático al desactivar
  al empleado. Lineamientos en doc 12 § 4.
- **Schema** (migración Prisma):
  - `plantilla_biometrica`: empleadoId, tipo (1=huella, 9=cara VL...),
    `no` (dedo/pose), majorVer, minorVer, formato, `tmp` (cifrado),
    dispositivoOrigenId, creado/actualizado.
    Única por (empleadoId, tipo, no).
  - `biofoto`: empleadoId, jpg (cifrado), tamaño, origen. Única por empleado.
- **Receptor**: ingerir `table=BIODATA` y `table=BIOPHOTO` (hoy
  `push_ignorado`), y los `FP`/`FACE` que llegan dentro de OPERLOG en
  firmwares clásicos. Si un equipo no empuja BIODATA solo, habilitar
  `BIODATAStamp`/`TransFlag` en el handshake.
- **UI**: en la ficha del empleado, qué biometría tiene registrada (tipo,
  versión, equipo de origen) — sin mostrar jamás el contenido.

**Aceptación:** enrolar a alguien en cualquier equipo → en segundos su
plantilla/foto queda en la bóveda, visible en su ficha.

## Fase 3 — Réplica automática (medio-grande)

**Qué:** distribuir el enrolamiento a los demás equipos.

- **Alcance por empleado**: en la ficha, elegir en qué sucursales puede
  marcar ("su sucursal" por defecto, "todas" o selección). Eso define a qué
  equipos replicar.
- **Distribución** (cola de comandos existente, ADR-008):
  1. `DATA UPDATE USERINFO` / `DATA UPDATE user` (según generación) — crea
     el usuario con PIN y nombre en el equipo destino.
  2. Plantilla directa si la versión coincide: `DATA UPDATE BIODATA ...`
     (filtrando por el `MultiBioVersion` del destino, por tipo).
  3. Caras entre versiones distintas: `DATA UPDATE BIOPHOTO ... PostBackTmpFlag=1`
     — el equipo genera su plantilla local y la devuelve (entra a la bóveda
     con su versión).
  4. Huella entre islas (v10 ↔ v13): **no se replica** — queda registrado en
     la ficha como "no disponible en ese equipo" (la cara cubre el marcaje).
- **Verificación**: ACK por comando (ya existe) + `DATA COUNT` periódico para
  detectar divergencias. Reintentos con la expiración actual.
- **Baja**: al desactivar un empleado, `DATA DELETE` en todos los equipos
  donde fue replicado + purga de bóveda.
- **Panel**: estado de sincronización por equipo (pendientes, errores,
  última verificación).

**Aceptación:** enrolar en Santa Cruz → en minutos la persona puede marcar
con la cara en Illampu, El Alto y el Almacén; la marca cae en su jornada
(Fase 1). Darla de baja la borra de todos los equipos.

**Cuidados:** capacidad de los equipos (`MaxUserCount`/`MaxFaceCount` — los
MB-VL son chicos: no replicar "toda la empresa" a equipos con cupo limitado,
por eso el alcance es por empleado); nunca borrar-antes-de-escribir (BioTime
lo hace y un corte a mitad deja al empleado sin acceso — nosotros escribimos
y verificamos); el PIN lo gobierna el servidor.

## Fase 4 — Producto/comercial (continuo)

- Lista de equipos certificados para la venta (familia ZKFace V4.0 +
  ZKFinger v13: SenseFace 2A/3/4/7A estándar, M2-LR/M2F PRO). Regla de
  compra: "la verdad es el `MultiBioVersion` del equipo, no la ficha".
- Matriz de compatibilidad automática en la web (con los `info` que ya
  capturamos): qué equipo sincroniza qué con cuál.
- Cláusula de datos biométricos en contratos + consentimiento en el alta del
  empleado.

## Cómo funciona técnicamente (el camino, de punta a punta)

Decisiones de arquitectura: ADR-014 a ADR-019 en
[01_VISION_Y_DECISIONES.md](01_VISION_Y_DECISIONES.md). El reparto de
responsabilidades es el mismo que usa el ecosistema oficial ZK: **el equipo
enrola y verifica; el servidor guarda, traduce y distribuye.**

### a) El enrolamiento llega solo al servidor

Al enrolar a alguien en cualquier equipo, este guarda la biometría local y la
empuja por ADMS (así fue diseñado el protocolo para que BioTime respalde
enrolamientos — nosotros ocupamos ese rol):

```
POST /iclock/cdata?table=BIODATA   → Pin=7  Type=9  MajorVer=40  MinorVer=1  Tmp=<b64 ~27KB>
POST /iclock/cdata?table=BIOPHOTO  → foto JPG del rostro
```

`Tmp` es la **plantilla**: el resultado matemático del algoritmo (versión
40.1 en el ejemplo), NO una imagen. Solo la entiende un equipo con la misma
versión — de ahí todo el diseño. La fase 2 guarda ambas cosas cifradas
(bóveda), indexadas por empleado + tipo + versión.

### b) Réplica a otros equipos: dos caminos

Al habilitar al empleado en otra sucursal, el servidor encola en la cola de
comandos existente (ADR-008), y siempre primero `DATA UPDATE USERINFO`
(crea PIN + nombre en el destino):

- **Misma versión de algoritmo** (SenseFace 40.1 → M2F 40.1):
  `DATA UPDATE BIODATA … Tmp=<mismo blob>` — copia directa, instantánea.
- **Versión distinta** (40.1 → MB20-VL 35.4): el blob sería rechazado
  (`Return<0`). Se manda la **foto**, que es neutral al algoritmo:
  `DATA UPDATE BIOPHOTO … PostBackTmpFlag=1`. El equipo destino corre SU
  algoritmo sobre la foto y genera su plantilla local (como un enrolamiento
  sin la persona presente); el flag hace que la devuelva al servidor, y la
  bóveda queda con la cara en ambas versiones. Mecanismo oficial ZK
  (FAQ + BioTime).

Elección de camino: comparar el `MultiBioVersion` del destino
(`dispositivo.info`, ADR-016) con la versión de la plantilla en bóveda, tipo
por tipo. Verificación: ACK por comando + `DATA COUNT` periódico
(ADR-019: escribir y verificar, nunca borrar-antes-de-escribir).

### c) El marcaje es 100 % local al equipo

La verificación cara-contra-plantilla ocurre **dentro del equipo** (<0,4 s,
funciona sin red; el equipo bufferea marcas si el túnel cae). El servidor
solo recibe el resultado (`rtlog`/ATTLOG con `pin` + hora) y lo atribuye:
con marcaje global (fase 1), el `pin` se resuelve a nivel **empresa** — misma
persona, una sola jornada, con la sucursal del equipo registrada en la marca.
Ambigüedad (dos activos con el mismo pin) = placeholder + auditoría, nunca
adivinar.

### d) Por qué la huella no viaja entre islas

No existe "foto de huella" que el destino pueda re-procesar, y ZK no publica
conversión entre versiones de plantilla (doc 12 § 1). Por eso ADR-017: la
cara garantiza el marcaje global en toda la flota de luz visible; la huella
se replica solo v10↔v10 / v13↔v13 y funciona como respaldo por sucursal.

### e) Baja y autoridad del PIN

Desactivar al empleado encola `DATA DELETE` en cada equipo donde fue
replicado y purga la bóveda. El PIN lo asigna el servidor (autoridad única) —
requisito del marcaje global.

## Orden y dependencias

```
Fase 1 (independiente, valor inmediato)
Fase 2 (independiente de la 1; requiere decisión de política)
Fase 3 (requiere 1 + 2)
Fase 4 (paralela, sin código crítico)
```

Cada fase se desarrolla en dev, se prueba con `fake-device` (ya simula las
tres generaciones) y con los equipos reales, se revisa, y recién se despliega
— el flujo de siempre.
