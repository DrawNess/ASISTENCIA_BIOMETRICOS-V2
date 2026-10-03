import { Module } from '@nestjs/common';
import { ErpColaService } from './erp-cola.service';
import { ErpMarcasService } from './erp-marcas.service';
import { ErpnextCliente } from './erpnext.cliente';
import { ErpAdelantosService } from './erp-adelantos.service';

/**
 * Lo basico para hablar con el ERP: el cliente, la cola de envios (ADR-048),
 * el envio de marcas (ADR-049) y los adelantos (ADR-059).
 * Aparte de IntegracionesModule para que las fichas puedan anotar envios sin
 * depender de la pantalla de integraciones.
 */
@Module({
  providers: [ErpnextCliente, ErpColaService, ErpMarcasService, ErpAdelantosService],
  exports: [ErpnextCliente, ErpColaService, ErpMarcasService, ErpAdelantosService],
})
export class ErpModule {}
