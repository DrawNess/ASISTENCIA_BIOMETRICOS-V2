import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/date_symbol_data_local.dart';

import 'package:local_auth/local_auth.dart';

import 'app/router.dart';
import 'app/theme.dart';
import 'core/data/sesion.dart';
import 'core/preferencias.dart';
import 'core/widgets/widgets.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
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
          child: CandadoHuella(child: child ?? const SizedBox.shrink()),
        );
      },
    );
  }
}

/// "Ingresar con huella o rostro": con la preferencia prendida y una sesion
/// abierta, la app pide la huella una vez al abrirse. Si el celular no puede,
/// deja pasar.
class CandadoHuella extends ConsumerStatefulWidget {
  const CandadoHuella({super.key, required this.child});
  final Widget child;
  @override
  ConsumerState<CandadoHuella> createState() => _CandadoHuellaState();
}

class _CandadoHuellaState extends ConsumerState<CandadoHuella> {
  bool? _abierto;
  bool _pidiendo = false;

  Future<void> _pedir() async {
    if (_pidiendo) return;
    _pidiendo = true;
    try {
      final auth = LocalAuthentication();
      if (!await auth.isDeviceSupported()) {
        setState(() => _abierto = true);
        return;
      }
      final ok = await auth.authenticate(localizedReason: 'Desbloquea Gemmatex Asistencia');
      if (mounted) setState(() => _abierto = ok);
    } catch (_) {
      if (mounted) setState(() => _abierto = true);
    } finally {
      _pidiendo = false;
    }
  }

  @override
  Widget build(BuildContext context) {
    final prefs = ref.watch(preferenciasProvider);
    final sesion = ref.watch(sesionProvider);
    final hace = prefs.cargadas && prefs.huellaAlEntrar && sesion.conectado && !sesion.iniciando;
    if (!hace || _abierto == true) return widget.child;
    if (_abierto == null) WidgetsBinding.instance.addPostFrameCallback((_) => _pedir());
    return Material(
      color: AppColors.surface,
      child: SafeArea(
        child: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Image.asset('assets/img/logo_gemmatex.png', height: 48, fit: BoxFit.contain),
              const SizedBox(height: 28),
              const Icon(Icons.fingerprint_rounded, size: 56, color: AppColors.blue),
              const SizedBox(height: 12),
              const Text('Confirma que eres tú', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w900)),
              const SizedBox(height: 18),
              Boton('Desbloquear', primario: true, alTocar: _pedir),
            ],
          ),
        ),
      ),
    );
  }
}
