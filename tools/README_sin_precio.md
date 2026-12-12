# Fichas sin precio (sp_np/)

`sp_np/` tiene las mismas hojas de `sp/` pero sin la fila PRECIO de la tabla verde.
La usa el botón "Descargar imagen (sin precio)" del modo equipo.

Si se cambia o se agrega una hoja en `sp/`, hay que regenerar su copia en `sp_np/`
con `tools/np2.py` (función `strip_any`, plantilla clara). Las fichas de plantilla
oscura (Halloween) y Y2632 no tienen versión sin precio: están en `NP_SKIP` dentro de index.html.
