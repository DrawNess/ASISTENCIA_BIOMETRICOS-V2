# Biometría: algoritmos, compatibilidad entre equipos y estrategia "enrolar una vez"

> Investigación 2026-08-27 para el objetivo de producto **"enrolar una vez,
> marcar en cualquier sucursal"**. Combina evidencia empírica de nuestra flota
> (OPTIONS/BIODATA capturados por el receptor) con fichas técnicas y FAQ
> oficiales de ZKTeco. Aún **no implementado** — este doc es la base de diseño.

---

## 1. La regla de oro de las plantillas

Una plantilla biométrica ZK es un blob propietario ligado a **tipo biométrico +
versión de algoritmo**. La compatibilidad es:

| Caso | ¿Se puede copiar la plantilla? |
| --- | --- |
| Mismo tipo, misma versión (ej. cara VL 40.1 → cara VL 40.1) | ✔ Directa (`DATA UPDATE BIODATA`) |
| Cara luz visible, versiones distintas (39.x ↔ 58.x ↔ 40.x) | ✖ Plantilla no; ✔ **vía BIOPHOTO** (ver § 4) |
| Huella v10 ↔ v13 (o v9 ↔ v10, v12) | ✖ Sin conversión oficial; re-enrolar u homogeneizar flota |
| Cara infrarroja (Face 7.0) ↔ cara luz visible | ✖ Mundos separados, ni BioPhoto sirve (NIR requiere enrolamiento presencial) |

Confirmado por el FAQ oficial de ZKTeco (cita el caso "58.16 vs 39.1") y por la
guía de ZKFinger 10 ("no compatible con 9.0, re-enrolar"). No existe ninguna
herramienta pública de conversión entre versiones ZK (solo ZK10→ISO/ANSI,
unidireccional).

## 2. Nuestra flota (verificado en producción, 2026-08-26; ampliada 2026-09-16)

| Equipo | Modelo | Protocolo push | Huella | Cara |
| --- | --- | --- | --- | --- |
| `NYU7252200456` (Santa Cruz) | SenseFace 2A | 3.1.2 | **ZKFinger 13.0** | **VL 40.1** (ZKFace V4.0) |
| `BWS5252200178` (El Alto Ceibo) | M2F PRO-UD | 2.4.1 | **ZKFinger 13.0** | **VL 40.1** (ZKFace V4.0) |
| `BWS5252200024` (El Alto Satélite) | M2F PRO-UD | 2.4.1 | **ZKFinger 13.0** | **VL 40.1** (ZKFace V4.0) |
| `NYU7252200541` (Cochabamba) | SenseFace 2A | 3.1.x | **ZKFinger 13.0** | **VL 40.1** (ZKFace V4.0) |
| `SPK7250200016` (La Paz Illampu) | **MB20-VL** (confirmado por `INFO` 2026-08-27) | clásico/2.x (fw `Ver 3.0.6S`) | **ZKFinger 10.0** | **VL 35.4** (+ BioPhoto) |
| `UDP3245100078` (Almacén) | **MB10-VL** (confirmado por `INFO` 2026-08-27) | clásico/2.x (fw `Ver 3.0.6S`) | **ZKFinger 10.0** | **VL 35.4** (+ BioPhoto) |

**Los cuatro equipos nuevos (SenseFace 2A / M2F PRO) son 100 % compatibles entre
sí** (huella y cara): Cochabamba, Santa Cruz, El Alto Ceibo y El Alto Satélite. Y
**los dos MB-VL son 100 % compatibles entre sí** (huella v10 + cara 35.4).
Entre ambos grupos: plantillas de huella **no** viajan (v10 ≠ v13); las caras
viajan **vía BioPhoto** (los seis equipos son de luz visible y todos declaran
`MultiBioPhotoSupport` posición 9 = 1). Es decir: la flota completa entra al
plan "enrolar una vez" por el lado facial; las huellas forman dos islas.

Las plantillas reales ya se capturaron en logs: `BIODATA Type=1 MajorVer=13`
(huella, ~800 B) y `Type=9 MajorVer=40 MinorVer=1` (cara, 14–27 KB base64).
La ficha de los MB-VL se obtuvo encolando el comando `INFO` (la respuesta
llega en el body del `devicecmd` y desde `1b808c8` se guarda en
`dispositivo.info`). Un SN también se resuelve a modelo en zkteco.com →
*Anti-Counterfeiting Enquiry*.

## 3. El mapa de versiones del mercado (para vender e instalar sin sorpresas)

**Familia recomendada para estandarizar — ZKFace V4.0 + ZKFinger V13** (la que
ya tenemos; plantillas copiables 1:1):

- Económicos: **M2-LR / M2F PRO-LR/UD**, **SenseFace 2A**
- Medios: **SenseFace 3A / 4A** · Altos: **SenseFace 7A** (⚠ evitar la
  variante "big capacity 50k": baja a V3.7 y rompe la compatibilidad directa)

**Familias que NO mezclan plantillas con la nuestra** (solo BioPhoto, por ser
luz visible): SpeedFace-V5L (cara 39.x, huella **v10**), SpeedFace M4 y
ProFace X (cara 58.x), uFace800 Plus (V12), EFace10 (3.5/3.8), G4 (huella v12).

**Generación infrarroja (uFace800, MB160/360/460, iFace, SFace900, VF380…)**:
cara Face 7.0 + huella v10. Incompatible con todo lo anterior; solo
enrolamiento presencial por equipo.

⚠ El mismo modelo puede venir con otra versión según región/pedido (V5L existe
con huella v13 o v10; los V13 se piden de fábrica "V10 optional"). **La verdad
operativa es siempre el `MultiBioVersion` que reporta el equipo real**, no la
ficha. Nuestro receptor ya lo guarda en `dispositivo.info`.

### MultiBioVersion / MultiBioDataSupport (posiciones separadas por `:`)

Índice = tipo biométrico: 0 general · **1 huella** · **2 cara NIR** · 3 voz ·
4 iris · 5 retina · 6 palma impresa · 7 vena de dedo · 8 palma NIR ·
**9 cara luz visible** · 10 palma luz visible.
Ej. SenseFace 2A: `MultiBioVersion=0:13.0:0:0:0:0:0:0:0:40.1`.

## 4. La respuesta al problema: arquitectura tipo BioTime

Es exactamente lo que hace el software oficial (BioTime "Auto-synchronization
of Biometric Templates by Area") y todo va por el protocolo push que ya
hablamos:

1. **Captura**: los equipos ya empujan `BIODATA` al enrolar (y `OPERLOG FP`/
   `FACE` los clásicos). Hoy lo descartamos; habría que **guardarlo**:
   tabla con `(empleado, tipo, no/fid, majorVer, minorVer, tmp)` + BioPhoto.
2. **Réplica filtrada por versión**: al habilitar a un empleado en otra
   sucursal, encolar `DATA UPDATE USERINFO` + `DATA UPDATE BIODATA ...` solo a
   equipos cuyo `MultiBioVersion` coincida en ese tipo. Nunca cruzar versiones
   (el equipo responde `Return<0`; p. ej. `-1004` tabla no soportada).
3. **Puente entre versiones VL**: si las caras difieren de versión, enviar
   `DATA UPDATE BIOPHOTO PIN=..\tType=9\tSize=..\tPostBackTmpFlag=1\tContent=<JPG b64>`
   (JPG < 365 KB, ideal 600×800). El equipo genera su plantilla local y, con
   `PostBackTmpFlag=1`, la devuelve al servidor. Vía oficial ZKTeco.
4. **Huellas entre versiones**: no hay puente. Opciones: comprar la flota
   nueva homogénea (v13), pedir variante v10 de fábrica donde convenga
   convivir con equipos viejos, o re-enrolar.
5. **Detalles de protocolo confirmados**: los equipos anuncian
   `MaxPackageSize` (SenseFace: 2 MB) — una plantilla facial de 27 KB viaja
   bien en un comando; BioTime al re-sincronizar borra la plantilla en el
   equipo y la reescribe; `DATA UPDATE USERINFO` es upsert por PIN (el
   servidor debe ser la autoridad del PIN).

### Implicación de privacidad

Guardar plantillas/fotos en el servidor es un cambio de política (hoy se
descartan). Lineamientos ZKTeco + buena práctica: consentimiento informado,
uso limitado a asistencia/acceso, cifrado en reposo, borrado al desvincular al
empleado. Incluirlo en contratos con clientes.

## 5. Hoja de ruta propuesta (pendiente de aprobación — no implementado)

1. **Fase 1 — marcaje global (software)**: ajuste por empresa para atribuir la
   marca al mismo empleado en cualquier equipo (resolución por PIN a nivel
   empresa con manejo de ambigüedad). No toca biometría.
2. **Fase 2 — bóveda de plantillas**: guardar BIODATA/BioPhoto que ya llegan,
   cifrado, con versión por tipo.
3. **Fase 3 — réplica**: habilitar empleado ↔ sucursales; distribución
   filtrada por versión + puente BioPhoto; verificación por ACK y `DATA COUNT`.
4. **Comercial**: lista de equipos certificados (familia V4.0/v13) y regla de
   compra ("verificar MultiBioVersion, no la ficha").

## Fuentes principales

- FAQ oficial ZKTeco (incompatibilidad 58.16 vs 39.1; BioPhoto): <https://www.zkteco.com/en/faq>
- Manual ZKBio Time (áreas, Re-synchronize, Bio-Photo): <https://zkteco.co.za/wp-content/uploads/2025/06/ZKBio-Time_User-Manual_20240924.pdf>
- Protocolo PUSH (BIODATA/BIOPHOTO/MultiBio\*): <https://www.scribd.com/document/604032067/Attendance-PUSH-Communication-Protocol-20200325>
- Comandos con ejemplos (TA Push SDK): <https://smartid.com.vn/goi-y-cau-lenh-lap-trinh-dieu-khien-trong-ta-push-sdk-danh-cho-cac-may-cham-cong-kiem-soat-ra-vao-zkteco.html>
- Implementación de referencia (formatos verificados): <https://github.com/ecosoft-frappe/thai_zkt>
- Fichas: SenseFace 2A/3/4/7, M2-LR/M2F PRO, SpeedFace V5L/M4, ProFace X, uFace800(+), G4 — enlazadas en el historial de investigación (2026-08-27).
- Guía de datos biométricos ZKTeco: <https://www.zkteco.com/en/notices/Guidelines-on-the-Use-of-Biometric-Data>
- Incompatibilidad huella v9/v10 (guía ZKFinger 10 / FingerTec): <https://www.fingertectips.com/2012/08/fingerprint-templates-storage-for.html>
