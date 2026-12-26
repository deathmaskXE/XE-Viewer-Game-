# Cobertura de exportación Xbox Series 1914

Geometría exportada desde los archivos .kicad_pcb aportados por el usuario con KiCad 10.0.8. Modelos STEP personalizados del ZIP y biblioteca estándar oficial KiCad 8.0.9. Los archivos .kicad_pcb distribuidos permanecen idénticos a los originales.

Los modelos de la biblioteca oficial KiCad se utilizaron bajo CC BY-SA 4.0 con excepción para diseños electrónicos: https://gitlab.com/kicad/libraries/kicad-packages3D/-/blob/8.0.9/LICENSE.md . No se redistribuye la biblioteca original como colección.

| Placa | Huellas | Referencias de modelo en el PCB | Referencias exportadas |
|---|---:|---:|---:|
| MCU_Board | 173 | 93 | 87 |
| SOC_Board | 162 | 137 | 134 |
| POWER-BUTTON_Board | 211 | 152 | 131 |

## Referencias que el exportador no pudo representar
No se sustituyeron por formas genéricas. Las huellas y su información 2D permanecen en la placa original.

- **MCU_Board**: D221, EG3, U2, U8, EG2, U9
- **SOC_Board**: T2, EG1, EG2
- **POWER-BUTTON_Board**: D6, D15, CR2, D14, D8, D16, D28, D7, D3, D10, D11, CR3, D17, U4, CM1, C6, D18, D4, D5, EG2, D1

El exportador MCU registró dos advertencias de autointersección de contorno en una pequeña región de la geometría exportada; el archivo GLB se creó. No se afirma equivalencia visual de cada detalle con KiCad. También hay huellas sin modelo asociado desde el origen (no se inventaron piezas).
Los GLB son tres placas separadas, no incluyen carcasa ni ensamblaje mecánico completo.
