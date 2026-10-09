import 'package:flutter/material.dart';

/// Los colores de la maqueta de la app (maqueta-app-celular.html, 2026-10-09).
class Gx {
  static const primario = Color(0xFF0B4DB5);
  static const primarioOscuro = Color(0xFF003A8A);
  static const tinta = Color(0xFF1F2330);
  static const navy = tinta;
  static const texto2 = Color(0xFF44506B);
  static const apagado = Color(0xFF7A7C85);
  static const tenue = Color(0xFF9A9CA5);
  static const fondo = Color(0xFFF4F6FA);
  static const superficie = Colors.white;
  static const linea = Color(0xFFEEF0F4);
  static const borde = Color(0xFFDCE4F2);
  static const activo = Color(0xFFEDF3FF);
  static const azulSuave = Color(0xFFE3EDFF);
  static const boton = Color(0xFFEDF1F8);
  static const corazon = Color(0xFFE5484D);
  static const peligro = Color(0xFFB3261E);
  static const peligroFondo = Color(0xFFFDE2E2);
  static const aviso = Color(0xFF8A3B00);
  static const avisoFondo = Color(0xFFFFE3CC);
  static const naranjaFondo = Color(0xFFFFEFE0);
  static const naranja = Color(0xFFC2560B);
  static const exito = Color(0xFF1F5E24);
  static const exitoFondo = Color(0xFFDDF3DD);
  static const verde = Color(0xFF2E7D32);
  static const lila = Color(0xFF6A4FC9);
  static const lilaFondo = Color(0xFFECE5FF);
  static const amarillo = Color(0xFFF5C842);
  static const amarilloFondo = Color(0xFFFFF1BF);
  static const cafe = Color(0xFFA34A00);
  static const libre = Color(0xFFFFF4D1);

  /// El anillo de una historia sin ver (amarillo, naranja y azul).
  static const anillo = LinearGradient(
    begin: Alignment.bottomLeft,
    end: Alignment.topRight,
    colors: [amarillo, Color(0xFFE8871E), Color(0xFF5C8FE6), primario],
    stops: [0, 0.4, 0.75, 1],
  );
  static const anilloVisto = Color(0xFFD6D9E0);
}

const fuente = 'NunitoSans';

ThemeData temaGemmatex() {
  final base = ColorScheme.fromSeed(
    seedColor: Gx.primario,
    primary: Gx.primario,
    surface: Gx.superficie,
    error: Gx.peligro,
  );
  const texto = TextStyle(fontFamily: fuente, color: Gx.tinta);
  return ThemeData(
    useMaterial3: true,
    fontFamily: fuente,
    colorScheme: base,
    scaffoldBackgroundColor: Gx.superficie,
    textTheme: Typography.blackMountainView.apply(fontFamily: fuente, bodyColor: Gx.tinta, displayColor: Gx.tinta),
    appBarTheme: AppBarTheme(
      backgroundColor: Gx.superficie,
      foregroundColor: Gx.tinta,
      elevation: 0,
      scrolledUnderElevation: 0.5,
      centerTitle: false,
      titleTextStyle: texto.copyWith(fontSize: 19, fontWeight: FontWeight.w800),
    ),
    cardTheme: CardThemeData(
      color: Gx.superficie,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: const BorderSide(color: Gx.linea),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: const Color(0xFFF7F8FB),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: Gx.borde),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: Gx.borde),
      ),
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size(64, 48),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        textStyle: texto.copyWith(fontWeight: FontWeight.w800, fontSize: 15),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size(64, 48),
        foregroundColor: Gx.tinta,
        side: const BorderSide(color: Gx.borde),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        textStyle: texto.copyWith(fontWeight: FontWeight.w800, fontSize: 14.5),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(textStyle: texto.copyWith(fontWeight: FontWeight.w800)),
    ),
    chipTheme: const ChipThemeData(side: BorderSide(color: Gx.borde)),
    dividerTheme: const DividerThemeData(color: Gx.linea, space: 1, thickness: 1),
    bottomSheetTheme: const BottomSheetThemeData(backgroundColor: Gx.superficie, surfaceTintColor: Colors.transparent),
    dialogTheme: const DialogThemeData(backgroundColor: Gx.superficie, surfaceTintColor: Colors.transparent),
  );
}
