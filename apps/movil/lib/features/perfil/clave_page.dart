import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';

/// Cambiar la contraseña (la misma de la web). Cierra las otras sesiones.
class ClavePage extends ConsumerStatefulWidget {
  const ClavePage({super.key});
  @override
  ConsumerState<ClavePage> createState() => _ClavePageState();
}

class _ClavePageState extends ConsumerState<ClavePage> {
  final _actual = TextEditingController();
  final _nueva = TextEditingController();
  final _otra = TextEditingController();
  bool _enviando = false;
  String? _error;

  Future<void> _guardar() async {
    if (_nueva.text.length < 8) return setState(() => _error = 'La contraseña nueva necesita al menos 8 caracteres.');
    if (_nueva.text != _otra.text) return setState(() => _error = 'Las dos contraseñas nuevas no coinciden.');
    setState(() {
      _enviando = true;
      _error = null;
    });
    try {
      await ref.read(apiProvider).post('/auth/cambiar-password', {'actual': _actual.text, 'nueva': _nueva.text});
      if (mounted) {
        avisar(context, 'Contraseña cambiada. Las otras sesiones se cerraron.');
        context.pop();
      }
    } catch (e) {
      if (mounted) setState(() => _error = describirError(e));
    } finally {
      if (mounted) setState(() => _enviando = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Cambiar la contraseña')),
    body: ListView(
      padding: const EdgeInsets.all(16),
      children: [
        const Aviso(
          'Es la misma contraseña de la web. Al cambiarla se cierran tus otras sesiones (la web y otros celulares).',
        ),
        const SizedBox(height: 16),
        TextField(
          controller: _actual,
          obscureText: true,
          decoration: const InputDecoration(labelText: 'Contraseña actual'),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _nueva,
          obscureText: true,
          decoration: const InputDecoration(labelText: 'Contraseña nueva (mínimo 8)'),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _otra,
          obscureText: true,
          decoration: const InputDecoration(labelText: 'Repite la contraseña nueva'),
        ),
        if (_error != null) ...[const SizedBox(height: 12), Aviso(_error!, tono: 'mal')],
        const SizedBox(height: 16),
        FilledButton(onPressed: _enviando ? null : _guardar, child: Text(_enviando ? 'Guardando...' : 'Cambiar')),
      ],
    ),
  );
}
