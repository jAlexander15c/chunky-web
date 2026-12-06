# Fase U — implementación y validación local

Fecha: 2026-12-05. Worktree: `pnpm-web`, rama `chore/pnpm`.
La maqueta fue aprobada. El usuario autorizó subir por dev a staging el 2026-12-05; este informe conserva la validación local previa al despliegue. El estado de publicación se registra en docs/CONTEXTO-CLAUDE-FASE-U.md.

## Cambios

- Tailwind v4 mediante `@tailwindcss/vite`, configuración shadcn, alias TypeScript y `cn()` con clsx/tailwind-merge. Tokens de marca en CSS; las hojas existentes permanecen fuera de capas.
- Retirados Chakra, Emotion React/Styled, next-themes, proveedor, color-mode, theme.ts y ajuste Chakra de matcha. Pila actualizada en AGENTS.md.
- `ResponsiveSheet` compartido por carrito, combo, pasta y producto/matcha. Combo/pasta/producto usan Vaul móvil y Sheet de Radix en escritorio, con corte de 768 px. Geometría: máximo 88dvh abajo y 470 px a la derecha; conserva foco, Escape, fondo y scroll modal.
- El carrito mantiene Vaul/Radix en ambos tamaños para no reconectar Yappy, alternando `direction` y desactivando el arrastre en escritorio con `handleOnly`. Pasar a móvil permite arrastrar sin recargar. Es una adaptación técnica del plan de usar Sheet en escritorio, con la presentación aprobada.
- Activity oculta el DOM del carrito después de la animación y libera los efectos modales. El checkout y su pie usan un portal estable fuera de Activity: conservan estado, referencias, claves de reintento y listeners de Yappy incluso ocultos. No se cambió el cálculo de precios, cobros ni contratos del API.
- Se preservó el buscador de admin con `flex-grow: 0` en `.adm-card-head .grow`: la utilidad nueva de Tailwind activaba esa clase heredada y estrechaba el campo.

## Comprobaciones

Con `corepack pnpm@10.34.9`, sin cambiar configuración global:

| Comprobación | Resultado |
| --- | --- |
| Instalación con lockfile congelado | Correcta |
| `pnpm lint` | Correcto |
| `pnpm test` | 189/189, 24 archivos |
| `pnpm exec tsc -b` | Correcto |
| `pnpm build` | Correcto; persiste aviso de chunk mayor de 500 kB |
| `pnpm audit --audit-level=high` | Sin vulnerabilidades conocidas; dependencias sin cambios desde esa revisión |
| `git diff --check` | Correcto |

- **76 comprobaciones de navegador** en una ejecución completa: carrito, combo, pasta, producto y matcha a 1440/390 px; geometría, nombre accesible, foco inicial, Tab, Escape, retorno de foco, scroll, reapertura, fondo, selección y paso al carrito. Verifica identidad del checkout, pie y Yappy. [Resultados finales](../docs/fase-u-local/fase-u-final-browser-results.json).
- **11 comprobaciones de Yappy simulado**: error 503, cierre/redimensionado/reapertura, datos conservados, reintento con la misma clave e importe, una sesión de pago y éxito recibido con el carrito oculto que navega al pedido local pagado. [Resultados](../docs/fase-u-local/resize-payment-results.json).
- **12 comprobaciones de tarjeta y WhatsApp simulados**: selección y efectivo conservados, una creación con clave/importe esperados y destino local del pedido; captura de la URL de WhatsApp sin abrir el servicio. [Resultados](../docs/fase-u-local/other-payments-results.json).
- Arrastre con puntero: el carrito permanece abierto al arrastrar en escritorio; al reducir el mismo carrito abierto a 390 px, arrastrar hacia abajo lo cierra, Yappy sigue conectado con cero desconexiones y se libera el scroll. [Observación](../docs/fase-u-local/resize-drag-observation.md). También se comprobó arrastre de pasta y selección de leche conservada al cambiar de ancho.

Lint, pruebas, tipos y build se repitieron tras el ajuste final de CSS de admin. Los recorridos modales y de pago precedieron a esa regla, que solo afecta `.adm-card-head .grow`.

## Capturas y límites

[44 capturas iniciales](../docs/fase-u-local/comparacion.html): inicio, menú, carrito, combo, pasta, producto, matcha, cotizador sin datos, pedido sin datos y acceso admin/gestión, antes/después a 1440/390 px.

[20 capturas adicionales con datos](../docs/fase-u-local/comparacion-datos.html): cotizador, pedido listo, resumen admin, menú admin con categoría expandida y pedidos de gestión, antes/después a ambos anchos. Los 20 controles de carga y ausencia de desbordamiento horizontal pasaron. [Resultados](../docs/fase-u-local/data-views-results.json). Se repitieron después del ajuste del buscador.

La referencia anterior es el commit `597331fe25ada9938e35637481f3f3829106ca16`, extraído sin `.env*` en una carpeta temporal y servido contra el mismo fixture. La inspección visual conserva composición, tipografías y paleta. Hora y mascota animada pueden variar. Las capturas muestran el viewport; no cubren todas las rutas/operaciones autenticadas. La sesión es ficticia y la analítica web opcional no está simulada.

Quedan pendientes teléfono físico, gestos táctiles, teclado virtual, Safari/iOS, lector de pantalla real y aceptación de staging. Los pagos ejercitan el frontend con API/SDK ficticios; no validan proveedores reales ni el API de producción.

Evidencias y scripts en `docs/fase-u-local`, ignorados por Git: solo permanecen en este worktree.

## Tamaño del build

| Recurso principal | Antes | Después | Antes gzip | Después gzip |
| --- | ---: | ---: | ---: | ---: |
| JavaScript | 944,71 kB | 624,06 kB | 284,69 kB | 198,04 kB |
| CSS | 117,56 kB | 138,38 kB | 21,81 kB | 26,07 kB |
| Suma | 1062,27 kB | 762,44 kB | 306,50 kB | 224,11 kB |

JS: −33,9 % sin comprimir y −30,4 % gzip. Suma JS+CSS: −28,2 % sin comprimir y −26,9 % gzip. Módulos: 2042 → 775. No representa todos los chunks diferidos ni imágenes/fuentes.

## Reproducir

1. Iniciar `node docs/fase-u-local/fase-u-fixtures.mjs` en 3198.
2. Iniciar Vite en 5188 con variables solo de proceso: `VITE_API_BASE_URL=http://127.0.0.1:3198`, `VITE_API_KEY=fase-u-local`, `VITE_MAINTENANCE_MODE=false`, `VITE_YAPPY_CDN_URL=http://127.0.0.1:5188/docs/fase-u-local/mock-yappy.js`.
3. Abrir `http://127.0.0.1:5188/docs/fase-u-local/fase-u-browser.html` en Orca.
4. Ejecutar secuencialmente `verify-fase-u.ps1 -Page <id> -ResultName fase-u-final-browser-results.json`, `verify-resize-payment.ps1 -Page <id>` y `verify-other-payments.ps1 -Page <id>` desde `docs/fase-u-local`.
5. `capture-data-views.ps1 -Page <id>` también necesita la referencia anterior en 5189. No reiniciar el fixture ni modificar código mientras se ejecutan los recorridos.

No hubo pedidos, cobros ni operaciones en Loyverse o bases reales; tampoco mensajes a WhatsApp. No se tocaron los puertos habituales 3100/5173 ni archivos `.env*`. Ver el [relevo](../docs/CONTEXTO-CLAUDE-FASE-U.md) para rutas y estado de los procesos temporales.
