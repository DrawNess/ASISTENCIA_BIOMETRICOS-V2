import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'app/rutas.dart';
import 'app/tema.dart';

void main() {
  // Sin reintentos automaticos: un 401 o un 403 no se repite solo.
  runApp(ProviderScope(retry: (_, _) => null, child: const AppAsistencia()));
}

class AppAsistencia extends ConsumerWidget {
  const AppAsistencia({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return MaterialApp.router(
      title: 'Gemmatex Asistencia',
      debugShowCheckedModeBanner: false,
      theme: temaGemmatex(),
      routerConfig: ref.watch(rutasProvider),
      locale: const Locale('es'),
      supportedLocales: const [Locale('es'), Locale('en')],
      localizationsDelegates: const [
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
    );
  }
}
