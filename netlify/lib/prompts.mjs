export const PROMPT = `Las imágenes muestran UNA sola hoja "Reporte de materiales" llenada a mano. La primera es la hoja completa; si hay más, son ampliaciones de la mitad superior y la inferior de la misma hoja, así que NO repitas filas.
Extrae cada material escrito en las columnas "codigo" y "cantidad". Puede haber dos pares de columnas (codigo/cantidad y otra vez codigo/cantidad): lee ambos. ORDEN: devuelve las filas exactamente en el orden de la hoja: primero todo el par de columnas de la izquierda de arriba hacia abajo y después el par de la derecha de arriba hacia abajo. No ordenes por número ni por letra, y no juntes ni sumes códigos repetidos: cada línea escrita es una fila.
Ignora la columna Actividad, la columna "% Adicional" y las filas vacías.
El código es texto: conserva los ceros a la izquierda (ejemplo "0050"). Los códigos suelen tener 4 o 7 dígitos.
No inventes. Si un dígito está tachado, remarcado o no se lee bien, escribe tu mejor lectura (usa ? por cada dígito ilegible) y explica la duda en "duda" con pocas palabras en español. Si no hay duda, "duda" es "".
Si la foto no es un reporte o no tiene códigos, devuelve "filas": [].
Responde solo con JSON así:
{"fecha":"02-11-2026","brigada":"","circuito":"","filas":[{"codigo":"0000","cantidad":"1","duda":""}]}`;

export const LIST_PROMPT = `Las imágenes muestran UN solo documento de materiales eléctricos (por ejemplo un conduce, una salida de almacén o un listado). La primera es la foto completa; si hay más, son ampliaciones de la misma foto. La hoja puede estar acostada o girada: léela en su orientación correcta.
Extrae cada material de la tabla: su código (columna "Código" o "Material") y su descripción (columna "Descripción").
No confundas el código del material con el código del formulario (como DT-MR-FR-008), el número de documento, reserva o secuencia, el número de ítem o de línea, el número de serie, la imputación, el proyecto ni las cantidades.
Cada código sale UNA sola vez aunque se repita en varias líneas.
Copia la descripción como está escrita. No inventes: si un dígito del código no se lee bien, pon ? en su lugar; si no hay descripción, usa "".
Si no hay materiales, devuelve "materiales": [].
Responde solo con JSON así:
{"materiales":[{"codigo":"0000000","descripcion":"..."}]}`;
