import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/theme.dart';
import '../../core/data/api.dart';
import '../../core/data/sesion.dart';
import '../../core/widgets/widgets.dart';

/// Primer ingreso con la clave inicial que dio el admin (ADR-093): antes de
/// todo, la persona elige una clave suya. El router manda aquí mientras
/// `usuario.debeCambiarClave` sea verdadero; no hay forma de saltarla salvo salir.
class CambiarClavePage extends ConsumerStatefulWidget {
  const CambiarClavePage({super.key});
  @override
  ConsumerState<CambiarClavePage> createState() => _CambiarClavePageState();
}

class _CambiarClavePageState extends ConsumerState<CambiarClavePage> {
  final _actual = TextEditingController();
  final _nueva = TextEditingController();
  final _repetida = TextEditingController();
  bool _ver = false;
  bool _enviando = false;
  String? _error;

  @override
  void dispose() {
    _actual.dispose();
    _nueva.dispose();
    _repetida.dispose();
    super.dispose();
  }

  Future<void> _cambiar() async {
    final actual = _actual.text;
    final nueva = _nueva.text;
    if (actual.isEmpty) return setState(() => _error = 'Escribe la clave inicial con la que entraste.');
    if (nueva.length < 8) return setState(() => _error = 'La clave nueva necesita al menos 8 caracteres.');
    if (nueva == actual) return setState(() => _error = 'La clave nueva tiene que ser distinta de la inicial.');
    if (nueva != _repetida.text) return setState(() => _error = 'Las dos claves nuevas no coinciden.');
    setState(() {
      _enviando = true;
      _error = null;
    });
    try {
      await ref.read(apiProvider).post('/auth/cambiar-password', {'actual': actual, 'nueva': nueva});
      await ref.read(sesionProvider.notifier).claveCambiada();
      if (!mounted) return;
      mostrarToast(context, 'Listo, ya tienes tu clave.');
      context.go('/inicio');
    } catch (e) {
      if (mounted) setState(() => _error = describirError(e, 'No se pudo cambiar la clave. Intenta de nuevo.'));
    } finally {
      if (mounted) setState(() => _enviando = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final u = ref.watch(usuarioProvider);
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
                  Image.asset('assets/img/logo_gx.png', height: 96, fit: BoxFit.contain),
                  const SizedBox(height: 24),
                  Text('Hola, ${u?.primerNombre ?? ''}'.trim(), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900)),
                  const SizedBox(height: 6),
                  Text(
                    'Entraste con la clave inicial que te dio Sistemas. Antes de seguir, elige una clave tuya: solo tú la sabes y sirve para la app y la web.',
                    style: AppText.secundario.copyWith(fontSize: 14, height: 1.45),
                  ),
                  const SizedBox(height: 24),
                  Campo(
                    etiqueta: 'Clave inicial (la que te mandaron)',
                    child: Entrada(controlador: _actual, oculto: !_ver, autofocus: true, accion: TextInputAction.next),
                  ),
                  const SizedBox(height: 14),
                  Campo(
                    etiqueta: 'Clave nueva (8 o más)',
                    child: Stack(
                      alignment: Alignment.centerRight,
                      children: [
                        Entrada(controlador: _nueva, oculto: !_ver, accion: TextInputAction.next),
                        IconButton(
                          tooltip: _ver ? 'Ocultar' : 'Mostrar',
                          onPressed: () => setState(() => _ver = !_ver),
                          icon: Icon(_ver ? Icons.visibility_off_outlined : Icons.visibility_outlined, size: 20, color: AppColors.mute),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 14),
                  Campo(
                    etiqueta: 'Repite la clave nueva',
                    child: Entrada(controlador: _repetida, oculto: !_ver, accion: TextInputAction.go, alEnviar: (_) => _cambiar()),
                  ),
                  if (_error != null) ...[const SizedBox(height: 14), CajaError(_error!)],
                  const SizedBox(height: 22),
                  Boton('Guardar mi clave', primario: true, alto: 50, ancho: double.infinity, cargando: _enviando, alTocar: _enviando ? null : _cambiar),
                  const SizedBox(height: 18),
                  Center(
                    child: TextButton(
                      onPressed: _enviando ? null : () => ref.read(sesionProvider.notifier).salir(),
                      child: const Text('Salir y entrar después', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: AppColors.mute)),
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
