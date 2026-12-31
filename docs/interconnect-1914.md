# XE PCB INTERCONNECT 3D · Xbox Series 1914

## Uso
1. En XE Game Viewer, abre **XE PCB 3D** y escribe la contraseña existente.
2. Selecciona **INTERCONNECT 3D**. La primera carga reúne los tres GLB originales y sus datos KiCad.
3. Alterna **Ensamblada / Explotada**; en Explotada ajusta la separación. Puedes rotar, hacer zoom y ver ambas caras mediante los botones Superior/Inferior.
4. Selecciona un contacto en la tabla o toca sus pads/pistas visibles en 3D. Al tocar un cuerpo de conector se abre su selector de pines. El número de pin de la tabla enfoca el contacto MCU.
5. La red azul resalta geometría real documentada en cada boardview. Signal Flow anima el verde por la red y las guías entre placas. Rayos X (apagado al arrancar) muestra capas internas.
6. Desactiva las correspondencias inferidas si quieres usar estrictamente las etiquetas coincidentes. Los conflictos nunca se cruzan. El botón Boardview 2D lleva la selección al visor normal.

## Fuentes y límites
Archivos de origen MCU_Board, SOC_Board y POWER-BUTTON_Board, reconstrucciones KiCad del control 1914 proporcionadas por el usuario. Los GLB y las superficies originales no se modificaron. Las placas están registradas por las coordenadas físicas de los contactos correspondientes; el archivo no contiene un ensamblaje mecánico completo, la altura de separación es ilustrativa. No se simulan voltajes, corriente, continuidad medida o dirección real de corriente. La animación es visual.

- MCU P1–P10 ↔ SOC P1–P10: 69 pares de números de contacto. Los contactos castellados del SOC con varios registros de cobre se agrupan por número.
- MCU J5 ↔ Power Button J3: 14 pares inferidos por huellas 2×7 de 1,27 mm, orden de pines, posición y coincidencias de alimentación/masa. Ambas huellas se modelan como socket en las fuentes; la conexión mecánica y la asignación eléctrica requieren confirmar en hardware. Los 14 enlaces se señalan como inferidos.
- 62 pares con nombre de red coincidente (se normaliza únicamente el prefijo local /SOC_Board/).
- 4 pares MCU/SOC con nombres locales distintos coherentes con los números o señales; inferidos: P1.2, P1.3, P5.8, P5.9.
- 3 discrepancias: P5.11 (/17 frente a /SOC_Board/26), P8.11 (GND frente a GNDA) y P10.4 (/63 frente a /SOC_Board/43). No se propaga la red a través de ellas. No se alteraron las fuentes.
- No se asignan enlaces de antena/coaxiales sin pinout o información de montaje fiable.
- Error RMS de registro plano con los datos originales: SOC ≈0,40 mm (los centros de pads castellados y los de sus contactos planos no son idénticos); Power Button ≈0,00 mm.
- Las redes se identifican por placa + nombre; no se unen por homonimia. El trazado respeta la información de cobre de cada fuente, que puede ser incompleta.
- El acceso conserva el mismo bloqueo local del visor. No es autenticación de servidor ni DRM.

## Validación
`npm run typecheck`, `npm test` y `npm run build`.
