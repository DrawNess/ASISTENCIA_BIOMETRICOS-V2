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
