import 'package:flutter/material.dart';

/// Los fondos de la marca para "Texto con fondo" (ADR-078), iguales a
/// `FONDOS_ANUNCIO` de libs/shared: nombre → colores del degradado.
const fondosAnuncio = <String, ({String nombre, List<Color> colores})>{
  'azul': (nombre: 'Azul', colores: [Color(0xFF0B4DB5), Color(0xFF2F6FDB)]),
  'mar': (nombre: 'Azul y verde', colores: [Color(0xFF0B4DB5), Color(0xFF1D8A9C), Color(0xFF3FA34D)]),
  'verde': (nombre: 'Verde', colores: [Color(0xFF2E8B3E), Color(0xFF3FA34D)]),
  'noche': (nombre: 'Noche', colores: [Color(0xFF101A2E), Color(0xFF14285A)]),
  'morado': (nombre: 'Morado', colores: [Color(0xFF4A3796), Color(0xFF6A4FC9)]),
  'calido': (nombre: 'Cálido', colores: [Color(0xFFE08A12), Color(0xFFE5252A)]),
};

/// Colores propios para elegir en el celular (sin selector del sistema).
const coloresPropios = ['#0b4db5', '#101a2e', '#3fa34d', '#4a3796', '#e08a12', '#e5252a', '#1d8a9c', '#f6f9ff'];
const coloresTexto = ['#ffffff', '#101a2e', '#0b4db5', '#ffe08a'];

/// '#rrggbb' → Color; null si no es un color.
Color? colorDeHex(String? hex) {
  if (hex == null || !RegExp(r'^#[0-9a-fA-F]{6}$').hasMatch(hex)) return null;
  return Color(int.parse('FF${hex.substring(1)}', radix: 16));
}

/// El fondo como decoracion: el degradado de la marca por nombre, o el color.
BoxDecoration decoracionFondo(String fondo, {BorderRadius? radio}) {
  final marca = fondosAnuncio[fondo];
  if (marca != null) {
    return BoxDecoration(borderRadius: radio, gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: marca.colores));
  }
  return BoxDecoration(borderRadius: radio, color: colorDeHex(fondo) ?? const Color(0xFF0B4DB5));
}

/// "Texto con fondo" (ADR-078): el mensaje centrado y grande sobre el color;
/// cuanto mas largo, mas chica la letra. La misma pieza en el muro, el tablon
/// del Inicio y la vista previa al publicar.
class TextoFondo extends StatelessWidget {
  const TextoFondo({super.key, required this.texto, required this.fondo, this.colorTexto, this.compacto = false});
  final String texto;
  final String fondo;
  final String? colorTexto;
  /// Dentro de un marco que ya tiene su tamaño (el tablon del Inicio).
  final bool compacto;

  @override
  Widget build(BuildContext context) {
    final n = texto.length;
    final tam = compacto ? (n <= 70 ? 20.0 : n <= 150 ? 16.0 : 13.5) : (n <= 70 ? 26.0 : n <= 150 ? 20.0 : 16.0);
    final cuerpo = Container(
      alignment: Alignment.center,
      padding: EdgeInsets.symmetric(horizontal: compacto ? 16 : 24, vertical: compacto ? 12 : 20),
      decoration: decoracionFondo(fondo, radio: compacto ? null : BorderRadius.circular(16)),
      child: Text(
        texto,
        textAlign: TextAlign.center,
        maxLines: compacto ? 6 : 9,
        overflow: TextOverflow.ellipsis,
        style: TextStyle(
          fontSize: tam,
          fontWeight: n > 150 ? FontWeight.w800 : FontWeight.w900,
          height: 1.25,
          letterSpacing: -.2,
          color: colorDeHex(colorTexto) ?? Colors.white,
          shadows: const [Shadow(color: Color(0x1F000000), blurRadius: 2, offset: Offset(0, 1))],
        ),
      ),
    );
    return compacto ? cuerpo : AspectRatio(aspectRatio: 16 / 9, child: cuerpo);
  }
}

/// Lo mismo que `partesTexto` de la web (formato-anuncio.ts): el primer renglon
/// corto es el lead; sin saltos y hasta 140 letras, va centrado y grande.
({String? lead, String resto, bool corto}) partesTexto(String cuerpo) {
  final limpio = cuerpo.trim();
  final salto = limpio.indexOf('\n');
  if (salto == -1) {
    final corto = limpio.length <= 140;
    return corto ? (lead: limpio, resto: '', corto: true) : (lead: null, resto: limpio, corto: false);
  }
  final primera = limpio.substring(0, salto).trim();
  final resto = limpio.substring(salto + 1).trim();
  return primera.length <= 90 ? (lead: primera, resto: resto, corto: false) : (lead: null, resto: limpio, corto: false);
}

/// Solo texto en el tablon del Inicio, como en la web (2026-10-20): el mismo
/// marco de las fotos con un fondo suave de la marca y una comilla grande;
/// corto va centrado y grande, largo arranca arriba y se desvanece abajo.
class MarcoTexto extends StatelessWidget {
  const MarcoTexto({super.key, required this.texto});
  final String texto;

  static const _fondoFinal = Color(0xFFFBFCFF);

  @override
  Widget build(BuildContext context) {
    final p = partesTexto(texto);
    final cuerpo = Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: p.corto ? CrossAxisAlignment.center : CrossAxisAlignment.start,
      children: [
        if (p.lead != null)
          Text(
            p.lead!,
            textAlign: p.corto ? TextAlign.center : TextAlign.start,
            maxLines: p.corto ? 5 : 3,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(fontSize: p.corto ? 21 : 17, fontWeight: FontWeight.w700, height: 1.3, color: const Color(0xFF00123C)),
          ),
        if (p.lead != null && p.resto.isNotEmpty) const SizedBox(height: 8),
        if (p.resto.isNotEmpty)
          Text(p.resto, maxLines: 8, overflow: TextOverflow.clip, style: const TextStyle(fontSize: 14, height: 1.5, color: Color(0xFF25262B))),
      ],
    );
    return AspectRatio(
      aspectRatio: 508 / 290,
      child: Container(
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: const Color(0xFFDBE6FB)),
          gradient: const LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [Color(0xFFE6EFFF), Color(0xFFF3F7FF), _fondoFinal],
            stops: [0, .55, 1],
          ),
        ),
        child: Stack(
          fit: StackFit.expand,
          children: [
            // La comilla grande, apenas visible, como en la web
            Positioned(
              left: 10,
              top: -18,
              child: Text(
                '“',
                style: TextStyle(fontFamily: 'serif', fontSize: 96, fontWeight: FontWeight.w700, height: 1, color: AppColorsTexto.azul.withValues(alpha: .1)),
              ),
            ),
            Padding(
              padding: EdgeInsets.fromLTRB(p.corto ? 26 : 20, 18, p.corto ? 26 : 20, 16),
              child: Align(alignment: p.corto ? Alignment.center : Alignment.topLeft, child: cuerpo),
            ),
            if (!p.corto)
              // Lo largo se desvanece abajo: se termina de leer al tocar
              Positioned(
                left: 0,
                right: 0,
                bottom: 0,
                height: 48,
                child: IgnorePointer(
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [_fondoFinal.withValues(alpha: 0), _fondoFinal], stops: const [0, .85]),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// El azul de la marca para la comilla (sin depender del tema).
abstract final class AppColorsTexto {
  static const azul = Color(0xFF0B4DB5);
}
