import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../app/tema.dart';
import 'api.dart';
import 'sesion.dart';

/// Mientras carga.
class Cargando extends StatelessWidget {
  const Cargando({super.key});
  @override
  Widget build(BuildContext context) => const Center(
    child: Padding(padding: EdgeInsets.all(32), child: CircularProgressIndicator()),
  );
}

/// Un error con "Reintentar".
class ErrorConReintento extends StatelessWidget {
  const ErrorConReintento(this.error, {super.key, required this.alReintentar});
  final Object error;
  final VoidCallback alReintentar;

  @override
  Widget build(BuildContext context) => Center(
    child: Padding(
      padding: const EdgeInsets.all(28),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(
            esSinConexion(error) ? Icons.wifi_off_rounded : Icons.error_outline_rounded,
            size: 40,
            color: Gx.apagado,
          ),
          const SizedBox(height: 12),
          Text(
            describirError(error),
            textAlign: TextAlign.center,
            style: const TextStyle(color: Gx.tinta),
          ),
          const SizedBox(height: 16),
          OutlinedButton.icon(
            onPressed: alReintentar,
            icon: const Icon(Icons.refresh_rounded),
            label: const Text('Reintentar'),
          ),
        ],
      ),
    ),
  );
}

/// Lista vacía.
class Vacio extends StatelessWidget {
  const Vacio(this.texto, {super.key, this.icono = Icons.inbox_outlined});
  final String texto;
  final IconData icono;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 40, horizontal: 24),
    child: Column(
      children: [
        Icon(icono, size: 40, color: Gx.borde),
        const SizedBox(height: 10),
        Text(
          texto,
          textAlign: TextAlign.center,
          style: const TextStyle(color: Gx.apagado),
        ),
      ],
    ),
  );
}

/// Título de una sección dentro de una pantalla.
class Seccion extends StatelessWidget {
  const Seccion(this.titulo, {super.key, this.accion});
  final String titulo;
  final Widget? accion;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(4, 18, 4, 8),
    child: Row(
      children: [
        Expanded(
          child: Text(
            titulo,
            style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: Gx.navy),
          ),
        ),
        ?accion,
      ],
    ),
  );
}

/// Una píldora de estado (aprobado, por revisar…).
class Pildora extends StatelessWidget {
  const Pildora(this.texto, {super.key, this.color = Gx.primario, this.fondo = Gx.activo});
  final String texto;
  final Color color;
  final Color fondo;

  factory Pildora.estado(String texto, String tono) => switch (tono) {
    'bien' => Pildora(texto, color: Gx.exito, fondo: Gx.exitoFondo),
    'mal' => Pildora(texto, color: Gx.peligro, fondo: Gx.peligroFondo),
    'espera' => Pildora(texto, color: Gx.aviso, fondo: Gx.avisoFondo),
    _ => Pildora(texto, color: Gx.apagado, fondo: const Color(0xFFF1F3F5)),
  };

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
    decoration: BoxDecoration(color: fondo, borderRadius: BorderRadius.circular(999)),
    child: Text(
      texto,
      style: TextStyle(color: color, fontSize: 12, fontWeight: FontWeight.w600),
    ),
  );
}

/// Una imagen protegida de la API (foto de perfil, selfie, anuncio): manda el token.
class FotoApi extends ConsumerWidget {
  const FotoApi(
    this.ruta, {
    super.key,
    this.ancho,
    this.alto,
    this.ajuste = BoxFit.cover,
    this.radio = 12,
    this.alternativa,
  });
  final String? ruta;
  final double? ancho;
  final double? alto;
  final BoxFit ajuste;
  final double radio;
  final Widget? alternativa;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final api = ref.watch(apiProvider);
    final vacio =
        alternativa ??
        Container(
          width: ancho,
          height: alto,
          color: const Color(0xFFF1F3F5),
          child: const Icon(Icons.image_outlined, color: Gx.borde),
        );
    if (ruta == null) return ClipRRect(borderRadius: BorderRadius.circular(radio), child: vacio);
    return ClipRRect(
      borderRadius: BorderRadius.circular(radio),
      child: Image.network(
        api.url(ruta!),
        headers: api.encabezados,
        width: ancho,
        height: alto,
        fit: ajuste,
        errorBuilder: (_, _, _) => vacio,
      ),
    );
  }
}

/// Una persona: su foto o sus iniciales.
class Avatar extends StatelessWidget {
  const Avatar({super.key, required this.nombre, this.foto, this.tam = 40});
  final String nombre;
  final String? foto;
  final double tam;

  @override
  Widget build(BuildContext context) {
    final partes = nombre.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
    final iniciales = partes.take(2).map((p) => p[0].toUpperCase()).join();
    final circulo = CircleAvatar(
      radius: tam / 2,
      backgroundColor: Gx.activo,
      child: Text(
        iniciales,
        style: TextStyle(color: Gx.primario, fontWeight: FontWeight.w700, fontSize: tam * 0.36),
      ),
    );
    if (foto == null) return circulo;
    return FotoApi(foto, ancho: tam, alto: tam, radio: tam / 2, alternativa: circulo);
  }
}

/// Tarjeta con relleno.
class Tarjeta extends StatelessWidget {
  const Tarjeta({super.key, required this.child, this.alTocar, this.relleno = const EdgeInsets.all(16), this.color});
  final Widget child;
  final VoidCallback? alTocar;
  final EdgeInsets relleno;
  final Color? color;

  @override
  Widget build(BuildContext context) => Card(
    color: color,
    clipBehavior: Clip.antiAlias,
    child: InkWell(
      onTap: alTocar,
      child: Padding(padding: relleno, child: child),
    ),
  );
}

/// Un aviso en un recuadro de color.
class Aviso extends StatelessWidget {
  const Aviso(this.texto, {super.key, this.tono = 'info', this.icono});
  final String texto;
  final String tono;
  final IconData? icono;

  @override
  Widget build(BuildContext context) {
    final (color, fondo, ic) = switch (tono) {
      'mal' => (Gx.peligro, Gx.peligroFondo, Icons.error_outline_rounded),
      'espera' => (Gx.aviso, Gx.avisoFondo, Icons.warning_amber_rounded),
      'bien' => (Gx.exito, Gx.exitoFondo, Icons.check_circle_outline_rounded),
      _ => (Gx.primario, Gx.activo, Icons.info_outline_rounded),
    };
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(color: fondo, borderRadius: BorderRadius.circular(12)),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icono ?? ic, color: color, size: 20),
          const SizedBox(width: 10),
          Expanded(
            child: Text(texto, style: TextStyle(color: color, height: 1.35)),
          ),
        ],
      ),
    );
  }
}

/// Un mensaje abajo de la pantalla.
void avisar(BuildContext context, String texto, {bool error = false}) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(
      SnackBar(
        content: Text(texto),
        backgroundColor: error ? Gx.peligro : Gx.navy,
        behavior: SnackBarBehavior.floating,
      ),
    );
}

/// Pide un texto (motivo de un rechazo, por ejemplo). Devuelve null si cancela.
Future<String?> pedirTexto(
  BuildContext context, {
  required String titulo,
  String? ayuda,
  String etiqueta = 'Motivo',
  String boton = 'Aceptar',
  int minimo = 3,
}) {
  final c = TextEditingController();
  return showDialog<String>(
    context: context,
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, set) => AlertDialog(
        title: Text(titulo),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (ayuda != null) Padding(padding: const EdgeInsets.only(bottom: 12), child: Text(ayuda)),
            TextField(
              controller: c,
              autofocus: true,
              maxLines: 3,
              minLines: 2,
              decoration: InputDecoration(labelText: etiqueta),
              onChanged: (_) => set(() {}),
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancelar')),
          FilledButton(
            onPressed: c.text.trim().length < minimo ? null : () => Navigator.pop(ctx, c.text.trim()),
            child: Text(boton),
          ),
        ],
      ),
    ),
  );
}

/// Confirmación simple.
Future<bool> confirmar(
  BuildContext context, {
  required String titulo,
  required String texto,
  String boton = 'Sí',
}) async {
  final r = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text(titulo),
      content: Text(texto),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('No')),
        FilledButton(onPressed: () => Navigator.pop(ctx, true), child: Text(boton)),
      ],
    ),
  );
  return r ?? false;
}
