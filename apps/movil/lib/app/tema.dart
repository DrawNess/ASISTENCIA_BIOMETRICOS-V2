import 'package:flutter/material.dart';

/// Los colores de la web (apps/web/src/styles.css, tokens gx).
class Gx {
  static const primario = Color(0xFF0149B2);
  static const primarioOscuro = Color(0xFF003A8A);
  static const navy = Color(0xFF00123C);
  static const tinta = Color(0xFF233451);
  static const apagado = Color(0xFF57606A);
  static const fondo = Color(0xFFF6F8FA);
  static const superficie = Colors.white;
  static const borde = Color(0xFFD8DEE4);
  static const activo = Color(0xFFEEF6FF);
  static const peligro = Color(0xFFD10000);
  static const peligroFondo = Color(0xFFFFF1F1);
  static const aviso = Color(0xFF8A5A00);
  static const avisoFondo = Color(0xFFFFF7E0);
  static const exito = Color(0xFF0F8A3C);
  static const exitoFondo = Color(0xFFDDF4E4);
}

ThemeData temaGemmatex() {
  final base = ColorScheme.fromSeed(
    seedColor: Gx.primario,
    primary: Gx.primario,
    surface: Gx.superficie,
    error: Gx.peligro,
  );
  return ThemeData(
    useMaterial3: true,
    colorScheme: base,
    scaffoldBackgroundColor: Gx.fondo,
    appBarTheme: const AppBarTheme(
      backgroundColor: Gx.superficie,
      foregroundColor: Gx.navy,
      elevation: 0,
      scrolledUnderElevation: 1,
      centerTitle: false,
      titleTextStyle: TextStyle(color: Gx.navy, fontSize: 19, fontWeight: FontWeight.w700),
    ),
    cardTheme: CardThemeData(
      color: Gx.superficie,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: const BorderSide(color: Color(0xFFE1E7F0)),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Gx.superficie,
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
        textStyle: const TextStyle(fontWeight: FontWeight.w600, fontSize: 15),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size(64, 48),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: Gx.superficie,
      indicatorColor: Gx.activo,
      labelTextStyle: WidgetStateProperty.resolveWith(
        (s) =>
            TextStyle(fontSize: 12, fontWeight: s.contains(WidgetState.selected) ? FontWeight.w700 : FontWeight.w500),
      ),
    ),
    chipTheme: const ChipThemeData(side: BorderSide(color: Gx.borde)),
    dividerTheme: const DividerThemeData(color: Color(0xFFE1E7F0), space: 1),
  );
}
