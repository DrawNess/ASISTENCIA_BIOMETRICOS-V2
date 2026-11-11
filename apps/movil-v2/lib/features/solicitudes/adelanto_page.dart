import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme.dart';
import '../../core/data/modelos.dart';
import '../../core/data/sesion.dart';
import '../../core/documentos.dart';
import '../../core/utils/fechas.dart';
import '../../core/widgets/widgets.dart';
import '../shell/shell_page.dart';
import 'carta_adelanto.dart';

/// `GET /adelantos/:id`: lo mismo que el detalle de la web.
final adelantoDetalleProvider = FutureProvider.autoDispose.family<Json, int>((ref, id) => ref.watch(apiProvider).get<Json>('/adelantos/$id'));

/// El detalle de un anticipo o préstamo (ADR-101): el pago de Tesorería con su
/// comprobante, de qué caja o banco salió y con qué Nº, las cuotas ya
/// descontadas con el asiento de la planilla, lo que falta y la próxima cuota.
class AdelantoPage extends ConsumerWidget {
  const AdelantoPage({super.key, required this.id});
  final int id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final detalle = ref.watch(adelantoDetalleProvider(id));
    return PaginaConBarra(
      titulo: 'Anticipo o préstamo',
      indice: 4,
      child: detalle.when(
        loading: () => const Cargando(),
        error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(adelantoDetalleProvider(id))),
        data: (j) => RefreshIndicator(
          onRefresh: () async => ref.refresh(adelantoDetalleProvider(id).future),
          child: _Detalle(
            j,
            alDescargarCarta: () => descargarCarta(context, ref, id),
            alDescargarFirmada: () => descargarDocumento(context, ref, 'carta_firmada', id),
            alSubirCarta: () async {
              if (await subirCarta(context, ref, id)) ref.invalidate(adelantoDetalleProvider(id));
            },
          ),
        ),
      ),
    );
  }
}

class _Detalle extends StatelessWidget {
  const _Detalle(this.j, {required this.alDescargarCarta, required this.alSubirCarta, required this.alDescargarFirmada});
  final Json j;
  final VoidCallback alDescargarCarta;
  final VoidCallback alSubirCarta;
  final VoidCallback alDescargarFirmada;

  @override
  Widget build(BuildContext context) {
    final cuotas = entero(j['cuotas']);
    final prestamo = cuotas > 1;
    final cuota = numero(j['cuota']);
    final ultima = numero(j['ultima']);
    final estado = texto(j['estado']) ?? '';
    final cuenta = mapa(j['cuenta']) ?? const <String, dynamic>{};
    final filas = lista(cuenta['filas']);
    final descontadas = filas.where((f) => f['tipo'] == 'cuota_descontada').toList();
    final devoluciones = filas.where((f) => f['tipo'] == 'devolucion').toList();
    final pago = mapa(j['pago']);
    final proxima = mapa(j['proximaCuota']);
    final debe = numero(cuenta['debe']);
    final pagado = estado == 'pagado' || estado == 'descontado';
    final erp = mapa(j['erp']);
    // Sin la carta firmada, lo que falta va en naranja (ADR-102).
    final color = estado == 'solicitado' && j['carta'] == null ? AppColors.oraInk : _colorEstado(estado, texto(erp?['contabilidad']));

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 84 + 24),
      children: [
        AppCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('${prestamo ? 'Préstamo' : 'Anticipo'} Nº ${entero(j['id']).toString().padLeft(6, '0')}', style: AppText.secundario),
              const SizedBox(height: 4),
              Text(bs(numero(j['monto'])), style: AppText.num(28, FontWeight.w900)),
              if (prestamo)
                Text(
                  'En $cuotas cuotas de ${bs(cuota)}${ultima != cuota ? ' (la última ${bs(ultima)})' : ''}',
                  style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: AppColors.ink2),
                ),
              const SizedBox(height: 8),
              Text(texto(j['estadoTexto']) ?? estado, style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w900, color: color)),
            ],
          ),
        ),
        // Lo que sigue, como en Mis solicitudes (ADR-109).
        if (Adelanto.desde(j).siguienteTexto case final siguiente?) ...[
          const SizedBox(height: 12),
          CajaInfo(siguiente, icono: Adelanto.desde(j).siguienteEsTuyo ? Icons.edit_note_rounded : Icons.hourglass_top_rounded),
        ],
        // La carta firmada (ADR-102): mientras no se resuelve, el paso que falta.
        if (estado == 'solicitado') ...[
          const SizedBox(height: 18),
          Text('Tu carta firmada', style: AppText.seccion),
          const SizedBox(height: 10),
          _Carta(j: j, alDescargar: alDescargarCarta, alSubir: alSubirCarta),
        ],
        const SizedBox(height: 18),
        Text('El pago', style: AppText.seccion),
        const SizedBox(height: 10),
        if (pago == null)
          CajaInfo(_sinPago(j))
        else
          AppCard(
            child: Column(
              children: [
                _Dato('Fecha', corta(texto(pago['fecha']) ?? '')),
                _Dato('Importe', bs(numero(pago['monto']))),
                if (texto(pago['desde']) != null) _Dato('Desde', texto(pago['desde'])!),
                if (texto(pago['referencia']) != null) _Dato('Nº de transacción', texto(pago['referencia'])!),
                _Dato('Comprobante', texto(pago['comprobante']) ?? texto(pago['documento']) ?? '—', ultimo: true),
              ],
            ),
          ),
        if (pagado) ...[
          const SizedBox(height: 18),
          Text(prestamo ? 'Las cuotas' : 'El descuento', style: AppText.seccion),
          const SizedBox(height: 10),
          AppCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (descontadas.isEmpty && devoluciones.isEmpty)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Text(
                      prestamo ? 'Todavía no se descontó ninguna cuota de tu boleta.' : 'Todavía no se descontó de tu boleta.',
                      style: AppText.secundario,
                    ),
                  ),
                for (final c in descontadas)
                  _Dato(
                    _mes(texto(c['mes'])),
                    bs(numero(c['monto'])),
                    sub: texto(c['comprobante']) != null ? 'En tu boleta · asiento ${texto(c['comprobante'])}' : 'En tu boleta',
                  ),
                for (final d in devoluciones)
                  _Dato(
                    'Devuelto el ${corta(texto(d['fecha']) ?? '')}',
                    bs(numero(d['monto'])),
                    sub: texto(d['comprobante']) != null ? 'En caja o banco · ${texto(d['comprobante'])}' : 'En caja o banco',
                  ),
                _Dato('Te falta pagar', bs(debe), fuerte: true, ultimo: proxima == null),
                if (proxima != null)
                  _Dato('Próxima cuota', bs(numero(proxima['monto'])), sub: 'En la boleta de ${_mes(texto(proxima['mes'])).toLowerCase()}', ultimo: true),
                if (debe <= 0.005)
                  const Padding(
                    padding: EdgeInsets.only(top: 6),
                    child: Text('Ya pagaste todo.', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w900, color: AppColors.grnInk)),
                  ),
              ],
            ),
          ),
        ],
        const SizedBox(height: 18),
        Text('Motivo', style: AppText.seccion),
        const SizedBox(height: 10),
        AppCard(child: Text(texto(j['motivo']) ?? '', style: AppText.cuerpo)),
        // Los documentos para descargar (ADR-109): la carta para firmar y la firmada que subió.
        if (j['paraLaCarta'] != null || j['carta'] != null) ...[
          const SizedBox(height: 18),
          Text('Documentos', style: AppText.seccion),
          const SizedBox(height: 10),
          AppCard(
            child: Column(
              children: [
                if (j['paraLaCarta'] != null)
                  _Dato('La carta para firmar (PDF)', '', sub: 'Descárgala, imprímela y fírmala.', ultimo: j['carta'] == null, alTocar: alDescargarCarta),
                if (j['carta'] != null) _Dato('La carta firmada que subiste', '', sub: 'Para verla o guardarla.', ultimo: true, alTocar: alDescargarFirmada),
              ],
            ),
          ),
        ],
      ],
    );
  }

  /// Dónde está mientras no se paga.
  static String _sinPago(Json j) {
    final erp = mapa(j['erp']);
    final contabilidad = texto(erp?['contabilidad']);
    final nota = texto(erp?['nota'])?.replaceAll(RegExp(r'[.\s]+$'), '');
    final rechazo = texto(j['rechazoMotivo'])?.replaceAll(RegExp(r'[.\s]+$'), '');
    return switch (texto(j['estado'])) {
      'solicitado' => 'Lo revisa RR.HH. Cuando lo apruebe, va directo a Tesorería.',
      'aprobado' when contabilidad == 'Observado' => 'Tesorería lo observó${nota != null ? ': “$nota”' : ''}. Lo responde RR.HH.',
      'aprobado' => 'Ya está en Tesorería para pagar. Cuando te paguen, te llega un aviso y aquí ves el comprobante.',
      'rechazado' => 'RR.HH. lo rechazó${rechazo != null ? ': “$rechazo”' : ''}. No se paga.',
      'anulado' => contabilidad == 'Rechazado' ? 'Tesorería lo rechazó${nota != null ? ': “$nota”' : ''}. No se paga.' : 'Se anuló en el ERP: no se paga.',
      _ => 'El pedido se canceló: no se paga.',
    };
  }

  /// El color del estado, como en la web.
  static Color _colorEstado(String estado, String? contabilidad) => switch (estado) {
    'pagado' => AppColors.blue,
    'descontado' => AppColors.grnInk,
    'aprobado' when contabilidad == 'Observado' => AppColors.oraInk,
    'solicitado' || 'aprobado' => AppColors.yelInk,
    _ => AppColors.mute,
  };

  /// '2026-11' → "Noviembre 2026"
  static String _mes(String? m) => m == null || m.length < 7 ? '' : mesTexto(DateTime(int.parse(m.substring(0, 4)), int.parse(m.substring(5, 7))));
}

/// El paso de la carta (ADR-102): descargarla, firmarla y subirla; sin ella RR.HH. no lo aprueba.
class _Carta extends StatelessWidget {
  const _Carta({required this.j, required this.alDescargar, required this.alSubir});
  final Json j;
  final VoidCallback alDescargar;
  final VoidCallback alSubir;

  @override
  Widget build(BuildContext context) {
    final carta = mapa(j['carta']);
    final puede = siNo(mapa(j['puede'])?['subirCarta']);
    final subida = texto(carta?['subidaEn']);
    return AppCard(
      color: carta == null ? AppColors.oraSoft : AppColors.grnBg,
      borde: false,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            carta == null
                ? 'Falta tu carta firmada. Descárgala, fírmala y súbela en PDF (o una foto clara). Sin ella RR.HH. no lo puede aprobar.'
                : 'Carta firmada enviada el ${subida != null ? corta(subida) : ''}${texto(carta['por']) != null ? ' por ${texto(carta['por'])}' : ''}. RR.HH. lo revisa; si no se lee, puedes cambiarla.',
            style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, height: 1.4, color: carta == null ? AppColors.oraInk : AppColors.grnInk),
          ),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              Boton('Descargar la carta', mini: true, icono: const Icon(Icons.download_outlined), alTocar: alDescargar),
              if (puede) Boton(carta == null ? 'Subir la carta firmada' : 'Cambiar la carta', mini: true, primario: carta == null, icono: const Icon(Icons.upload_file_outlined), alTocar: alSubir),
            ],
          ),
        ],
      ),
    );
  }
}

/// Un dato con su etiqueta a la izquierda y el valor a la derecha; abajo, una línea chica.
class _Dato extends StatelessWidget {
  const _Dato(this.etiqueta, this.valor, {this.sub, this.fuerte = false, this.ultimo = false, this.alTocar});
  final String etiqueta;
  final String valor;
  final String? sub;
  final bool fuerte;
  final bool ultimo;

  /// Un documento: la fila entera lo descarga (ADR-109).
  final VoidCallback? alTocar;

  @override
  Widget build(BuildContext context) => alTocar == null
      ? _fila(context)
      : InkWell(onTap: alTocar, child: _fila(context, icono: const Icon(Icons.download_outlined, color: AppColors.blue)));

  Widget _fila(BuildContext context, {Widget? icono}) => Container(
    padding: const EdgeInsets.symmetric(vertical: 10),
    decoration: BoxDecoration(border: ultimo ? null : const Border(bottom: BorderSide(color: AppColors.line))),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(etiqueta, style: fuerte ? AppText.cuerpoNegro : AppText.cuerpoFuerte),
              if (sub != null) Text(sub!, style: AppText.secundarioChico),
            ],
          ),
        ),
        const SizedBox(width: 12),
        ?icono,
        // El valor pegado a la derecha, hasta un poco más de la mitad: un comprobante entra en una línea.
        if (valor.isNotEmpty) ConstrainedBox(
          constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.56),
          child: Text(
            valor,
            textAlign: TextAlign.right,
            style: AppText.num(fuerte ? 16 : 14, fuerte ? FontWeight.w900 : FontWeight.w800, color: fuerte ? AppColors.blue : AppColors.ink),
          ),
        ),
      ],
    ),
  );
}
