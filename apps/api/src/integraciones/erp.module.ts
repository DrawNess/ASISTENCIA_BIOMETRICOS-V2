import { Module } from '@nestjs/common';
import { ErpColaService } from './erp-cola.service';
import { ErpMarcasService } from './erp-marcas.service';
import { ErpnextCliente } from './erpnext.cliente';

/**
 * Lo basico para hablar con el ERP: el cliente, la cola de envios (ADR-048)
 * y el envio de marcas (ADR-049).
 * Aparte de IntegracionesModule para que las fichas puedan anotar envios sin
 * depender de la pantalla de integraciones.
 */
@Module({
  providers: [ErpnextCliente, ErpColaService, ErpMarcasService],
  exports: [ErpnextCliente, ErpColaService, ErpMarcasService],
})
export class ErpModule {}
