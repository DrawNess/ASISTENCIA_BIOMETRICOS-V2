import 'dart:async';

import 'package:cached_network_image/cached_network_image.dart';
import 'package:cached_network_image_platform_interface/cached_network_image_platform_interface.dart' show ImageRenderMethodForWeb;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../app/theme.dart';
import '../data/api.dart';
import '../data/modelos.dart';

/// Componentes base del prototipo (seccion 4.4): chip, titulo de seccion,
/// tarjeta, hoja inferior, toast, avatar, botones y estados.

// ---------------------------------------------------------------- chips

enum TonoChip { ora, grn, blu, yel, pur, gry, pnk, red }

/// `.chip`: pildora de 24 de alto, 12 w800.
class StatusChip extends StatelessWidget {
  const StatusChip(this.texto, {super.key, this.tono = TonoChip.gry, this.alto = 24, this.tam = 12, this.icono});
  final String texto;
  final TonoChip tono;
  final double alto;
  final double tam;
  final Widget? icono;

  static (Color, Color) colores(TonoChip t) => switch (t) {
    TonoChip.ora => (AppColors.oraBg, AppColors.oraInk),
    TonoChip.grn => (AppColors.grnBg, AppColors.grnInk),
    TonoChip.blu => (AppColors.blueBg, AppColors.blue),
    TonoChip.yel => (AppColors.yelBg, AppColors.yelInk),
    TonoChip.pur => (AppColors.purBg, AppColors.purInk),
    TonoChip.pnk => (AppColors.pnkBg, AppColors.pnk),
    TonoChip.gry => (AppColors.gryBg, AppColors.gryInk),
    TonoChip.red => (const Color(0xFFFDECEC), const Color(0xFFC62828)),
  };

  @override
  Widget build(BuildContext context) {
    final (bg, ink) = colores(tono);
    return Container(
      height: alto,
      padding: const EdgeInsets.symmetric(horizontal: 10),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(999)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icono != null) ...[IconTheme(data: IconThemeData(color: ink, size: tam + 3), child: icono!), const SizedBox(width: 6)],
          Text(texto, style: AppText.num(tam, FontWeight.w800, color: ink), maxLines: 1, overflow: TextOverflow.ellipsis),
        ],
      ),
    );
  }
}

/// `.lbl`: etiqueta en mayusculas.
class Etiqueta extends StatelessWidget {
  const Etiqueta(this.texto, {super.key, this.color});
  final String texto;
  final Color? color;
  @override
  Widget build(BuildContext context) =>
      Text(texto.toUpperCase(), style: AppText.etiqueta.copyWith(color: color), maxLines: 1, overflow: TextOverflow.ellipsis);
}

// ---------------------------------------------------------------- secciones

/// `.sh`: titulo azul + enlace a la derecha. Paddings: 0 16 14.
class SectionHeader extends StatelessWidget {
  const SectionHeader(this.titulo, {super.key, this.accion, this.alTocar, this.padding = const EdgeInsets.fromLTRB(16, 0, 16, 14)});
  final String titulo;
  final String? accion;
  final VoidCallback? alTocar;
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: padding,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.baseline,
        textBaseline: TextBaseline.alphabetic,
        children: [
          Expanded(child: Text(titulo, style: AppText.seccion)),
          if (accion != null) Enlace(accion!, alTocar: alTocar),
        ],
      ),
    );
  }
}

/// `.sh a`, `.lk`, `.lnk`: enlace azul 13 w800.
class Enlace extends StatelessWidget {
  const Enlace(this.texto, {super.key, this.alTocar, this.tam = 13, this.color = AppColors.blue});
  final String texto;
  final VoidCallback? alTocar;
  final double tam;
  final Color color;
  @override
  Widget build(BuildContext context) => InkWell(
    onTap: alTocar,
    borderRadius: BorderRadius.circular(8),
    child: Padding(
      padding: const EdgeInsets.symmetric(horizontal: 2, vertical: 2),
      child: Text(texto, style: TextStyle(fontSize: tam, fontWeight: FontWeight.w800, color: color)),
    ),
  );
}

/// `.card` / `.pc2`: tarjeta blanca de radio 16-18 con borde `line`.
class AppCard extends StatelessWidget {
  const AppCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(14),
    this.radio = 16,
    this.color = AppColors.surface,
    this.borde = true,
    this.alTocar,
    this.margin,
  });
  final Widget child;
  final EdgeInsets padding;
  final double radio;
  final Color color;
  final bool borde;
  final VoidCallback? alTocar;
  final EdgeInsets? margin;

  @override
  Widget build(BuildContext context) {
    final caja = Material(
      color: color,
      borderRadius: BorderRadius.circular(radio),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: alTocar,
        child: Container(
          padding: padding,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(radio),
            border: borde ? Border.all(color: AppColors.line) : null,
          ),
          child: child,
        ),
      ),
    );
    return margin == null ? caja : Padding(padding: margin!, child: caja);
  }
}

// ---------------------------------------------------------------- avatares

/// `.av` / `InitialsAvatar`: circulo con iniciales y pastel segun la persona; con foto si la hay.
class InitialsAvatar extends StatelessWidget {
  const InitialsAvatar(this.nombre, {super.key, this.tam = 34, this.fotoUrl, this.api, this.fondo, this.tinta});
  final String nombre;
  final double tam;
  final String? fotoUrl;
  final Api? api;
  final Color? fondo;
  final Color? tinta;

  @override
  Widget build(BuildContext context) {
    final (bg, ink) = AppColors.pastelDe(nombre);
    final circulo = Container(
      width: tam,
      height: tam,
      decoration: BoxDecoration(color: fondo ?? bg, shape: BoxShape.circle),
      alignment: Alignment.center,
      child: Text(
        iniciales(nombre),
        style: TextStyle(fontSize: (tam * .4).roundToDouble(), fontWeight: FontWeight.w900, color: tinta ?? ink),
      ),
    );
    if (fotoUrl == null || api == null) return circulo;
    return ClipOval(
      child: SizedBox(
        width: tam,
        height: tam,
        child: FotoRed(api: api!, ruta: fotoUrl!, alFallar: circulo),
      ),
    );
  }
}

/// Una imagen de la API, con la sesion en el encabezado.
class FotoRed extends StatelessWidget {
  const FotoRed({super.key, required this.api, required this.ruta, this.alFallar, this.fit = BoxFit.cover, this.alineacion = Alignment.center});
  final Api api;
  final String ruta;
  final Widget? alFallar;
  final BoxFit fit;
  final Alignment alineacion;

  @override
  Widget build(BuildContext context) => CachedNetworkImage(
    imageUrl: api.url(ruta),
    httpHeaders: api.encabezados,
    // En el navegador, con HttpGet van los encabezados (la sesion); con <img> no.
    imageRenderMethodForWeb: ImageRenderMethodForWeb.HttpGet,
    fit: fit,
    alignment: alineacion,
    fadeInDuration: const Duration(milliseconds: 150),
    placeholder: (_, _) => Container(color: AppColors.soft),
    errorWidget: (_, _, _) => alFallar ?? Container(color: AppColors.soft),
  );
}

/// Una foto entera, con el alto que le toca por su proporcion (como Instagram): nada se
/// recorta. Con un tope de alto para las muy altas y un alto de espera para no saltar.
class FotoEntera extends StatelessWidget {
  const FotoEntera({super.key, required this.api, required this.ruta, this.altoMax = 480, this.altoEspera = 220});
  final Api api;
  final String ruta;
  final double altoMax;
  final double altoEspera;

  @override
  Widget build(BuildContext context) => CachedNetworkImage(
    imageUrl: api.url(ruta),
    httpHeaders: api.encabezados,
    imageRenderMethodForWeb: ImageRenderMethodForWeb.HttpGet,
    fadeInDuration: const Duration(milliseconds: 150),
    imageBuilder: (_, imagen) => Container(
      width: double.infinity,
      color: AppColors.soft,
      constraints: BoxConstraints(maxHeight: altoMax),
      child: Image(image: imagen, fit: BoxFit.contain, width: double.infinity, alignment: Alignment.center),
    ),
    placeholder: (_, _) => Container(height: altoEspera, color: AppColors.soft),
    errorWidget: (_, _, _) => Container(height: altoEspera, color: AppColors.soft, alignment: Alignment.center, child: const Icon(Icons.broken_image_outlined, color: AppColors.faint)),
  );
}

/// Las fotos de un anuncio a pantalla completa (2026-10-20): enteras, en su tamano original,
/// con pellizco para acercar y deslizando entre ellas. "Si son pequenas no las puedo ver".
class VisorFotos extends StatefulWidget {
  const VisorFotos({super.key, required this.api, required this.rutas, this.inicial = 0});
  final Api api;
  final List<String> rutas;
  final int inicial;

  @override
  State<VisorFotos> createState() => _VisorFotosState();
}

class _VisorFotosState extends State<VisorFotos> {
  late final PageController _paginas = PageController(initialPage: widget.inicial);
  late int _actual = widget.inicial;

  @override
  void dispose() {
    _paginas.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: Colors.black,
    body: Stack(
      children: [
        PageView.builder(
          controller: _paginas,
          itemCount: widget.rutas.length,
          onPageChanged: (i) => setState(() => _actual = i),
          itemBuilder: (_, i) => InteractiveViewer(
            minScale: 1,
            maxScale: 6,
            child: Center(
              child: CachedNetworkImage(
                imageUrl: widget.api.url(widget.rutas[i]),
                httpHeaders: widget.api.encabezados,
                imageRenderMethodForWeb: ImageRenderMethodForWeb.HttpGet,
                fit: BoxFit.contain,
                placeholder: (_, _) => const SizedBox(width: 28, height: 28, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white)),
                errorWidget: (_, _, _) => const Icon(Icons.broken_image_outlined, color: Colors.white70, size: 40),
              ),
            ),
          ),
        ),
        SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(6, 4, 14, 0),
            child: Row(
              children: [
                BotonIcono(Icons.close_rounded, etiqueta: 'Cerrar', tam: 26, color: Colors.white, alTocar: () => Navigator.of(context).pop()),
                const Spacer(),
                if (widget.rutas.length > 1)
                  Text('${_actual + 1} de ${widget.rutas.length}', style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: Colors.white)),
              ],
            ),
          ),
        ),
      ],
    ),
  );
}

/// Abre el visor de fotos sobre toda la app.
Future<void> abrirFotos(BuildContext context, {required Api api, required List<String> rutas, int inicial = 0}) =>
    Navigator.of(context, rootNavigator: true).push(MaterialPageRoute<void>(fullscreenDialog: true, builder: (_) => VisorFotos(api: api, rutas: rutas, inicial: inicial)));

// ---------------------------------------------------------------- botones

/// `.btn`: 44 de alto, radio 22; `.btn.p` azul; `mini`: 32 de alto.
class Boton extends StatelessWidget {
  const Boton(
    this.texto, {
    super.key,
    this.alTocar,
    this.primario = false,
    this.mini = false,
    this.alto,
    this.icono,
    this.color,
    this.colorTexto,
    this.ancho,
    this.cargando = false,
  });
  final String texto;
  final VoidCallback? alTocar;
  final bool primario;
  final bool mini;
  final double? alto;
  final Widget? icono;
  final Color? color;
  final Color? colorTexto;
  final double? ancho;
  final bool cargando;

  @override
  Widget build(BuildContext context) {
    final h = alto ?? (mini ? 32 : 44);
    final bg = color ?? (primario ? AppColors.blue : AppColors.soft);
    final fg = colorTexto ?? (primario ? Colors.white : AppColors.ink);
    final activo = alTocar != null && !cargando;
    return Opacity(
      opacity: alTocar == null ? .45 : 1,
      child: SizedBox(
        width: ancho,
        height: h,
        child: Material(
          color: bg,
          borderRadius: BorderRadius.circular(h / 2),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: activo ? alTocar : null,
            child: Padding(
              padding: EdgeInsets.symmetric(horizontal: mini ? 14 : 18),
              child: Row(
                mainAxisSize: ancho == null ? MainAxisSize.min : MainAxisSize.max,
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  if (cargando)
                    SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: fg))
                  else if (icono != null)
                    IconTheme(data: IconThemeData(color: fg, size: 18), child: icono!),
                  if (cargando || icono != null) const SizedBox(width: 8),
                  Flexible(
                    child: Text(
                      texto,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontSize: mini ? 12.5 : 14, fontWeight: FontWeight.w900, color: fg),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// `.ib`: boton de icono de 40x40, radio 12.
class BotonIcono extends StatelessWidget {
  const BotonIcono(this.icono, {super.key, required this.etiqueta, this.alTocar, this.tam = 23, this.color = AppColors.ink, this.punto = false});
  final IconData icono;
  final String etiqueta;
  final VoidCallback? alTocar;
  final double tam;
  final Color color;
  final bool punto;

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: etiqueta,
    child: Tooltip(
      message: etiqueta,
      child: Material(
        color: Colors.transparent,
        borderRadius: BorderRadius.circular(12),
        child: InkWell(
          onTap: alTocar,
          borderRadius: BorderRadius.circular(12),
          child: SizedBox(
            width: 40,
            height: 40,
            child: Stack(
              alignment: Alignment.center,
              children: [
                Icon(icono, size: tam, color: color),
                if (punto)
                  Positioned(
                    top: 8,
                    right: 9,
                    child: Container(
                      width: 9,
                      height: 9,
                      decoration: BoxDecoration(
                        color: AppColors.red,
                        shape: BoxShape.circle,
                        border: Border.all(color: AppColors.surface, width: 2),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    ),
  );
}

/// `.swt`: interruptor de 46x28.
class Interruptor extends StatelessWidget {
  const Interruptor({super.key, required this.valor, this.alCambiar, this.etiqueta});
  final bool valor;
  final ValueChanged<bool>? alCambiar;
  final String? etiqueta;

  @override
  Widget build(BuildContext context) {
    final activo = alCambiar != null;
    return Semantics(
      toggled: valor,
      label: etiqueta,
      child: Opacity(
        opacity: activo ? 1 : .55,
        child: GestureDetector(
          onTap: activo ? () => alCambiar!(!valor) : null,
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 150),
            width: 46,
            height: 28,
            decoration: BoxDecoration(color: valor ? AppColors.blue : const Color(0xFFC9CFDB), borderRadius: BorderRadius.circular(14)),
            child: AnimatedAlign(
              duration: const Duration(milliseconds: 150),
              alignment: valor ? Alignment.centerRight : Alignment.centerLeft,
              child: Container(
                width: 22,
                height: 22,
                margin: const EdgeInsets.all(3),
                decoration: const BoxDecoration(
                  color: Colors.white,
                  shape: BoxShape.circle,
                  boxShadow: [BoxShadow(color: Color(0x26000000), blurRadius: 3, offset: Offset(0, 1))],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// `.segw` / `.regseg`: selector segmentado, fondo #E9EDF4, la opcion activa blanca con sombra.
class Segmentado extends StatelessWidget {
  const Segmentado({super.key, required this.opciones, required this.indice, required this.alElegir, this.alto = 34, this.margin});
  final List<String> opciones;
  final int indice;
  final ValueChanged<int> alElegir;
  final double alto;
  final EdgeInsets? margin;

  @override
  Widget build(BuildContext context) => Container(
    margin: margin,
    padding: const EdgeInsets.all(3),
    decoration: BoxDecoration(color: const Color(0xFFE9EDF4), borderRadius: BorderRadius.circular(12)),
    child: Row(
      children: [
        for (var i = 0; i < opciones.length; i++)
          Expanded(
            child: GestureDetector(
              onTap: () => alElegir(i),
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 180),
                height: alto,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: i == indice ? AppColors.surface : Colors.transparent,
                  borderRadius: BorderRadius.circular(9),
                  boxShadow: i == indice ? const [BoxShadow(color: Color(0x1F14285A), blurRadius: 3, offset: Offset(0, 1))] : null,
                ),
                child: Text(
                  opciones[i],
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: i == indice ? AppColors.ink : AppColors.mute),
                ),
              ),
            ),
          ),
      ],
    ),
  );
}

/// `.chips button`: pildora de 34 con borde; la elegida azul.
class ChipElegible extends StatelessWidget {
  const ChipElegible(this.texto, {super.key, required this.elegida, this.alTocar, this.punto});
  final String texto;
  final bool elegida;
  final VoidCallback? alTocar;
  final Color? punto;

  @override
  Widget build(BuildContext context) => Material(
    color: elegida ? AppColors.blue : AppColors.surface,
    borderRadius: BorderRadius.circular(17),
    child: InkWell(
      onTap: alTocar,
      borderRadius: BorderRadius.circular(17),
      child: Container(
        height: 34,
        padding: const EdgeInsets.symmetric(horizontal: 14),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(17),
          border: Border.all(color: elegida ? AppColors.blue : AppColors.line),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (punto != null) ...[
              Container(width: 8, height: 8, decoration: BoxDecoration(color: punto, shape: BoxShape.circle)),
              const SizedBox(width: 7),
            ],
            Text(texto, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: elegida ? Colors.white : AppColors.ink)),
          ],
        ),
      ),
    ),
  );
}

/// `.fbtn`: filtro de 32 de alto; el elegido en `ink`.
class FiltroPildora extends StatelessWidget {
  const FiltroPildora(this.texto, {super.key, required this.elegido, this.alTocar, this.punto});
  final String texto;
  final bool elegido;
  final VoidCallback? alTocar;
  final Color? punto;

  @override
  Widget build(BuildContext context) => Material(
    color: elegido ? AppColors.ink : AppColors.surface,
    borderRadius: BorderRadius.circular(999),
    child: InkWell(
      onTap: alTocar,
      borderRadius: BorderRadius.circular(999),
      child: Container(
        height: 32,
        padding: const EdgeInsets.symmetric(horizontal: 12),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(999),
          border: Border.all(color: elegido ? AppColors.ink : AppColors.line),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (punto != null) ...[
              Container(width: 8, height: 8, decoration: BoxDecoration(color: punto, shape: BoxShape.circle)),
              const SizedBox(width: 7),
            ],
            Text(texto, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: elegido ? Colors.white : AppColors.ink)),
          ],
        ),
      ),
    ),
  );
}

// ---------------------------------------------------------------- estados

class Cargando extends StatelessWidget {
  const Cargando({super.key, this.alto = 120});
  final double alto;
  @override
  Widget build(BuildContext context) => SizedBox(
    height: alto,
    child: const Center(child: SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.2, color: AppColors.blue))),
  );
}

/// Un bloque gris mientras carga (en lugar de shimmer).
class Esqueleto extends StatelessWidget {
  const Esqueleto({super.key, this.alto = 80, this.radio = 16, this.margin = const EdgeInsets.symmetric(horizontal: 16)});
  final double alto;
  final double radio;
  final EdgeInsets margin;
  @override
  Widget build(BuildContext context) => Container(
    height: alto,
    margin: margin,
    decoration: BoxDecoration(color: AppColors.soft, borderRadius: BorderRadius.circular(radio)),
  );
}

/// `.empty`: texto amable centrado sobre fondo `soft`.
class Vacio extends StatelessWidget {
  const Vacio(this.texto, {super.key, this.margin = const EdgeInsets.symmetric(horizontal: 16, vertical: 10)});
  final String texto;
  final EdgeInsets margin;
  @override
  Widget build(BuildContext context) => Container(
    margin: margin,
    padding: const EdgeInsets.all(18),
    decoration: BoxDecoration(color: AppColors.soft, borderRadius: BorderRadius.circular(14)),
    child: Text(texto, textAlign: TextAlign.center, style: const TextStyle(color: AppColors.mute, fontWeight: FontWeight.w700)),
  );
}

class ErrorConReintento extends StatelessWidget {
  const ErrorConReintento(this.error, {super.key, this.alReintentar});
  final Object error;
  final VoidCallback? alReintentar;
  @override
  Widget build(BuildContext context) => Container(
    margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
    padding: const EdgeInsets.all(14),
    decoration: BoxDecoration(color: const Color(0xFFFDECEC), borderRadius: BorderRadius.circular(14)),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(describirError(error), style: const TextStyle(color: Color(0xFF8E1B1B), fontWeight: FontWeight.w700)),
        if (alReintentar != null) ...[
          const SizedBox(height: 10),
          Align(alignment: Alignment.centerLeft, child: Boton('Reintentar', mini: true, alTocar: alReintentar)),
        ],
      ],
    ),
  );
}

/// `.nvinfo`: recuadro informativo azul claro.
class CajaInfo extends StatelessWidget {
  const CajaInfo(this.texto, {super.key, this.icono = Icons.info_outline_rounded, this.rico});
  final String texto;
  final IconData icono;
  final InlineSpan? rico;
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
    decoration: BoxDecoration(color: AppColors.sky, borderRadius: BorderRadius.circular(14)),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(padding: const EdgeInsets.only(top: 1), child: Icon(icono, size: 18, color: AppColors.blue)),
        const SizedBox(width: 10),
        Expanded(
          child: rico != null
              ? Text.rich(rico!, style: const TextStyle(fontSize: 13.5, height: 1.45, color: AppColors.ink2))
              : Text(texto, style: const TextStyle(fontSize: 13.5, height: 1.45, color: AppColors.ink2)),
        ),
      ],
    ),
  );
}

/// `.nverr`: caja roja con el motivo.
class CajaError extends StatelessWidget {
  const CajaError(this.texto, {super.key});
  final String texto;
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
    decoration: BoxDecoration(color: const Color(0xFFFDECEC), borderRadius: BorderRadius.circular(14)),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Icon(Icons.warning_amber_rounded, size: 18, color: Color(0xFF8E1B1B)),
        const SizedBox(width: 10),
        Expanded(
          child: Text(texto, style: const TextStyle(fontSize: 13.5, height: 1.45, fontWeight: FontWeight.w700, color: Color(0xFF8E1B1B))),
        ),
      ],
    ),
  );
}

/// `.fld`: campo con etiqueta chica arriba.
class Campo extends StatelessWidget {
  const Campo({super.key, required this.etiqueta, required this.child});
  final String etiqueta;
  final Widget child;
  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(etiqueta, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: AppColors.mute)),
      const SizedBox(height: 6),
      child,
    ],
  );
}

/// Entrada de texto con el estilo `.fld input`.
class Entrada extends StatelessWidget {
  const Entrada({
    super.key,
    this.controlador,
    this.hint,
    this.lineas = 1,
    this.teclado,
    this.grande = false,
    this.alCambiar,
    this.formateadores,
    this.oculto = false,
    this.accion,
    this.alEnviar,
    this.autofocus = false,
    this.mayuscula = TextCapitalization.none,
  });
  final TextEditingController? controlador;
  final String? hint;
  final int lineas;
  final TextInputType? teclado;
  final bool grande;
  final ValueChanged<String>? alCambiar;
  final List<TextInputFormatter>? formateadores;
  final bool oculto;
  final TextInputAction? accion;
  final ValueChanged<String>? alEnviar;
  final bool autofocus;
  final TextCapitalization mayuscula;

  @override
  Widget build(BuildContext context) => TextField(
    controller: controlador,
    maxLines: lineas,
    keyboardType: teclado,
    textCapitalization: mayuscula,
    onChanged: alCambiar,
    inputFormatters: formateadores,
    obscureText: oculto,
    textInputAction: accion,
    onSubmitted: alEnviar,
    autofocus: autofocus,
    style: grande
        ? AppText.num(22, FontWeight.w900)
        : const TextStyle(fontSize: 14, fontWeight: FontWeight.w700, fontFamily: AppText.familia),
    decoration: InputDecoration(
      hintText: hint,
      contentPadding: grande ? const EdgeInsets.symmetric(horizontal: 14, vertical: 12) : const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
    ),
  );
}

/// `.hs`: fila horizontal deslizable con padding 16 y separacion 8.
class FilaDeslizable extends StatelessWidget {
  const FilaDeslizable({super.key, required this.children, this.gap = 8, this.padding = const EdgeInsets.symmetric(horizontal: 16), this.alto});
  final List<Widget> children;
  final double gap;
  final EdgeInsets padding;
  final double? alto;

  @override
  Widget build(BuildContext context) {
    final fila = SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      padding: padding,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (var i = 0; i < children.length; i++) ...[if (i > 0) SizedBox(width: gap), children[i]],
        ],
      ),
    );
    return alto == null ? fila : SizedBox(height: alto, child: fila);
  }
}

// ---------------------------------------------------------------- hoja inferior

/// `AppSheet`: hoja inferior de radio 26, agarradera 40x5, titulo 20 w900 y X.
/// Se abre por encima de la barra inferior, dejando 92 px abajo para que la gota siga visible.
Future<T?> mostrarHoja<T>(
  BuildContext context, {
  String? titulo,
  required WidgetBuilder constructor,
  bool desplazable = true,
  double abajo = 92,
  // false: no se cierra tocando afuera, deslizando ni con Atrás (p. ej. una versión obligatoria).
  bool cerrable = true,
}) {
  return showModalBottomSheet<T>(
    context: context,
    isScrollControlled: true,
    useSafeArea: false,
    barrierColor: AppColors.scrim,
    backgroundColor: Colors.transparent,
    isDismissible: cerrable,
    enableDrag: cerrable,
    builder: (ctx) {
      final safe = MediaQuery.paddingOf(ctx).bottom;
      final teclado = MediaQuery.viewInsetsOf(ctx).bottom;
      final hoja = Padding(
        padding: EdgeInsets.fromLTRB(8, 0, 8, teclado > 0 ? teclado : abajo + safe),
        child: ConstrainedBox(
          constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(ctx).height * .92 - abajo),
          child: Material(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(26),
            clipBehavior: Clip.antiAlias,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(18, 8, 18, 22),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 40,
                    height: 5,
                    decoration: BoxDecoration(color: const Color(0xFFD6D9E0), borderRadius: BorderRadius.circular(3)),
                  ),
                  if (titulo != null) ...[
                    const SizedBox(height: 14),
                    Row(
                      children: [
                        Expanded(child: Text(titulo, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900))),
                        if (cerrable) BotonIcono(Icons.close_rounded, etiqueta: 'Cerrar', tam: 22, alTocar: () => Navigator.of(ctx).pop()),
                      ],
                    ),
                  ],
                  const SizedBox(height: 14),
                  Flexible(
                    child: desplazable
                        ? SingleChildScrollView(child: Builder(builder: constructor))
                        : Builder(builder: constructor),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
      return cerrable ? hoja : PopScope(canPop: false, child: hoja);
    },
  );
}

/// `.shh`: cabecera de una hoja que arma su propio titulo (p. ej. con subtitulo).
class CabeceraHoja extends StatelessWidget {
  const CabeceraHoja(this.titulo, {super.key});
  final String titulo;
  @override
  Widget build(BuildContext context) => Row(
    children: [
      Expanded(child: Text(titulo, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900))),
      BotonIcono(Icons.close_rounded, etiqueta: 'Cerrar', tam: 22, alTocar: () => Navigator.of(context).pop()),
    ],
  );
}

// ---------------------------------------------------------------- toast

OverlayEntry? _toast;
Timer? _toastTimer;

/// `AppToast`: fondo `ink`, texto blanco 13 w800, radio 14, 104 px sobre el borde inferior, 2,2 s.
void mostrarToast(BuildContext context, String texto) {
  final overlay = Overlay.maybeOf(context, rootOverlay: true);
  if (overlay == null) return;
  _toastTimer?.cancel();
  _toast?.remove();
  final safe = MediaQuery.paddingOf(context).bottom;
  final entrada = OverlayEntry(
    builder: (_) => Positioned(
      left: 0,
      right: 0,
      bottom: 104 + safe,
      child: IgnorePointer(
        child: Center(
          child: Semantics(
            liveRegion: true,
            child: Material(
              color: AppColors.ink,
              borderRadius: BorderRadius.circular(14),
              elevation: 0,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width - 32),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(14),
                  boxShadow: const [BoxShadow(color: Color(0x4014285A), blurRadius: 24, offset: Offset(0, 8))],
                ),
                child: Text(
                  texto,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w800, fontFamily: AppText.familia),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );
  _toast = entrada;
  overlay.insert(entrada);
  _toastTimer = Timer(const Duration(milliseconds: 2200), () {
    if (_toast == entrada) {
      entrada.remove();
      _toast = null;
    }
  });
}

/// Pregunta con un texto y responde `true` si confirma (p. ej. un motivo).
Future<String?> pedirTexto(
  BuildContext context, {
  required String titulo,
  String? hint,
  String boton = 'Enviar',
  int lineas = 3,
  bool obligatorio = true,
  String? explicacion,
}) {
  final c = TextEditingController();
  return mostrarHoja<String>(
    context,
    titulo: titulo,
    constructor: (ctx) => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (explicacion != null) ...[Text(explicacion, style: AppText.secundario), const SizedBox(height: 12)],
        Entrada(controlador: c, hint: hint, lineas: lineas, autofocus: true),
        const SizedBox(height: 16),
        Boton(
          boton,
          primario: true,
          alto: 50,
          ancho: double.infinity,
          alTocar: () {
            final t = c.text.trim();
            if (obligatorio && t.length < 3) {
              mostrarToast(ctx, 'Escribe al menos unas palabras');
              return;
            }
            Navigator.of(ctx).pop(t);
          },
        ),
      ],
    ),
  );
}
