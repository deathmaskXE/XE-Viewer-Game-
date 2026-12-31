# XE Game Viewer

Visor de boardview, capas de Photoshop, fotos superpuestas y diagramas. Los archivos se almacenan en tu navegador (IndexedDB); no se envían a un servidor.

## Probar en computadora

Instala Node.js 22 o superior y ejecuta `npm ci` y `npm run dev`. Abre http://localhost:8080.

## Publicar desde GitHub

Sube **el contenido de esta carpeta** a la raíz del repositorio (`package.json`, `index.html`, `src/` y `.github/` deben verse en la raíz). En **Settings → Pages → Build and deployment**, elige **GitHub Actions**. El flujo **Publicar XE Game Viewer** compilará y publicará automáticamente cada cambio en `main` o `master`. La URL será `https://TU-USUARIO.github.io/NOMBRE-DEL-REPOSITORIO/`.

Abrir el repositorio de código en GitHub por sí solo no ejecuta la aplicación.

## Compatibilidad

Admite BRD, BRD2, BVR, XinZhiZao PCB, GenCAD, ASCII de Altium, CSV, JSON, PNG/JPG/WEBP, PDF/SVG y PSD/PSB según el soporte del parser. Algunos `.pcb` de otros fabricantes y formatos cifrados pueden no ser compatibles.

## Carpetas

**Abrir carpeta** permite elegir una carpeta normal, sin comprimirla, en Chrome o Edge. También puedes arrastrarla desde el explorador de archivos a la página. El visor recorre las subcarpetas y muestra PNG, JPG, WEBP, GIF, BMP y PDF en una galería. Toca una miniatura para abrirla; al cerrar la vista regresas a la galería. Se guarda una copia local en este navegador. Al abrir un archivo suelto, el visor crea un proyecto nuevo y cierra la vista anterior para evitar que las imágenes se superpongan. Si seleccionas una placa y una foto juntas, la foto sí se usa como overlay de esa placa.

## Zoom

En la placa usa los botones +/− o la rueda del mouse; **Encuadrar** vuelve a mostrar la placa completa. En el panel de PSD, imágenes y PDF también hay controles +/− y **Encuadrar**. En PSD e imágenes puedes arrastrar la vista después de acercar.

## Traducción de texto en imágenes

Abre una imagen, PSD o PDF y pulsa **Traducir**. Elige el idioma original y el idioma de destino (español por defecto), pulsa **Leer texto** y revisa/corrige lo reconocido. Después pulsa **Traducir texto**. Se incluyen inglés, español, portugués, francés, alemán, italiano, japonés, coreano, chino simplificado y ruso. En los PDF puedes indicar la página; si es escaneada, se aplica OCR. También aparece el botón de traducción junto a cada overlay.

El OCR se ejecuta en el navegador con Tesseract.js y descarga los datos del idioma en el primer uso. Chrome de escritorio puede traducir con su modelo local; en otros navegadores o si el modelo no está disponible, el botón de traducción usa MyMemory. En ese caso se envía solo el texto detectado, nunca el archivo de imagen. El servicio externo requiere conexión y puede tener límites de uso.

### Giro y contornos
Los botones de giro cambian la orientación del boardview en pasos de 90°. El contorno corresponde a la placa y depende de las líneas incluidas en el archivo; no representa la carcasa completa del control o consola. Los PCB XZZ conservan sus bordes y curvas en vez de reemplazarlos por un rectángulo.

Los `.bin` se reconocen por su contenido si usan un formato ya compatible (XZZ, BRD, BVR, JSON, etc.). Los BIN de firmware o de formatos propietarios desconocidos requieren otro lector y muestran un aviso.

### NexusBV web
La pestaña NexusBV carga https://web.nexusbv.net/ en una vista integrada. Depende de la disponibilidad y permisos de incrustación del sitio externo. Abrir aparte permite usarlo en otra pestaña si está bloqueado. Cada visor administra sus archivos de manera independiente; no se transfieren automáticamente archivos de XE a NexusBV. La pestaña conserva su sesión mientras alternas entre visores, hasta recargar la página.

### KiCad
Abre placas .kicad_pcb de formato S-expression, incluidas las variantes module y footprint. Importa referencias, posiciones, rotaciones, pads como puntos, redes, pistas, vías y bordes Edge.Cuts (líneas, rectángulos, polígonos, círculos y arcos). La vista es simplificada: no reproduce las formas exactas de todos los pads ni todas las capas gráficas; muestra los polígonos de cobre rellenos que están almacenados en el archivo. La vista 3D está disponible por separado para las placas 1914 incluidas. Los proyectos .kicad_pro solo contienen configuración; se aceptan junto con los archivos del proyecto, pero no generan una vista. El formato BRD antiguo de KiCad no está implementado.

### Comparar y esquemas
Con una placa abierta, pulsa Comparar diagrama y elige PSD, PDF, imagen o .kicad_sch. Se abre al lado con zoom independiente; en pantallas pequeñas se apilan las vistas. El lector de esquemas KiCad muestra símbolos incrustados, cables, etiquetas y referencias en una vista SVG ampliable. Es una representación simplificada: no sustituye al editor KiCad ni carga automáticamente las hojas externas de un esquema jerárquico. Los PDF tienen selector de páginas.


## Vista completa y sincronización
- Archivos de imagen/PDF/PSD se abren en el espacio completo del visor, con opción de vista dividida.
- Las dos caras se arrastran en la misma dirección visual con ratón y táctil.


## Ventanas independientes (octubre 2026)
- El primer documento (imagen, PSD/PSB, PDF, SVG) se abre en vista completa del área de trabajo.
- Al abrir un segundo documento desde Abrir o desde el botón de una ventana, se activa la vista dividida con el anterior a la izquierda y el nuevo a la derecha.
- Cada ventana dispone de Abrir archivo, Abrir carpeta y Elegir archivo. Cada una mantiene sus propios controles de zoom, arrastre, página PDF y capas PSD.
- Los documentos adicionales se guardan dentro del proyecto activo para poder seleccionarlos independientemente.
- La vista dividida también puede mostrar el BoardView a la izquierda y un documento a la derecha.
- Se incluye una compilación de producción; para modificarla, usa `npm ci && npm run typecheck && npm run build`.


## Capas de BoardView
En cada cara se incluye el menú CAPAS para mostrar u ocultar componentes, cobre frontal, cobre trasero, pads, vías/testpoints y contorno. El botón de barra superior alterna capas sincronizadas e independientes. La apariencia predeterminada es de máscara verde con pads y terminales metálicos; la selección es azul. El menú permite mostrar colores técnicos por capa cuando lo necesites. Las capas disponibles dependen de los metadatos de origen; los planos de profundidad no confirmada se distinguen por la cara registrada, cuando consta en el archivo.

---

## XE PCB VIEWER 3D PRO — Xbox Series 1914

La pestaña **XE PCB 3D** integra Three.js y archivos GLB exportados desde KiCad. Incluye MCU Board, SOC Board y Power Button, sus PCB originales y sus PDF esquemáticos. No modifica el formato ni la persistencia de los proyectos anteriores.

### Probar en Windows

1. Descomprime el ZIP en una carpeta nueva para conservar tu versión anterior.
2. Abre PowerShell o CMD dentro de la carpeta que contiene `package.json` (Node.js 24 recomendado).
3. Ejecuta `npm ci` y después `npm run dev`.
4. Abre la dirección local que aparece en la terminal y selecciona **XE PCB 3D**.

Para producción usa `npm run build` y publica el contenido de `dist/` con el mismo flujo GitHub Pages que ya utiliza el proyecto. No abras `dist/index.html` directamente desde el Explorador; necesita un servidor HTTP local o hosting.

### Controles
- Arrastra con el ratón para rotar; rueda para acercar; botón derecho para desplazar.
- Usa Superior, Inferior o Isométrica para orientar y encuadrar la placa.
- Haz clic en una referencia 3D o búscala en el panel lateral. Se muestra su valor y conexiones del KiCad original, cuando existen. Elige un pin para seguir su red; si la referencia solo tiene una red, se selecciona automáticamente.
- Localizar en 2D importa la placa y su esquemático en el visor existente y busca la referencia y la red seleccionadas.
- Abrir GLB permite visualizar otros modelos locales en formato GLB autocontenido. La identificación de referencias depende de que los nodos tengan nombres de componentes. Los GLB externos no se asocian automáticamente a un proyecto 2D.

### Cómo completar o actualizar las geometrías
El archivo original contenía referencias a modelos KiCad externos y algunas no pudieron recuperarse. Consulta `public/models/xbox1914/COBERTURA.md`. No se inventaron modelos ni mediciones. Si ya tienes todos los modelos funcionando en KiCad, utiliza KiCad 10 con las mismas bibliotecas y exporta desde PCB Editor a GLB o mediante `kicad-cli pcb export glb --include-pads --include-tracks --include-silkscreen --include-soldermask --subst-models -o MCU_Board.glb MCU_Board.kicad_pcb`. Los modelos VRML necesitan un STEP equivalente para ese exportador. Sustituye el GLB correspondiente en `public/models/xbox1914/` y vuelve a compilar. No es necesario alterar el archivo PCB original del visor.

Los componentes y terminales se obtienen de la fuente aportada, no son mediciones reales. Verifica geometrías, pinout y nets en KiCad antes de diagnosticar.

**Versión precompilada:** este ZIP incluye `dist/`. Para probar sin instalar dependencias de Node, si tienes Python en Windows ejecuta `py -m http.server 8080 --bind 127.0.0.1 --directory dist` desde la carpeta del proyecto y abre http://127.0.0.1:8080 . Para publicar o modificar el código, usa el flujo npm indicado arriba. Las caras superior e inferior utilizan renderizados ortográficos de KiCad del PCB original sin componentes, aplicados sobre el laminado GLB. No se altera la geometría de los componentes ni el archivo PCB.

### Seguimiento de pistas 3D / Rayos X
- Haz clic directamente en una pista, vía o pad de la cara visible. Si un componente tapa el pad, usa **Ocultar componentes**. También puedes buscar la referencia y pulsar la red del pin exacto, o elegir una red en **Seguimiento de red**.
- **Rayos X** está activado al abrir la vista 3D y solo se alterna mediante su botón (seleccionar o limpiar redes no cambia el modo). Se conservan los colores: pistas frontales F.Cu rojas (#ff252b), traseras B.Cu cyan (#00e7ff), internas In1.Cu / In2.Cu amarillas (#ffe135). Cada capa puede ocultarse individualmente. Desactiva Rayos X para volver a la placa opaca.
- Se utilizan los segmentos y anchos del PCB, las coordenadas de los pads, capas inicial/final de las vías y el grosor del stackup original. Los pads y las vías seleccionados se iluminan completamente en azul y las zonas se representan mediante contornos de los polígonos de cobre rellenos almacenados. Los resaltados tienen grosor visual mínimo, y en modo opaco las pistas externas se elevan ligeramente para superar la máscara. No son una reconstrucción eléctrica inferida ni un cálculo del flujo de corriente.
- Las tres placas incluidas se alinean con sus propios GLB y PCB. Se comprobó la posición de 2,162 pads con el motor nativo pcbnew de KiCad (error menor que 0.005 mm). El seguimiento de red está bloqueado en modelos GLB externos sin vinculación verificada.
- En el visor 2D los colores técnicos son opcionales y se identifican por los IDs o el stackup expresos de la fuente. Si un XZZ no identifica físicamente una capa, aparece como referencia y puedes asignarla manualmente tras verificarla. No se inventa su posición por su número.

Capturas de la aplicación en ejecución en `docs/` (incluyen seguimiento 3D real).

### Contorno de red
Al seleccionar una pista, pad o vía, toda su red registrada se rellena de azul brillante (#006bff) en ambas caras del visor 2D con un contorno azul marino fino (0.7 px por lado). El cobre no seleccionado conserva su aspecto de máscara o el color técnico elegido. Un punto sin net solo resalta el elemento tocado. El visor 3D añade el mismo contorno a los tramos de la red con un grosor proporcional pequeño (máximo 0.035 mm por lado). No modifica el PCB ni la geometría eléctrica original.

### Cámara enlazada y recorrido completo
En **Dos caras**, ambas vistas comparten la posición física y la escala de la PCB. Al mover o acercar desde cualquiera de las caras, la otra ajusta su cámara tomando en cuenta el espejo, la rotación y el tamaño de cada ventana para conservar el cursor correspondiente dentro del área visible. El zoom de rueda mantiene el punto bajo el puntero; el panel contrario se ajusta sin cambiar las coordenadas del cursor. La red seleccionada se dibuja en azul en su cara física o de referencia en cada panel, incluso si otras redes están filtradas. Para ver planos adicionales, actívalos en CAPAS. No se completa cobre ausente en los archivos fuente.

### Acceso al visor XE PCB 3D
Al pulsar XE PCB 3D o CONVERTIR A 3D (incluida la reapertura de un GLB de XE con boardview) se muestra el aviso de acceso exclusivo para compradores del pack y se solicita la contraseña indicada por el administrador. Al salir del visor o pulsar Bloquear 3D se vuelve a solicitar. No es necesario configurar una clave al compilar. Es un bloqueo sencillo de interfaz: los archivos de modelos siguen siendo públicos y la contraseña está en el código JavaScript, por lo que no ofrece protección contra acceso directo ni autenticación individual. El boardview 2D y los documentos no requieren contraseña.

### Documentos nítidos y ventana completa
Al abrir un PDF, imagen/overlay o boardview, el espacio de trabajo ocupa todo el ancho y alto disponible debajo de la barra de herramientas. Archivos e Inspector son paneles flotantes que puedes abrir y cerrar. Solo se divide el área al pulsar Dividida, Comparar diagrama o Dos caras. Abrir otro documento normalmente lo sustituye a tamaño completo. Cada PDF se carga una sola vez y su página se representa a 3840 píxeles de lado mayor; al acercar (hasta 1600%) o mover, se genera de nuevo la zona visible directamente del archivo PDF, con una región de alta resolución acotada para no saturar la memoria. Si un PDF contiene un escaneo de baja resolución, no es posible recuperar detalles que no están en el original. Se conserva la proporción de cada documento.


### Generar PCB 3D desde un boardview
1. Abre un archivo compatible en XE VIEWER. Con una PCB abierta, pulsa **Generar PCB 3D**.
2. La vista construye el laminado, cobre registrado, pads, vías y cuerpos aproximados de componentes. Rota, acerca, cambia la cara o usa Rayos X (activado inicialmente, manual después). Haz clic sobre el cobre o selecciona su red en el inspector.
3. Pulsa **Exportar GLB** para guardar el modelo en un archivo glTF binario con su geometría y metadatos de origen. El archivo se exporta con todas las capas y planos de referencia registrados aunque alguno esté oculto en la vista; la selección azul no se hornea en el archivo. Los GLB nuevos incorporan el boardview normalizado, las redes y las asignaciones de capa en sus metadatos. Reábrelo con **Abrir archivos** de XE VIEWER o **Abrir GLB** en el visor 3D para conservar el seguimiento interactivo. Los GLB de versiones anteriores o de otros programas sin estos metadatos necesitan su boardview original.
4. **Boardview 2D** devuelve la placa y conserva la selección. El botón de generación y la reapertura de un GLB con datos de boardview solicitan la misma contraseña que el visor 1914.

**Precisión:** no se inventan pistas ausentes ni conexiones entre pads. Las capas sin asignación física se conservan en planos de referencia identificados por su cara registrada, con separación exclusivamente visual; confirma su función desde el menú CAPAS de la PCB antes de volver a generar el 3D. Las alturas de capas, espesor, forma de pads y cuerpos de componentes son aproximados cuando la fuente no los define. En particular, el archivo XZZ de Switch 2 incluido representa 24,220 tramos de geometría registrada, de los cuales 20,692 están en planos de referencia sin profundidad física confirmada. La red Net9 pasa de 94 a 643 tramos, 549 de ellos de referencia. Se conserva el ID 16 sin asumir que es serigrafía ni cobre de una cara determinada, y se excluyen las capas gráficas conocidas. Las referencias no certifican continuidad física entre capas ni crean vías ausentes. El modelo 3D generado no equivale a una exportación de KiCad con bibliotecas de modelos de fabricante.

**Validación:** comprobaciones automáticas del contorno, capas, selección, trazado, exportación y lectura binaria GLB, con un ejemplo sintético y archivos reales SOC 1914 y Switch 2. Las capturas de `docs/` corresponden a versiones previas del visor.


### Corrección de seguimiento completo (diciembre 2026)
En el generador, **Red completa** está activa inicialmente: al seleccionar una net, se dibujan en azul todos los tramos, pads, vías y límites de zonas registrados para ella, incluso si se oculta la capa base de la cara visible. La actualización Smart Diagnostics exige activar Rayos X para mostrar las capas internas y no mezcla caras opuestas. No cambia el estado del botón Rayos X. Selecciona Superior o Inferior para aislar la cara y desactivar Red completa sin cambiar Rayos X. Activa de nuevo Red completa para recuperar los tramos elegibles de la cara visible; usa Ambas caras para consultar los dos lados. Las uniones visuales redondeadas evitan cortes de dibujo en los extremos de pistas contiguas. El inspector cuenta los elementos representados y los tramos sin profundidad física confirmada. En los GLB nuevos se guarda la red original; es necesario volver a generar los GLB anteriores que no contienen información de conectividad.

### Máscara verde, componentes y caras separadas
- El PCB generado y el visor 2D abren con máscara verde. El selector **PCB verde / Boardview transparente / Colores por capa** permite cambiar a rojo frontal, cyan trasero y amarillo interno si se necesita diagnóstico por capas.
- En el generador, **Superior** e **Inferior** encuadran la cara y activan sus capas físicas o de referencia, además de las capas internas cuando Rayos X está encendido. No cambian Rayos X. **Red completa** muestra la red registrada en las capas elegibles de la cara actual; en la edición Smart Diagnostics usa Ambas caras para consultar el frente y reverso sin mezclarlos. El botón Ambas caras divide el render en vista frontal y trasera. Los controles por capa y los presets Internas y Todas permiten elegir qué ver.
- En 2D, el menú CAPAS permite elegir capas por cara; en Dos caras cada panel tiene sus propios filtros. La selección azul se distribuye por cara y se muestra completa en ambas vistas juntas, con las capas internas adicionales activables manualmente.
- Los cuerpos de capacitores, resistencias, inductores, diodos, circuitos integrados y conectores se diferencian por clase, color y acabado. Los pasivos de dos pads usan sus centros reales para calcular orientación y dimensiones estimadas, con terminales metálicos. No son modelos exactos de fabricantes; sin datos de huella o modelo mecánico no se puede garantizar el encapsulado.
- Las referencias XZZ de profundidad desconocida se mantienen separadas por la cara recuperada del dibujo. Una capa sin cara ni profundidad explícitas sigue siendo referencia independiente. No se inventan rutas, capas físicas ni conexiones ausentes.
- Acceso: la contraseña solicitada en el botón de generación es la misma que en el visor 1914. El bloqueo de interfaz no cifra los GLB ni sustituye la autenticación en servidor.
- Validación de esta actualización: 34 pruebas automáticas aprobadas, con separación frontal/trasera de Switch 2 y SOC 1914, materiales de componentes y selección por capa. Las capturas existentes corresponden a versiones anteriores; se recomienda una comprobación visual en Windows.


### Actualización: ambas caras, Rayos X y Boardview transparente
- La barra principal tiene cuatro pestañas: XE VIEWER, NEXUS, XE PCB 3D y CONVERTIR A 3D. Las dos funciones 3D conservan la contraseña del pack y requieren volver a introducirla al salir o bloquear. El convertidor reutiliza la PCB activa y permite abrir otra compatible sin regresar al visor 2D.
- Rayos X comienza activado y funciona en Superior e Inferior. Cada vista incluye las capas internas confirmadas por defecto y las oculta al apagar Rayos X; el estado no cambia automáticamente al cambiar orientación ni al seleccionar redes. Puedes ajustar las capas individualmente. Si la fuente carece de una capa física verificada, no se inventa cobre interno.
- Ambas caras muestra las vistas superior e inferior simultáneas, con selección de red compartida, cámara y zoom sincronizados, y filtros que respetan cada cara. Se emplea un único renderizador WebGL y dos cámaras; en ventanas verticales las vistas se apilan.
- PCB verde conserva la máscara y los cuerpos de componentes. Boardview transparente elimina el relleno de la placa y dibuja contornos de componentes, pads y vías junto a las pistas registradas, tanto en 2D como en el convertidor. Colores por capa mantiene el diagnóstico rojo/cyan/amarillo opcional. La apariencia no altera las coordenadas ni las redes. Exportar GLB desde la vista transparente conserva la geometría sólida y excluye las líneas de presentación.
- Validación: 37 pruebas automáticas, incluida selección Rayos X en ambas direcciones, división de espacio horizontal/vertical, filtros y contornos transparentes, además de la lectura del GLB. No se realizó una prueba visual en el navegador de Windows.

### XE Smart Diagnostics 2027
- **Vista técnica:** fondo claro, cobre gris, componentes en gris azulado y pads discretos. Se puede elegir como apariencia tanto en Boardview 2D como en CONVERTIR A 3D. **Modo técnico** suspende de una vez la apariencia realista, capas ocultas del convertidor, red azul, flujo verde y ruta seleccionada, sin perder los ajustes anteriores; vuelve a pulsarlo para recuperarlos.
- **Rayos X y caras estrictas:** el convertidor filtra el cobre base y el resaltado por la cara física o de referencia. Rayos X apagado no dibuja las capas internas. Incluso Red completa se ajusta a esta regla; Ambas caras permite revisar el frente y reverso en paralelo. Rayos X se activa inicialmente y permanece bajo control manual.
- **Precisión del dibujo:** las pistas conservan los centros y anchos almacenados. Las uniones y extremos del cobre generado son redondeados; el contorno azul marino se mantiene fino. Sin anchura, altura, huella o profundidad documentada, la representación sigue siendo una estimación. Las capas de referencia no determinan continuidad física.
- **XE Signal Flow / Flujo verde:** sobre una pista o red azul aparece un pulso verde en movimiento, con su propio interruptor (2D, generador 3D y visor 1914 cuando el KiCad está alineado con el modelo). Muestra geometría registrada, no corriente, polaridad, tensión ni dirección eléctrica real. El pulso no añade pistas; cuando la geometría está desconectada puede tener fases locales independientes.
- **XE Point-to-Point:** en 2D o CONVERTIR A 3D, activa Punto a punto y toca dos pads, vías o pistas. Busca una ruta corta usando extremos de tramos de la misma red y vías/terminales pasantes documentados, con tolerancia de redondeo de .002 mm. Muestra los tramos recorridos y su longitud aproximada. Si los puntos son de redes distintas o faltan conexiones geométricas muestra un aviso. Las zonas de cobre, ramales que terminan en medio de un tramo y datos ausentes no se convierten en rutas imaginarias. El resultado no sustituye la medición de continuidad.
- **XE Smart Inspector:** muestra referencias, terminales, redes y recuentos de pistas, vías y zonas presentes en el archivo. Selecciona un terminal del listado para localizarlo. No se deducen tensiones ni valores de componente ausentes.
- **XE Smart Schematic Link:** con un boardview abierto pulsa Comparar esquemático y selecciona el PDF correspondiente. Elige Referencia o Red; al seleccionar U8 (por ejemplo) el sistema busca el identificador completo (no U80), ofrece las coincidencias y, al elegir una, centra y amplía el texto. Pulsa una referencia o etiqueta reconocida del PDF para localizarla en el boardview. Si el PDF es un escaneo, usa OCR página y revisa visualmente las coincidencias; el reconocimiento de escaneos no es garantía de exactitud. No se reconstruyen símbolos o redes que el PDF no contiene. El PDF conserva su renderizado de detalle 4K/zoom.
- Se conservan los bloqueos de interfaz de los dos visores 3D, el exportador GLB, las vistas existentes y la cámara sincronizada de las dos caras. El visor 1914 conserva su modelo KiCad; el nuevo modo técnico, punto a punto e inspector ampliado se aplican al boardview 2D y al convertidor.
- Validación: 43 pruebas automáticas aprobadas, comprobación TypeScript y compilación de producción. No se ha probado visualmente el navegador Windows en este entorno (el ejecutable Chromium no está instalado por completo).

### Corrección de precisión de pads y selección de IC
- El lector KiCad usa el ángulo absoluto de cada pad, perímetros rectangulares, redondos, ovalados, redondeados y los polígonos de cobre personalizados registrados. Los registros de máscara/pasta que no tienen capa de cobre se excluyen de las terminales eléctricas, en lugar de superponerse y capturar el clic.
- El dibujo 2D, el resaltado azul, el hit-testing, el seguimiento de señal y los modelos 3D usan esos mismos perímetros. El contorno de selección de los pads 2D se recorta dentro del cobre y no ensancha los terminales; el pulso verde y las pistas azules mantienen la anchura registrada. Los formatos sin geometría de pad conservan marcadores de referencia, sin afirmar dimensiones no documentadas.
- Verificación específica en la MCU del Xbox 1914: P9, pin 2 (/46), mide 0.85 × 1.9612 mm en la orientación de la placa, separado de los pines 1 y 3. En U8 se descartan ocho registros de pasta/máscara y se reconocen cinco pads de cobre. Seleccionar los cuatro terminales pequeños selecciona su red documentada (+1V8, GND, /46, +3.3V), con toda la geometría registrada.
- Regenerar el GLB o volver a abrir el archivo .kicad_pcb original para recuperar la rotación y los contornos de placas importadas antes de esta actualización. La copia antigua almacenada localmente carece de esos datos y no se reemplaza ni elimina automáticamente. Desde el visor integrado 1914 el botón Boardview 2D carga una nueva versión si solo encuentra la antigua.
- Validación: 48 pruebas automáticas, incluyendo las regresiones reales P9/U8, selección 3D y conservación de los perímetros al reabrir JSON. Compilación TypeScript y producción. Pendiente de comprobación visual en el navegador de usuario.

### Modo Pad compacto (actualización de precisión)
- El indicador de selección azul de cada pad o vía queda separado de su tamaño físico: se dibuja como un punto con contorno azul marino en la ubicación de contacto y no rellena el pad completo. Se limita a 0.18 mm de diámetro, al 55 % de la zona inscrita del cobre y, en pines contiguos, al 55 % de la distancia entre centros; en Boardview 2D nunca supera 10 píxeles CSS, ni al acercarse al máximo. El clic sigue usando toda la geometría real del pad; la red azul y el flujo verde no se acortan.
- El generador 3D y el visor 1914 dibujan también indicadores pequeños (límite físico de 0.18 mm) sin modificar el cobre ni el GLB original. En 3D, hacer clic en un área expuesta de un pad conserva prioridad respecto a una pista seleccionada que lo toca. El cursor sincronizado de las dos vistas se redujo a un indicador fino y el cuerpo del componente ya no adquiere un contorno azul grande al tocar su pin.
- No es necesario volver a importar para activar los marcadores compactos de placas ya guardadas; para preservar las mejoras anteriores de rotación y forma exacta del cobre sí se requiere el archivo original si se importó en versiones antiguas. Tras desplegar, actualiza el navegador con Ctrl+F5 y confirma la indicación «Pad compacto» junto al zoom.
- Validación: 51 pruebas automáticas, incluyendo límites a zoom extremo, pads vecinos con dimensiones antiguas exageradas, selección real de P9/U8 y matrices de los indicadores 3D; TypeScript y compilación de producción correctos. Pendiente de la comprobación visual en el navegador del usuario.

### Pines 3D separados y modo exterior inicial
- El generador preserva los perímetros de cobre explícitos de KiCad. Cuando el archivo solo aporta dimensiones aproximadas o centros, recorta únicamente la representación de los pads superpuestos de una misma capa y deja un pequeño espacio entre sus bordes. Se mantienen los centros, índices, redes y pistas del boardview; no se certifica una geometría física ausente. No se recorta un pad de la otra cara ni se intenta separar centros coincidentes. La sección Precisión y cobertura informa cuántos pads se ajustaron.
- Cada PCB 3D generado o reabierto desde un GLB de XE con boardview incrustado comienza con Rayos X apagado y solo las capas exteriores identificadas activas, desde Superior, Inferior o Ambas caras. El visor 1914 también comienza sin Rayos X. Las capas internas y los planos sin profundidad confirmada siguen disponibles al activar Rayos X manualmente o elegir capas. El GLB exportado conserva toda la información, no elimina capas internas.
- El cursor de la placa usa una cruz fina del navegador en lugar de la mano en 2D y en ambos visores 3D (incluidas las dos caras). Los botones y menús conservan sus cursores normales.
- Validación: 54 pruebas automáticas, incluida una regresión con las dimensiones antiguas del conector real P9, pines finos en las dos caras y filtros iniciales. Comprobación TypeScript y compilación de producción. Pendiente de comprobación visual en el navegador del usuario.

### Pads iluminados de tamaño real — XE Game Viewer
- La selección azul llena el contorno visible completo del pad, sin el límite anterior de 0.18 mm o 10 píxeles. En Boardview 2D, PCB 3D generado y visor 1914 se preserva la forma y el tamaño proporcionados por el archivo; el contorno azul marino se mantiene fino. La selección sigue la cara activa.
- Signal Flow añade un pulso verde de opacidad variable al área del pad/vía seleccionados, incluyendo redes sin tramos disponibles. El pulso no amplía el pad ni cambia su conexión. Las pistas mantienen su animación y la anchura del cobre.
- En archivos antiguos sin perímetros exactos, se usa la misma huella visual separada tanto para el cobre base como para el resaltado y la selección 2D. Los contornos explícitos se mantienen sin alteración. Las dimensiones ausentes siguen siendo estimaciones visuales.
- Se conserva el cursor de precisión, el inicio con Rayos X desactivado y los bloqueos 3D. No se modifica el proyecto XE PCB Simulator.
- Validación: 56 pruebas automáticas; regresión de la huella real de P9 (0.85 × 1.9612 mm), separación de pads vecinos y animación en ambos visores 3D. La comprobación visual en el navegador del usuario sigue pendiente.

### XE PCB INTERCONNECT 3D — Xbox Series 1914
- Desde **XE PCB 3D**, con el mismo acceso, elige **INTERCONNECT 3D**. Los tres GLB originales se visualizan juntos con registro por contactos, modo ensamblado y vista explotada ajustable. Se conserva la vista individual existente.
- 83 contactos: 69 MCU/SOC (P1–P10) y 14 MCU/Power (J5/J3 inferidos). Selecciona una red/pad en 3D o el número/terminal del conector en el panel. El grafo usa redes separadas por placa; las conexiones explícitas o inferidas habilitadas propagan el resaltado azul y flujo verde a las placas relacionadas.
- 62 coincidencias de etiquetas, 18 correspondencias inferidas, 3 discrepancias excluidas. El acoplamiento mecánico y las conexiones inferidas requieren validación física; la separación vertical es ilustrativa. No se simula corriente medida.
- El modo Rayos X empieza desactivado. Red azul / Signal Flow tienen interruptores independientes, se mantienen los pads de tamaño real y el cursor preciso.
- [Documentación técnica](docs/interconnect-1914.md). Validación: 61 pruebas automáticas, comprobación TypeScript, registro de los modelos GLB (MCU 85/87, SOC 134/134, Power 131/131 referencias alineadas) y compilación de producción. Comprobación visual en navegador pendiente.
