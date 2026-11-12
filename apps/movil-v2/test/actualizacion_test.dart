import 'package:flutter_test/flutter_test.dart';
import 'package:gemmatex_asistencia/core/actualizacion.dart';
import 'package:gemmatex_asistencia/features/notificaciones/notificaciones_sheet.dart';

void main() {
  group('versión nueva (ADR-113)', () {
    const app = {'version': '2.12.0', 'build': 30, 'archivo': 'gemmatex-asistencia-2.12.0-30.apk', 'tamanoMb': 66, 'novedades': ['Uno', '']};

    test('compara por número', () {
      expect(compararVersiones('2.12.0', '2.11.9'), greaterThan(0));
      expect(compararVersiones('2.9.0', '2.10.0'), lessThan(0));
      expect(compararVersiones('2.11', '2.11.0'), 0);
      expect(compararVersiones('3.0.0+1', '2.99.99'), greaterThan(0));
    });

    test('más nueva por versión o por build', () {
      final v = versionNuevaDe(app, '2.11.0', 29)!;
      expect(v.version, '2.12.0');
      expect(v.novedades, ['Uno']);
      expect(v.obligatoria, isFalse);
      expect(v.clave, '2.12.0+30');
      expect(versionNuevaDe(app, '2.12.0', 29), isNotNull);
      expect(versionNuevaDe(app, '2.12.0', 30), isNull);
      expect(versionNuevaDe(app, '2.12.1', 31), isNull);
      // Sin build en app.json, solo por versión.
      expect(versionNuevaDe({'version': '2.12.0', 'archivo': 'x.apk'}, '2.12.0', 29), isNull);
    });

    test('obligatoria con minima', () {
      expect(versionNuevaDe({...app, 'minima': '2.12.0'}, '2.11.0', 29)!.obligatoria, isTrue);
      expect(versionNuevaDe({...app, 'minima': '2.10.0'}, '2.11.0', 29)!.obligatoria, isFalse);
    });

    test('app.json sin datos', () {
      expect(versionNuevaDe({}, '2.11.0', 29), isNull);
      expect(versionNuevaDe({'version': '9.0.0'}, '2.11.0', 29), isNull);
    });
  });

  group('cuándo falta en el aviso de permiso (ADR-114)', () {
    test('días, medio día y horas', () {
      expect(cuandoPermiso({'desde': '2026-11-17', 'hasta': '2026-11-19', 'dias': 3}), '3 días hábiles, del martes 17/11 al jueves 19/11');
      expect(cuandoPermiso({'desde': '2026-11-14', 'hasta': '2026-11-14', 'dias': 1}), 'el sábado 14/11, todo el día');
      expect(cuandoPermiso({'desde': '2026-11-13', 'hasta': '2026-11-13', 'dias': 0.5, 'medioDia': true, 'mitad': 'manana'}), 'el viernes 13/11 en la mañana, medio día');
      expect(cuandoPermiso({'desde': '2026-11-13', 'hasta': '2026-11-13', 'horaDesde': '08:30', 'horaHasta': '10:30', 'minutos': 120}), 'el viernes 13/11 de 08:30 a 10:30, 2 horas');
      expect(cuandoPermiso({'desde': '2026-11-13', 'hasta': '2026-11-13', 'horaDesde': '11:00', 'horaHasta': '14:30', 'minutos': 150}), 'el viernes 13/11 de 11:00 a 14:30, 2 h 30 min de su horario');
      expect(cuandoPermiso({'desde': '2026-11-13', 'hasta': '2026-11-13', 'horaDesde': '15:00', 'horaHasta': '16:30', 'minutos': 90}), 'el viernes 13/11 de 15:00 a 16:30, 1 h 30 min');
      expect(cuandoPermiso({'desde': '2026-11-16', 'hasta': '2026-11-21', 'dias': 5.5}), '5,5 días hábiles, del lunes 16/11 al sábado 21/11');
    });

    test('avisos de antes', () {
      expect(cuandoPermiso({'desde': '2026-11-17', 'hasta': '2026-11-19'}), 'del martes 17/11 al jueves 19/11');
      expect(cuandoPermiso({'desde': '2026-11-17', 'hasta': '2026-11-17'}), 'el martes 17/11');
      expect(cuandoPermiso({}), '');
    });
  });
}
