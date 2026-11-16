import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ErpColaService } from './erp-cola.service';
import { ErpMarcasService } from './erp-marcas.service';
import { ErpnextCliente } from './erpnext.cliente';
import { ErpAdelantosService } from './erp-adelantos.service';
import { AvisosPlataService } from './avisos-plata.service';
import { ErpAccesosService } from './erp-accesos.service';

/**
 * Lo basico para hablar con el ERP: el cliente, la cola de envios (ADR-048),
 * el envio de marcas (ADR-049), los adelantos (ADR-059) y los avisos de
 * plata (ADR-068).
 * Aparte de IntegracionesModule para que las fichas puedan anotar envios sin
 * depender de la pantalla de integraciones.
 */
@Module({
  imports: [AuthModule],
  providers: [
    ErpnextCliente,
    ErpColaService,
    ErpMarcasService,
    ErpAdelantosService,
    AvisosPlataService,
    ErpAccesosService,
  ],
  exports: [
    ErpAccesosService,
    ErpnextCliente,
    ErpColaService,
    ErpMarcasService,
    ErpAdelantosService,
    AvisosPlataService,
  ],
})
export class ErpModule {}
