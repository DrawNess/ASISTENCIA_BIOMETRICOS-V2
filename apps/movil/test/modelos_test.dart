import 'package:flutter_test/flutter_test.dart';
import 'package:gemmatex_asistencia/core/avisos.dart';
import 'package:gemmatex_asistencia/core/fechas.dart';
import 'package:gemmatex_asistencia/core/modelos.dart';

void main() {
  group('fechas', () {
    test('las columnas de solo fecha valen los 10 primeros caracteres', () {
      expect(fechaDe('2026-10-09T00:00:00.000Z'), '2026-10-09');
      expect(corta('2026-10-09'), '09/10/2026');
      expect(rango('2026-10-09', '2026-10-12'), 'Del 9 al 12 de octubre');
      expect(rango('2026-10-09', '2026-10-09'), '9 de octubre');
      expect(dias(1.5), '1,5');
      expect(dias(3), '3');
    });
  });

  group('modelos', () {
    test('un permiso sin calificar espera al jefe o a RRHH', () {
      final p = Permiso.desde({
        'id': 7,
        'tipo': 'permiso',
        'fechaDesde': '2026-10-09T00:00:00.000Z',
        'fechaHasta': '2026-10-09T00:00:00.000Z',
        'motivo': 'Trámite',
        'estado': 'solicitado',
        'aprobadorUsuarioIds': [4],
        'empleado': {'id': 119, 'nombre': 'Antonio'},
      });
      expect(p.tieneJefe, isTrue);
      expect(p.estadoTexto, 'Espera a tu jefe');
      expect(p.esAprobacionFinal, isFalse);
      final sinJefe = Permiso.desde({'estado': 'solicitado', 'aprobadorUsuarioIds': <int>[]});
      expect(sinJefe.esAprobacionFinal, isTrue);
    });

    test('el estado del celular', () {
      final c = EstadoCelular.desde({
        'celular': {'id': 1, 'estado': 'inactivo', 'nombre': 'motorola'},
        'puedeMarcar': false,
        'marcaFuera': true,
        'mensaje': 'Marcas desde otro celular.',
        'otroActivo': {'nombre': 'samsung'},
      });
      expect(c.puedePedirCambio, isTrue);
      expect(c.otroActivo, 'samsung');
    });

    test('un día sin marcas en un día laborable es falta', () {
      final d = DiaAsistencia.desde({'fecha': '2026-10-08', 'laborable': true, 'nMarcas': 0, 'asignaciones': []});
      expect(d.falta, isTrue);
    });
  });

  group('avisos', () {
    test('cada aviso lleva a su pantalla', () {
      Notificacion n(String plantilla, Map<String, dynamic> payload) => Notificacion.desde({
        'id': 1,
        'plantilla': plantilla,
        'payload': payload,
        'leida': null,
        'creado': '2026-10-09T12:00:00Z',
      });
      expect(avisoDe(n('permiso_aprobado', {'permisoId': 5, 'tipo': 'vacacion'})).ruta, '/solicitudes/permiso/5');
      expect(avisoDe(n('adelanto_pendiente', {'adelantoId': 9, 'de': 'Ana'})).detalle, contains('Ana'));
      expect(
        avisoDe(n('marca_fuera_rechazada', {'fecha': '2026-10-09', 'hora': '08:52', 'motivo': 'No'})).detalle,
        contains('9 oct'),
      );
      expect(avisoDe(n('cobro_fuera', {})).ruta, isNull);
      expect(avisoDe(n('desconocida', {})).titulo, 'Aviso');
    });
  });
}
