# Guía del tablón de Anuncios (qué puede hacer y hasta dónde)

Estado al 2026-09-29, `master` 74177b2 (ADR-030 a ADR-032, ADR-034, ADR-037 y
ADR-039). Es el muro interno de la empresa: una columna de publicaciones,
estilo red social.

## 1. Qué hay en la pantalla

- **Encabezado:** "Anuncios", un buscador y **Publicar** (para quien puede
  publicar, ver §2).
- **Izquierda:**
  - Los filtros con su conteo: Todos, Sin leer, Fijados, Eventos, Mis
    publicaciones y Archivados.
  - Las **áreas**: tocar una filtra junto con el filtro elegido, y tocarla de
    nuevo la quita.
- **Centro:**
  - **Composer:** Foto (las fotos elegidas entran directo al editor), Video
    (enlace de YouTube), Evento y a quién le llega.
  - **Cada publicación:**
    - autor con foto, hace cuánto y el área como punto de color;
    - "Nuevo" si no la leíste;
    - título y texto con "Ver más";
    - foto 16:9 con su encuadre y "+N", o el video, que se reproduce ahí
      mismo.
  - **Eventos:** "Agregar a mi agenda" crea el evento en tu agenda (ADR-038).
    No se edita desde ahí, porque su fecha la pone el anuncio.
  - **Reacciones y lectura:** los emojis con el total, "Visto por X de Y",
    Me gusta (reacciona con el pulgar arriba y, si ya reaccionaste, lo quita), Comentar y Reaccionar.
  - **Comentarios:** el primero a la vista y "Ver N comentarios más".
  - **Menú "…":** editar, fijar, archivar o borrar, para quien publicó.
    "Abrir en grande" y "Copiar enlace" están para todos.
- **Derecha:** próximos eventos, "¿Quién leyó lo mío?" y cumpleaños de los
  próximos 30 días.
- **Detalle en grande:** se abre con el título o la foto y tiene enlace propio
  (`/anuncios?id=ID`), el mismo que usan los avisos de la campanita. Muestra
  la galería completa y quién reaccionó. Además:
  - `/anuncios?nuevo=1` abre el composer.
  - `/anuncios?editar=ID` abre la edición.

## 2. Quién publica y a quién le llega

- **Anuncios para mi equipo** (`anuncios.equipo`, jefes de fábrica): publica
  en las áreas donde tiene gente a cargo.
- **Anuncios para toda la empresa** (`anuncios.empresa`, RR.HH. y admin de
  fábrica): publica para todos o para cualquier área, y puede editar o borrar
  anuncios ajenos.
- Cada anuncio va a **toda la empresa o a un área**.
- El filtro por área de la izquierda solo acota lo que ya ves; no cambia quién
  ve qué.
- La lectura confirmada ("Visto por X de Y") cuenta sobre esa audiencia.

Los permisos se ajustan por rol o por usuario en Configuración → Permisos
(ADR-029).

## 3. Fotos y rendimiento

- Al publicar, el navegador arma una versión de 1080 px de cada foto, que la
  API guarda en `anuncio_foto.miniatura`. El muro y el Inicio la piden con
  `?tam=vista`, y el detalle y el visor usan la original.
- Con 2000 anuncios cargados, el muro pide unos 0,1 MB de fotos al abrir y la
  API responde en unos 15 ms (ADR-039).
- Las fotos viejas, sin versión chica, se sirven como antes.

## 4. Para probar en dev

- Para publicar para todos, usa `admin@gemmatex.com.bo`. Para publicar solo
  en su área, cualquier jefe (por ejemplo, `victor.manuel@gemmatex.com`).
- **Carga de 2000 anuncios:**
  - Cargar con `scripts/dev/carga-anuncios-2000.sql` y deshacer con
    `carga-anuncios-2000-limpiar.sql`.
  - Están en el checkout principal y no en el repo. **Solo dev.**

## 5. Hasta dónde llega (límites hoy)

- **Área como pastilla de color:** va como punto (preferencia del usuario).
- **"Fijado por …":** la API no guarda quién fijó; dice "Fijado".
- **No existen en el backend:**
  - "Asistiré" con lista de asistentes;
  - "Me gusta / Responder" en comentarios;
  - "Saludar" en cumpleaños.
- **Duración de los videos:** YouTube no la da sin su API.
- **Fotos en la base:** 2000 anuncios suman unos 370 MB, que pesan en los
  respaldos. Llevarlas a disco o a un almacenamiento de objetos es un cambio
  pendiente.
- **Avisos de la campanita:** se acumulan (uno por persona por anuncio).
  Conviene limpiar los leídos viejos.

## 6. Encuesta, lectura obligatoria y guardados (ADR-075, 2026-10-17)

- **Encuesta:** al publicar, "Es una encuesta" con 2 a 5 opciones y, si se
  quiere, hasta qué día se vota. Cada persona vota una opción (y la puede
  cambiar hasta el cierre); después ve las barras con el %. Las opciones se
  pueden editar mientras nadie haya votado. El tablón del Inicio solo señala
  "Encuesta · N votos": se vota en el muro.
- **Lectura obligatoria:** una casilla junto a "Fijar arriba". El anuncio
  muestra "Leído por X de Y" y el botón "Confirmar lectura"; quien publica
  sigue viendo quién lo vio y quién falta. En la app, el de lectura
  obligatoria sin confirmar va arriba del muro hasta que se confirma.
- **Guardados:** el botón "Guardar" en cada publicación y el filtro
  "Guardados" (solo los de uno).
- **Video:** sigue siendo el enlace de YouTube en el texto. La app muestra la
  miniatura y abre YouTube.
- **"N van":** cuántos sumaron el evento a su agenda (lo muestra la app).
