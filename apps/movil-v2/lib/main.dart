import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/date_symbol_data_local.dart';

import 'app/router.dart';
import 'app/theme.dart';
import 'core/preferencias.dart';
import 'core/push.dart';
import 'features/bienvenida/bienvenida.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await iniciarFirebase();
  await initializeDateFormatting('es');
  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(
      statusBarColor: Colors.transparent,
      statusBarIconBrightness: Brightness.dark,
      systemNavigationBarColor: AppColors.blue,
      systemNavigationBarIconBrightness: Brightness.light,
    ),
  );
  runApp(const ProviderScope(child: GemmatexApp()));
}

class GemmatexApp extends ConsumerWidget {
  const GemmatexApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final router = ref.watch(routerProvider);
    final prefs = ref.watch(preferenciasProvider);
    return MaterialApp.router(
      title: 'Gemmatex Asistencia',
      debugShowCheckedModeBanner: false,
      theme: temaGemmatex(),
      routerConfig: router,
      locale: const Locale('es', 'BO'),
      supportedLocales: const [Locale('es', 'BO'), Locale('es')],
      localizationsDelegates: const [
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      builder: (context, child) {
        // El tamano de letra de Configuracion, sobre el del sistema.
        final mq = MediaQuery.of(context);
        return MediaQuery(
          data: mq.copyWith(textScaler: TextScaler.linear(mq.textScaler.scale(1) * prefs.escalaLetra)),
          // Huella al abrir y el saludo del dia, antes de la app (7.0a y 7.0).
          child: PuertaDeEntrada(child: child ?? const SizedBox.shrink()),
        );
      },
    );
  }
}
