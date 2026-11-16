-- Solo para DESARROLLO. Borra de la base las llaves de prueba «PRUEBA-LLAVE …» y su rastro en la auditoria.
delete from auditoria where entidad = 'llave_integracion' and entidad_id in (select id::text from llave_integracion where nombre like 'PRUEBA-LLAVE%');
delete from llave_integracion where nombre like 'PRUEBA-LLAVE%';
select count(*) as llaves_que_quedan from llave_integracion;
