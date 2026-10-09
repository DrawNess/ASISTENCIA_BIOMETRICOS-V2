import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/tema.dart';
import '../../core/api.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';

class LoginPage extends ConsumerStatefulWidget {
  const LoginPage({super.key});
  @override
  ConsumerState<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends ConsumerState<LoginPage> {
  final _email = TextEditingController();
  final _clave = TextEditingController();
  bool _ver = false;
  bool _entrando = false;
  String? _error;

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
      if (mounted) setState(() => _error = describirError(e));
    } finally {
      if (mounted) setState(() => _entrando = false);
    }
  }

  Future<void> _servidor() async {
    final actual = ref.read(sesionProvider).servidor;
    final c = TextEditingController(text: actual);
    final nuevo = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Servidor'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Text('La dirección de la app de asistencia. Cámbiala solo si te lo pide Sistemas.'),
            const SizedBox(height: 12),
            TextField(
              controller: c,
              keyboardType: TextInputType.url,
              decoration: const InputDecoration(labelText: 'Dirección'),
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, servidorPorDefecto), child: const Text('Por defecto')),
          FilledButton(onPressed: () => Navigator.pop(ctx, c.text), child: const Text('Guardar')),
        ],
      ),
    );
    if (nuevo != null && nuevo.trim().isNotEmpty) await ref.read(sesionProvider.notifier).cambiarServidor(nuevo);
  }

  @override
  Widget build(BuildContext context) {
    final servidor = ref.watch(sesionProvider.select((s) => s.servidor));
    return Scaffold(
      backgroundColor: Gx.superficie,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Image.asset(
                    'assets/logo-gemmatex.png',
                    height: 56,
                    alignment: Alignment.centerLeft,
                    errorBuilder: (_, _, _) => const SizedBox(height: 56),
                  ),
                  const SizedBox(height: 28),
                  const Text(
                    'Asistencia',
                    style: TextStyle(fontSize: 28, fontWeight: FontWeight.w800, color: Gx.navy),
                  ),
                  const SizedBox(height: 6),
                  const Text('Entra con el mismo correo y contraseña de la web.', style: TextStyle(color: Gx.apagado)),
                  const SizedBox(height: 28),
                  TextField(
                    controller: _email,
                    keyboardType: TextInputType.emailAddress,
                    autofillHints: const [AutofillHints.email],
                    textInputAction: TextInputAction.next,
                    decoration: const InputDecoration(
                      labelText: 'Correo',
                      prefixIcon: Icon(Icons.mail_outline_rounded),
                    ),
                  ),
                  const SizedBox(height: 14),
                  TextField(
                    controller: _clave,
                    obscureText: !_ver,
                    autofillHints: const [AutofillHints.password],
                    onSubmitted: (_) => _entrar(),
                    decoration: InputDecoration(
                      labelText: 'Contraseña',
                      prefixIcon: const Icon(Icons.lock_outline_rounded),
                      suffixIcon: IconButton(
                        icon: Icon(_ver ? Icons.visibility_off_outlined : Icons.visibility_outlined),
                        onPressed: () => setState(() => _ver = !_ver),
                      ),
                    ),
                  ),
                  if (_error != null) ...[const SizedBox(height: 14), Aviso(_error!, tono: 'mal')],
                  const SizedBox(height: 22),
                  FilledButton(
                    onPressed: _entrando ? null : _entrar,
                    child: _entrando
                        ? const SizedBox(
                            width: 22,
                            height: 22,
                            child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white),
                          )
                        : const Text('Entrar'),
                  ),
                  const SizedBox(height: 28),
                  TextButton.icon(
                    onPressed: _servidor,
                    icon: const Icon(Icons.dns_outlined, size: 18),
                    label: Text(servidor.replaceFirst(RegExp(r'^https?://'), ''), style: const TextStyle(fontSize: 12)),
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
