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
- No se ha ejecutado compilación de producción: faltan dependencias de npm en el entorno offline. Revisar con `npm ci && npm run typecheck && npm run build`.


## Capas de BoardView
En cada cara se incluye el menú CAPAS para mostrar u ocultar componentes, cobre frontal, cobre trasero, pads, vías/testpoints y contorno. El botón de barra superior alterna capas sincronizadas e independientes. Las redes GND con nombre identificable se dibujan negras con brillo azul marino. Las capas disponibles dependen de los metadatos que el archivo origen proporciona; pistas sin información de cara se ocultan al desactivar una de las capas de cobre.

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
- Se utilizan los segmentos y anchos del PCB, las coordenadas de los pads, capas inicial/final de las vías y el grosor del stackup original. Los aros resaltan centros de pads, el blanco identifica vías y las zonas se representan mediante contornos de los polígonos de cobre rellenos almacenados. Los resaltados tienen grosor visual mínimo, y en modo opaco las pistas externas se elevan ligeramente para superar la máscara. No son una reconstrucción eléctrica inferida ni un cálculo del flujo de corriente.
- Las tres placas incluidas se alinean con sus propios GLB y PCB. Se comprobó la posición de 2,162 pads con el motor nativo pcbnew de KiCad (error menor que 0.005 mm). El seguimiento de red está bloqueado en modelos GLB externos sin vinculación verificada.
- En el visor 2D las capas se colorean por los identificadores o el stackup expresos de la fuente. Si un XZZ no identifica físicamente una capa, aparece gris y puedes asignarla manualmente tras verificarla. No se inventa su posición por su número.

Capturas de la aplicación en ejecución en `docs/` (incluyen seguimiento 3D real).

### Contorno de red
Al seleccionar una pista, su red se resalta en ambas caras del visor 2D con un contorno azul marino fino (0.7 px por lado); se mantiene el color de cobre de cada capa. El visor 3D añade el mismo contorno a los tramos de la red con un grosor proporcional pequeño (máximo 0.035 mm por lado). No modifica el PCB ni la geometría eléctrica original.

### Cámara enlazada y recorrido completo
En **Dos caras**, ambas vistas comparten la posición física y la escala de la PCB. Al mover o acercar desde cualquiera de las caras, la otra ajusta su cámara tomando en cuenta el espejo, la rotación y el tamaño de cada ventana para conservar el cursor correspondiente dentro del área visible. El zoom de rueda mantiene el punto bajo el puntero; el panel contrario se ajusta sin cambiar las coordenadas del cursor. La red seleccionada se dibuja completa en su cara física en modo Dos caras, y en todas las capas registradas en modo de una sola cara, incluso si las capas de otras redes están filtradas. No se completa cobre ausente en los archivos fuente.

### Acceso por contraseña a XE PCB 3D (opcional)

El ZIP maestro es para el administrador y contiene los archivos originales; por eso **no se debe distribuir el ZIP maestro ni publicar un repositorio que contenga los modelos originales** si se quiere limitar su acceso. La instalación inicial sigue sin bloquearse hasta que configures una contraseña.

1. En la carpeta del proyecto, ejecuta `npm ci` y después `npm run protect:3d` desde PowerShell, CMD o una terminal.
2. El proceso compila la aplicación y solicita una contraseña de al menos 12 caracteres (preferiblemente 16 o más aleatorios) y su confirmación, sin mostrar el texto escrito.
3. Publica o comparte **únicamente la nueva carpeta `dist/`**, no `public/`, ni el código fuente completo, ni versiones anteriores que contengan los modelos sin cifrar.
4. Al entrar a XE PCB 3D desde HTTPS o localhost, se pedirá la contraseña. La contraseña no está en el JavaScript, no se transmite a un servidor y no se guarda en el navegador. Se usa PBKDF2-SHA256 (600,000 iteraciones) y AES-256-GCM con sal e IV aleatorios. Los modelos GLB y sus imágenes ortográficas están cifrados en la distribución; se eliminan sus copias públicas sin cifrar de dist. El botón Bloquear 3D o salir de la sección vuelve a cerrar el acceso.
5. Los boardviews KiCad 2D y sus esquemáticos PDF siguen siendo accesibles; sus diseños podrían permitir que alguien genere sus propios modelos si dispone de las bibliotecas. El cifrado protege los archivos 3D suministrados, no impide capturas ni copias por alguien que ya conoce la contraseña. Una contraseña común no permite revocar permisos a usuarios de forma individual; para eso se necesita autenticación y servidor de archivos privado.

Para GitHub Pages con el flujo incluido: usa un repositorio privado que no exponga los originales, configura la variable de Actions `XE_3D_PROTECTED=true` y el secreto de Actions `XE_3D_PASSWORD`. La compilación protegida falla si falta la contraseña; nunca compartas el secreto en el repositorio. Si anteriormente publicaste modelos sin cifrado, una contraseña nueva no protege esas copias antiguas. Publica la distribución cifrada por HTTPS y retira accesos a versiones sin protección donde sea posible.

Para cambiar la contraseña, repite `npm run protect:3d` y vuelve a distribuir solo el nuevo dist. `npm run build` por sí solo genera una versión **sin cifrado**, para trabajo local del administrador.
