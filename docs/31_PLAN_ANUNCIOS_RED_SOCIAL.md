# Plan: Anuncios, la red social interna (2026-10-19)

Los Anuncios son nuestra pequeña red social. La inspiración es Instagram,
pero con **marca propia**: nuestros nombres (Hilos, marcas, RR.HH.), nuestros
colores, y nada de "Seguir" ni "Sugerencias". La web y la app tienen que verse
y funcionar igual. Lo que ya había está en
[`21_GUIA_ANUNCIOS.md`](21_GUIA_ANUNCIOS.md) (ADR-030 a 039 y ADR-075).

## Decisiones del usuario (2026-10-19)

- La pantalla de la web (tres columnas y el composer) **le gusta como está**;
  lo que no le gusta son las publicaciones del centro: quiere una
  **combinación** entre "Hilos + Actual" (lo elegido para el celular, ADR-075)
  y la web.
- **Encuesta:** "replica lo de Instagram"; en el Inicio se tienen que ver las
  opciones y poder votar.
- **Empleados publican** (texto y fotos): todo **configurable** en
  Configuración → Anuncios, con cada opción para marcar (si publican,
  texto/fotos, a su área o a toda la empresa, con o sin aprobación de
  RR.HH.).
- **Texto con fondo:** sí, fondos de la marca y además **color de texto y de
  fondo personalizables**, con **vista previa** de la publicación.
- **Avisos:** textos por tipo de anuncio en la campanita, y **push con
  Firebase** para que lleguen con la app cerrada (el usuario crea el proyecto
  de Firebase; sin eso Android no entrega mensajes con la app cerrada).
- **Medición:** sumar lo de anuncios a Configuración → Uso.

## Fases

1. **Encuesta como Instagram** — hecha el 2026-10-19. Una sola pieza
   (`<app-encuesta>` en la web, `EncuestaBloque` en la app): barras
   redondeadas con el círculo a la izquierda para votar (eran píldoras hasta
   el pulido del 2026-10-19); al votar, cada opción se llena de izquierda a derecha con su
   porcentaje (degradado azul → verde de la marca), la mía con borde azul y
   ✓, la que va ganando un poco más fuerte; pie "N votos · votaste X ·
   cierra el lunes 19". Está en el muro, en el detalle (antes no estaba) y en
   el tablón del Inicio (web y app), donde ahora se vota sin salir.
2. **Muro de la web como "Hilos":** cada publicación con la anatomía de la
   app: cabecera con "Nuevo", texto con "Ver más", media (foto 16:9 y video
   que se reproduce ahí), caja de evento con "N van" y "Asistiré", encuesta,
   lectura obligatoria, fila de acciones con las reacciones al pasar el
   mouse, "quién reaccionó", y la última respuesta colgando en vez del cuadro
   de comentar siempre abierto. **Hecha el 2026-10-19** (en revisión del
   usuario en dev).
3. **Tipos de publicación completos y guiados:** Texto, Texto con fondo
   (colores de la marca + personalizados, vista previa), Fotos, Video,
   Evento, Encuesta; lectura obligatoria como marca sobre cualquiera. Mismo
   listado en web y app, con "¿qué quieres publicar?" paso a paso.
   **Hecha el 2026-10-19** (ADR-078): grilla/chips de tipos, texto con fondo
   con fondos de la marca, color propio, color del texto y vista previa.
   Ajustes tras la revisión del usuario (mismo día): el tablón del Inicio
   (el texto con fondo llena el marco; el solo texto, sobre un fondo suave
   de la marca), el detalle con la anatomía del de Instagram (media sobre
   negro a casi toda la ventana, la conversación a la derecha, la X afuera),
   y el evento entre dos fechas con el calendario de Solicitudes (web y app).
4. **Empleados publican + Configuración → Anuncios:** permiso
   `anuncios.publicar` y una pestaña con cada cosa que se puede o no hacer
   (empleados publican texto/fotos, destino, aprobación de RR.HH.,
   reacciones, comentarios, encuestas, eventos, guardar, lectura obligatoria,
   videos, cuántas fotos, quién fija). Guardado en `ajuste.anuncios`,
   auditado; la API lo respeta y la web y la app lo leen.
5. **Avisos por tipo + push:** `anuncio_nuevo` con el tipo ("X publicó un
   evento: … el mar 21", "X abrió una encuesta", "Lectura obligatoria: …",
   "X compartió fotos / un video", "X publicó en tu área") en la campanita
   de la web y de la app; y Firebase Cloud Messaging: `firebase_core` +
   `firebase_messaging` en la app (con aprobación), token por celular junto
   al registro del celular, y la API manda por Firebase cada aviso de
   campanita al crearlo. Solo Android por ahora.
   **Push hecho el 2026-10-19 (ADR-077):** planificador en la API, token por
   celular, canal `avisos` en la app; falta que el usuario entregue la cuenta
   de servicio (`FIREBASE_CREDENCIALES`) y los textos por tipo de anuncio.
6. **Medición:** la web registra las mismas acciones que la app (publicar por
   tipo, reaccionar, comentar, votar, lectura, guardar, abrir video, abrir
   detalle) y Configuración → Uso suma una sección "Anuncios": publicaciones
   por tipo, alcance (visto por %), reacciones, comentarios, votos, lecturas
   confirmadas, las más vistas y por área.

## Para después (no decidido)

- Ver quién votó qué (para quien publicó), como las burbujas de Instagram.
- Responder y "me gusta" en comentarios.
- iPhone (push necesita cuenta de desarrollador de Apple).
