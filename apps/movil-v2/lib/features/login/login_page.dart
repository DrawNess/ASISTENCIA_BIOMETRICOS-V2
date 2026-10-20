import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme.dart';
import '../../core/data/api.dart';
import '../../core/data/sesion.dart';
import '../../core/widgets/widgets.dart';

/// Inicio de sesion: correo corporativo y contrasena (la misma cuenta de la web).
/// El servidor se puede cambiar para probar (toque largo en el logo).
class LoginPage extends ConsumerStatefulWidget {
  const LoginPage({super.key});
  @override
  ConsumerState<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends ConsumerState<LoginPage> {
  final _email = TextEditingController();
  final _clave = TextEditingController();
  bool _entrando = false;
  String? _error;
  bool _verClave = false;

  @override
  void initState() {
    super.initState();
    // El ultimo correo con el que se entro, para escribir solo la contrasena.
    ultimoEmail().then((e) {
      if (e != null && mounted && _email.text.isEmpty) setState(() => _email.text = e);
    });
  }

  Future<void> _entrar() async {
    if (_email.text.trim().isEmpty || _clave.text.isEmpty) {
      setState(() => _error = 'Escribe tu correo y tu contraseña.');
      return;
    }
    setState(() {
      _entrando = true;
      _error = null;
    });
    try {
      await ref.read(sesionProvider.notifier).entrar(_email.text, _clave.text);
    } catch (e) {
      if (mounted) setState(() => _error = describirError(e, 'No se pudo entrar. Intenta de nuevo.'));
    } finally {
      if (mounted) setState(() => _entrando = false);
    }
  }

  Future<void> _cambiarServidor() async {
    final c = TextEditingController(text: ref.read(sesionProvider).servidor);
    final v = await mostrarHoja<String>(
      context,
      titulo: 'Servidor',
      abajo: 24,
      constructor: (ctx) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Solo para pruebas. El de siempre es $servidorPorDefecto', style: AppText.secundario),
          const SizedBox(height: 12),
          Entrada(controlador: c, hint: 'https://...', teclado: TextInputType.url),
          const SizedBox(height: 16),
          Boton('Guardar', primario: true, alto: 50, ancho: double.infinity, alTocar: () => Navigator.of(ctx).pop(c.text)),
        ],
      ),
    );
    if (v != null && v.trim().isNotEmpty) await ref.read(sesionProvider.notifier).cambiarServidor(v);
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(sesionProvider);
    return Scaffold(
      backgroundColor: AppColors.surface,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(24, 32, 24, 32),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  GestureDetector(
                    onLongPress: _cambiarServidor,
                    // El logo de la marca (GX + GEMMATEX, 2026-10-20); el horizontal con eslogan queda en la barra
                    child: Image.asset('assets/img/logo_gx.png', height: 120, fit: BoxFit.contain),
                  ),
                  const SizedBox(height: 28),
                  const Text('Gemmatex Asistencia', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w900)),
                  const SizedBox(height: 6),
                  Text('Entra con tu correo de la empresa.', style: AppText.secundario.copyWith(fontSize: 14)),
                  const SizedBox(height: 26),
                  Campo(
                    etiqueta: 'Correo',
                    child: Entrada(controlador: _email, hint: 'nombre@gemmatex.com', teclado: TextInputType.emailAddress, accion: TextInputAction.next),
                  ),
                  const SizedBox(height: 14),
                  Campo(
                    etiqueta: 'Contraseña',
                    child: Stack(
                      alignment: Alignment.centerRight,
                      children: [
                        Entrada(controlador: _clave, hint: '••••••••', oculto: !_verClave, accion: TextInputAction.go, alEnviar: (_) => _entrar()),
                        IconButton(
                          tooltip: _verClave ? 'Ocultar' : 'Mostrar',
                          onPressed: () => setState(() => _verClave = !_verClave),
                          icon: Icon(_verClave ? Icons.visibility_off_outlined : Icons.visibility_outlined, size: 20, color: AppColors.mute),
                        ),
                      ],
                    ),
                  ),
                  if (_error != null) ...[const SizedBox(height: 14), CajaError(_error!)],
                  const SizedBox(height: 22),
                  Boton('Entrar', primario: true, alto: 50, ancho: double.infinity, cargando: _entrando, alTocar: _entrando ? null : _entrar),
                  const SizedBox(height: 18),
                  Text(
                    s.servidor == servidorPorDefecto ? 'Si olvidaste tu contraseña, pídela a Sistemas.' : 'Servidor de pruebas: ${s.servidor}',
                    textAlign: TextAlign.center,
                    style: AppText.pie,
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
