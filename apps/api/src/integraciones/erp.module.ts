import { Module } from '@nestjs/common';
import { ErpColaService } from './erp-cola.service';
import { ErpnextCliente } from './erpnext.cliente';

/**
 * Lo basico para hablar con el ERP: el cliente y la cola de envios (ADR-048).
 * Aparte de IntegracionesModule para que las fichas puedan anotar envios sin
 * depender de la pantalla de integraciones.
 */
@Module({
  providers: [ErpnextCliente, ErpColaService],
  exports: [ErpnextCliente, ErpColaService],
})
export class ErpModule {}
