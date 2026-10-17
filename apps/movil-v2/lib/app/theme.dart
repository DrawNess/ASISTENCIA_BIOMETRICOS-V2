import 'package:flutter/material.dart';

/// Los colores exactos del prototipo (`:root` de prototipo_gemmatex_asistencia.html).
class AppColors {
  AppColors._();

  static const page = Color(0xFFEEF1F7);
  static const surface = Color(0xFFFFFFFF);
  static const soft = Color(0xFFF6F8FC);
  static const line = Color(0xFFE8EBF2);
  static const ink = Color(0xFF1F2330);
  static const ink2 = Color(0xFF44506B);
  static const mute = Color(0xFF7A7C85);
  static const faint = Color(0xFF9A9CA5);
  static const blue = Color(0xFF0B4DB5);
  static const blueD = Color(0xFF083A8A);
  static const blueBg = Color(0xFFE3EDFF);
  static const sky = Color(0xFFEDF3FF);
  static const yel = Color(0xFFF5C842);
  static const yelBg = Color(0xFFFFF1BF);
  static const yelInk = Color(0xFF7A5600);
  static const ora = Color(0xFFE8871E);
  static const oraBg = Color(0xFFFFE3CC);
  static const oraInk = Color(0xFF8A3B00);
  static const oraSoft = Color(0xFFFFEFE0);
  static const grn = Color(0xFF2E9D4F);
  static const grnBg = Color(0xFFDDF3DD);
  static const grnInk = Color(0xFF1F5E24);
  static const pur = Color(0xFF6A4FC9);
  static const purBg = Color(0xFFECE5FF);
  static const purInk = Color(0xFF4A3796);
  static const pnk = Color(0xFFC2185B);
  static const pnkBg = Color(0xFFFCE4EE);
  static const red = Color(0xFFE5484D);
  static const scrim = Color(0x661C2848);

  /// Gris de los chips neutros (`.c-gry`).
  static const gryBg = Color(0xFFECEDF1);
  static const gryInk = Color(0xFF55586A);

  /// Los calendarios de la agenda: color y fondo.
  static const calTarea = Color(0xFFC2560B);
  static const calAusencia = Color(0xFFB08600);
  static const calFeriado = Color(0xFF6E6D73);
  static const calFeriadoBg = Color(0xFFEFEFF2);

  /// Los pasteles de los avatares (`AV` del prototipo): fondo y tinta.
  static const avatares = <String, (Color, Color)>{
    'blu': (blueBg, blue),
    'ora': (Color(0xFFFFE8D4), Color(0xFFA34A00)),
    'grn': (grnBg, grnInk),
    'pur': (purBg, pur),
    'yel': (yelBg, yelInk),
    'pnk': (pnkBg, pnk),
  };

  /// Un pastel fijo por persona, a partir de su nombre.
  static (Color, Color) pastelDe(String semilla) {
    const claves = ['blu', 'ora', 'grn', 'pur', 'yel', 'pnk'];
    var h = 0;
    for (final c in semilla.codeUnits) {
      h = (h * 31 + c) & 0x7fffffff;
    }
    return avatares[claves[h % claves.length]]!;
  }

  /// Un color fuerte por persona (celebraciones), como los del prototipo.
  static Color fuerteDe(String semilla) {
    const lista = [blue, Color(0xFF1FA897), Color(0xFF2B9FD9), calTarea, pur, pnk, grn];
    var h = 0;
    for (final c in semilla.codeUnits) {
      h = (h * 33 + c) & 0x7fffffff;
    }
    return lista[h % lista.length];
  }
}

/// Las curvas del prototipo.
class AppCurves {
  AppCurves._();
  static const spring = Cubic(.34, 1.45, .55, 1);
  static const ease = Cubic(.4, 0, .2, 1);
}

/// Estilos de texto del prototipo (seccion 4.2). Todo en Nunito Sans; los numeros con cifras tabulares.
class AppText {
  AppText._();

  static const familia = 'NunitoSans';
  static const tabular = [FontFeature.tabularFigures()];

  static TextStyle _s(double size, FontWeight w, {Color color = AppColors.ink, double? height, double? spacing}) =>
      TextStyle(fontFamily: familia, fontSize: size, fontWeight: w, color: color, height: height, letterSpacing: spacing);

  /// Titulo de pantalla: 21, w900.
  static final pantalla = _s(21, FontWeight.w900);

  /// Titulo de seccion (azul): 17, w900.
  static final seccion = _s(17, FontWeight.w900, color: AppColors.blue);

  /// Titulo de tarjeta: 14.5, w900.
  static final tarjeta = _s(14.5, FontWeight.w900);

  static final cuerpo = _s(14, FontWeight.w400, height: 1.45);
  static final cuerpoFuerte = _s(14, FontWeight.w700);
  static final cuerpoNegro = _s(14, FontWeight.w800);

  /// Secundario: 12.5, w700, mute.
  static final secundario = _s(12.5, FontWeight.w700, color: AppColors.mute);
  static final secundarioChico = _s(12, FontWeight.w700, color: AppColors.mute);
  static final pie = _s(11.5, FontWeight.w700, color: AppColors.mute);

  /// Etiqueta en mayusculas: 11, w800, 0.07em.
  static final etiqueta = _s(11, FontWeight.w800, color: AppColors.mute, spacing: 0.77);

  static final chip = _s(12, FontWeight.w800);
  static final chipChico = _s(11, FontWeight.w800);

  /// Numeros con cifras tabulares.
  static TextStyle num(double size, FontWeight w, {Color color = AppColors.ink, double? height, double? spacing}) =>
      _s(size, w, color: color, height: height, spacing: spacing).copyWith(fontFeatures: tabular);
}

ThemeData temaGemmatex() {
  final base = ThemeData(
    useMaterial3: true,
    colorScheme: ColorScheme.fromSeed(
      seedColor: AppColors.blue,
      primary: AppColors.blue,
      surface: AppColors.surface,
      error: AppColors.red,
    ),
    scaffoldBackgroundColor: AppColors.surface,
    fontFamily: AppText.familia,
    // Ondas al tocar (seccion 10): una onda azul al 14 % desde el punto tocado.
    splashFactory: InkRipple.splashFactory,
    splashColor: AppColors.blue.withValues(alpha: .14),
  );
  return base.copyWith(
    textTheme: base.textTheme.apply(bodyColor: AppColors.ink, displayColor: AppColors.ink, fontFamily: AppText.familia),
    appBarTheme: const AppBarTheme(
      backgroundColor: AppColors.surface,
      foregroundColor: AppColors.ink,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      titleTextStyle: TextStyle(fontFamily: AppText.familia, fontSize: 21, fontWeight: FontWeight.w900, color: AppColors.ink),
    ),
    dividerTheme: const DividerThemeData(color: AppColors.line, thickness: 1, space: 1),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: AppColors.surface,
      contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: AppColors.line)),
      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: AppColors.line)),
      focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: AppColors.blue)),
      hintStyle: const TextStyle(color: AppColors.faint, fontWeight: FontWeight.w600),
      labelStyle: const TextStyle(color: AppColors.mute, fontWeight: FontWeight.w800, fontSize: 12),
    ),
    switchTheme: SwitchThemeData(
      thumbColor: const WidgetStatePropertyAll(Colors.white),
      trackColor: WidgetStateProperty.resolveWith(
        (s) => s.contains(WidgetState.selected) ? AppColors.blue : const Color(0xFFC9CFDB),
      ),
      trackOutlineColor: const WidgetStatePropertyAll(Colors.transparent),
    ),
    snackBarTheme: const SnackBarThemeData(behavior: SnackBarBehavior.floating),
    bottomSheetTheme: const BottomSheetThemeData(backgroundColor: Colors.transparent, surfaceTintColor: Colors.transparent),
  );
}
