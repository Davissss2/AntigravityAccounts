# Changelog

All notable changes to the "Antigravity Hub" extension will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.3.88] - 2026-12-22

### Anadido
- **Importacion universal de cuentas mediante Refresh Tokens (`.json` / `.csv` / `.txt` o pegado directo):**
  - **`token-list.parser.ts`:** parser estandar de tokens OAuth de Google compatible con arrays JSON (`[{ email?, refresh_token, alias?, project_id? }]`), wrappers `{ accounts: [...] }` / `{ tokens: [...] }`, archivos CSV/TSV (`email,refresh_token,alias`) y listas planas de `refresh_token` (`1//...`), con deduplicacion automatica.
  - **`account-import.handler.ts`, `account-backup.parser.ts` y `account-import.persistence.ts`:** flujo de importacion modularizado (SRP <= 300 lineas) que resuelve email/perfil automaticamente contra Google OAuth cuando solo se aporta `refresh_token`, genera un `DeviceProfile` aislado por cuenta y soporta asignacion a workflows y refresco en segundo plano.
  - **`extension.ts`, `package.json` y locales (10 idiomas):** nuevo comando `Antigravity Account: Import Refresh Tokens (JSON / CSV / TXT)` (`antigravity-account.importTokens`) y menu de origen en el boton de importacion.

## [0.3.86] - 2026-12-17

### Arreglado
- **Modelos agrupados sin variantes de effort y sin ocultar modelos Gemini:**
  - **`model.utils.ts` y `model-catalog.constants.ts`:** `stripModelEffort()` elimina sufijos `(Low)`, `(Medium)`, `(High)`, `(Med)`, `(Thinking)` y `(Tiered)` para que cada modelo aparezca una sola vez (ej. `Claude Opus 5.5`, `Claude Sonnet 5.5`, `Gemini 3.8 Flash`, `Gemini 4 Hydrogen`, `Nano Banana 3`) sin triplicar filas.
  - **`account-card-balances.utils.ts`:** mantiene todos los modelos reales no internos de `fetchAvailableModels` (Gemini + Claude + GPT) sin recortar a los que solo aparecen en `agentModelSorts`, filtrando `Lite` tambien por `displayName`.

## [0.3.85] - 2026-12-17

### Mejorado y Arreglado
- **Modelos reales desde `fetchAvailableModels`:**
  - **`balance.service.ts`, `model.utils.ts`, `account-card-balances.utils.ts` y `status-bar.provider.ts`:** captura y conserva `displayName`, `isInternal`, `isAgentModel` y `sortOrder` (`agentModelSorts`) devueltos por Google PA, mostrando los nombres y modelos reales del selector del IDE en tarjetas, ajustes y barra de estado en lugar de listas hardcodeadas.
  - **`model-catalog.constants.ts`:** soporte de respaldo para `gemini-4-argon`, `gemini-4-carbon`, `gemini-helium-medium`, `gemini-4-neon-*` y `gemini-4-hydrogen-*`.
- **Cierre automatico del desplegable de modelos solucionado:**
  - **`account.service.ts`:** `haveBalancesMeaningfullyChanged` ignora la deriva del `resetTime` deslizante en modelos al 100%, evitando re-renders completos cada 6-15 segundos cuando no cambia ninguna cuota real.
  - **`webview.client.ts` y `accounts-webview.provider.ts`:** persistencia de desplegables abiertos (`expandedWrappers`) y posicion de scroll (`scrollY`) en `vscode.setState`, mas guardia `_isLeaksOpen` y cierre con tecla `Escape`.
- **Radar de Filtraciones actualizado (`leaks-modal.template.ts`):**
  - Integrado el analisis verificado de binarios: `gemini-helium-medium` (1 match en `language_server.exe`, `raw=0x4d715e8`, `RVA=0x4d721e8`, `VA=0x144d721e8`, `.rdata`), conteos de `gemini-4-neon` (7), `gemini-4-hydrogen` (7), `gemini-4-argon` (5), `gemini-4-carbon` (5) y 0 matches para `Gemini Helium` / `Titanium` / `Krypton` en `app.asar`, UI `main.js`, `agy-desktop-helper.exe` y `agy-desktop-rtc.exe`.
- **UI del panel lateral reorganizada (`sidebar-controls.template.ts`, `sidebar-controls.styles.ts`, `leaks-modal.styles.ts`):**
  - Rejilla 2x2 alineada para Orden, Auto-Switch, Seleccion y Leaks (eliminando el boton duplicado de Refresh y el chip duplicado `All` cuando no hay workflows), sin gradientes genericos ni ruido visual.

## [0.3.84] - 2026-12-15

### Mejorado
- **Notificaciones minimas y sin spam:**
  - **`account.service.ts`:** limitado el aviso `autoRotateNoCandidate` a como maximo 1 cada 10 minutos por cuenta/modelo (evita avisos repetidos cada 6s si no quedan cuentas con cuota) y restringidos los avisos de cuota baja/agotada en escaneos masivos unicamente a la cuenta activa.
  - **`package.json` y `extension.config.ts`:** `lowCreditNotificationsEnabled` desactivado por defecto (`false`) para mantener la experiencia silenciosa salvo que el usuario lo active manualmente.

## [0.3.83] - 2026-12-15

### Mejorado
- **Auto-Switch instantaneo sin sacrificar proteccion anti-bucles:**
  - Reducido el margen de arranque de 20s a **3s** y el enfriamiento post-rotacion de 45s a **8s** en `auto-rotate-guard.service.ts`, manteniendo intactas la verificacion en vivo pre-vuelo, el cooldown estricto y el detector de cambios atascados.
  - Acelerada la verificacion pre-vuelo de candidatos (`PREFLIGHT_STEP_DELAY_MS`: 150ms) y ajustado el circuit breaker solo para bucles reales (3 rotaciones en 2 min o 6 en 10 min, con pausa corta de 5 min y boton inmediato `Resume Now`).
  - Primer sondeo de cuota activa a los ~5s tras arrancar en `extension.ts` para deteccion rapida de cuentas agotadas.

## [0.3.82] - 2026-12-15

### Arreglado
- **Rutas reales de `storage.json` y limpieza de Service Worker `LOCK`:**
  - **`path.utils.ts` y `chat-peer.utils.ts`:** corregida la ruta de `storage.json` a `User/globalStorage/storage.json` (antes escribia/leia un `storage.json` en la raiz del perfil), restaurando la inyeccion real de huella de dispositivo y la recuperacion multi-ventana tras reiniciar.
  - **`state-db.service.ts`:** corregida la ruta de limpieza del archivo `Service Worker/Database/LOCK` en el worker de inyeccion (3 niveles arriba desde `state.vscdb` hasta la raiz de perfil en lugar de `User/`).
- **Estabilidad de arranque, concurrencia y autenticacion:**
  - **`extension.ts`:** anadido semaforo anti-solapamiento (`isActiveTickRunning`) al monitor de 3s para evitar acumulacion de procesos PowerShell/SQLite, eliminada la condicion de carrera en arranque en frio con `lastActiveEmail`, y refresco inmediato de `StatusBarProvider` al cambiar `autoRotateEnabled`/`autoResumeChat` en ajustes.
  - **`accounts-webview.provider.ts`:** `checkNativeAuthMismatch` ya no sobreescribe `_pinnedActiveEmail` con una sesion nativa obsoleta cuando `state.vscdb`/vault ya determinaron la cuenta activa.
  - **`auth.service.ts` y `oauth.server.ts`:** anadidos timeouts `AbortSignal.timeout` a todas las llamadas OAuth (`token`, `tokeninfo`, `userinfo`) y cierre garantizado del servidor local en `finally` para evitar puertos bloqueados o cuelgues indefinidos.
  - **`status-bar.provider.ts`:** corregido desempate `-tiered` usando la clave cruda del modelo y validacion de fechas `resetTime` en el tooltip.

## [0.3.81] - 2026-12-15

### Arreglado
- **Eliminado bucle infinito de auto-cambio de cuentas al reiniciar Antigravity (y crashes derivados):**
  - **Nuevo escudo persistente en disco (`auto-rotate-guard.service.ts` + `auto-rotate-guard.storage.ts`):** persiste atomicamente en `.auto-rotate-guard.json` el historial de rotaciones, cooldowns, firmas de error ya gestionadas y un bloqueo multi-ventana (evitando que `workbench.action.quit` / `taskkill /F` pierdan estado en `globalState` o que dos ventanas disparen cambios simultaneos).
  - **Periodo de gracia al arrancar (20s) y post-rotacion (45s) + Circuit Breaker anti-bucle:** bloquea rotaciones prematuras al abrir Antigravity, detecta cambios atascados donde la cuenta activa no cambio tras reiniciar, y pausa la auto-rotacion 15 minutos con aviso accionable (`Disable Auto-Switch` / `Resume Now`) si se detectan >=2 rotaciones en 3 min o >=4 en 15 min.
  - **Verificacion pre-vuelo en vivo (`auto-rotate-preflight.ts`):** comprueba en tiempo real la cuota (`fetchAvailableModels`) y elegibilidad del candidato antes de cerrar/reiniciar Antigravity; descarta y actualiza cuentas con cache obsoleta al 0%, expiradas o no elegibles sin provocar reinicios en cadena.
  - **Cooldown estricto (`auto-rotate.service.ts`):** `findBestCandidate` ya nunca recae sobre cuentas en cooldown cuando no quedan candidatos frescos.
  - **Aislamiento de errores historicos en chat (`chat-transcript.utils.ts`, `chat-resume.utils.ts`, `auto-rotate.service.ts`):** evalua la frescura del error por su timestamp real (`created_at` / `transcriptMtimeMs`) en lugar del `mtime` del `.db-wal` (que el IDE toca al abrir/cerrar), ignorando errores previos al arranque o a la ultima rotacion. Ademas `handleLiveChatQuotaInterrupt` exige confirmacion en vivo de la API para todas las cuentas (gratuitas y de pago) y `refreshActiveAccountFast` preserva el saldo cacheado ante fallos transitorios de red.
- **Compatibilidad Antigravity IDE 2.10.0 y catalogo de modelos actualizado:**
  - **`state-db.service.ts`:** sincroniza y lee tambien `jetski.onboarding.lastLoginUsername` y `jetski.onboarding.lastLoginIsGcpTos` junto a `agy.onboarding.*`.
  - **`model.utils.ts` y `model-catalog.constants.ts`:** prioridad de coincidencia exacta de clave antes de `-tiered`, y soporte explicito para `gemini-4-neon-*`, `gemini-4-hydrogen-*`, `claude-sonnet-5-5-high/medium/low`, `claude-opus-5-5-high/medium/low` y `gemini-nano-banana-3`.

## [0.3.80] - 2026-12-01

### Arreglado
- **Eliminados falsos positivos de auto-rotacion en cuentas con cuota disponible (incluidas cuentas Ultra/Pro):**
  - **`chat-transcript.utils.ts`:** restringida la deteccion de errores de cuota exclusivamente a pasos `ERROR_MESSAGE` reales del modelo/IDE con frases especificas de agotamiento de cuota (`individual quota`, `baseline quota`, `quota exceeded`, `quota exhausted`, `out of quota`). Ignora por completo pasos `GENERIC`/`TOOL_CALL`/`TOOL_RESPONSE` con `status: ERROR` (como bloqueos de pre-tool hooks tipo `[caveman-quota-guard]`), palabras sueltas (`quota`, `cuota`) y errores transitorios `503`/`429`/`rate limit`.
  - **`chat-wal.utils.ts`:** desactivado el escaneo ciego de subcadenas sobre `.db-wal` para evitar disparos por prompts, codigo o logs que mencionen palabras de cuota.
  - **`account.service.ts` (`handleLiveChatQuotaInterrupt`):** exige verificacion autoritativa contra la API (`refreshActiveAccountFast`) antes de rotar; si Google PA confirma cuota disponible > 0%, aborta la rotacion en lugar de cambiar de cuenta incondicionalmente. Ademas protege cuentas de pago (`ULTRA`/`PRO`/`PREMIUM`/`ENTERPRISE`) contra rotaciones no verificadas ante fallos temporales de red/429.
  - **`auto-rotate.service.ts` (`findBestCandidate`):** prioriza planes de pago (`ULTRA` > `PRO`/`PLUS` > `TRIAL` > `ENT` > `FREE`) como desempate cuando hay varios candidatos con igual cuota disponible.

## [0.3.79] - 2026-11-30

### Mejorado y Arreglado
- **Auto-rotador inteligente sensible al modelo del chat activo (`AutoRotateService`):**
  - Nuevo modulo SRP `src/features/accounts/auto-rotate.service.ts` (<= 300 lineas) que detecta automaticamente el modelo que estas usando en la conversacion activa (`transcript.jsonl`) y monitoriza su cuota real, rotando cuando ese modelo llega a 0% aunque otros modelos (como Flash) sigan al 100%.
  - **Deteccion reactiva instantanea de errores de cuota en chat vivo:** el monitor de 3s detecta errores de cuota/capacidad (429/503/`RESOURCE_EXHAUSTED`/limites de cuota) tanto en `transcript.jsonl` como en `conversations/<id>.db-wal`, verifica cuota y rota de inmediato sin esperar al siguiente ciclo de sondeo.
  - **Seleccion inteligente y proteccion anti-bucles:** descarta candidatos que tambien tengan 0% en el modelo activo del chat y aplica cooldown persistente de 10 minutos por cuenta/modelo para evitar rebotes infinitos entre cuentas.
- **Reanudacion automatica del chat fiable (`continua`):**
  - Arreglado bug critico de configuracion donde `autoResumeChat` se mostraba activado por defecto en la UI (`true`), pero `package.json` y `ExtensionConfig` devolvian `false` impidiendo enviar `"continua"` salvo que el usuario guardara ajustes manualmente.
  - Mejorado `chat-transcript.utils.ts`, `chat-wal.utils.ts`, `chat-peer.utils.ts` y `chat-command-runner.utils.ts`: ignora `SYSTEM_MESSAGE` finales al detectar turnos abiertos, soporta ventanas sin carpeta abierta, elimina race condition en reclamo multi-ventana, amplia reintentos de arranque del iframe Jetski y verifica actividad WAL tras `antigravity.triggerSend` reintentando el envio una vez si el chat no arranco.
- **Indicador en barra de estado:** `StatusBarProvider` muestra indicador `$(sync)` cuando la auto-rotacion esta activa e incluye el estado de Auto-Rotate y Auto-Resume Chat en el tooltip.

## [0.3.78] - 2026-11-26

### Añadido y Arreglado
- **Detección exacta de cuentas No Elegibles (`INELIGIBLE`), tarjeta dedicada y protección contra cambios rotos:**
  - En `BalanceService` y `AccountService`: cuando Google devuelve `free-tier` en `ineligibleTiers` sin `free-tier` en `allowedTiers` (la regla exacta de `out/main.js` que dispara `"Authentication Required"`), la cuenta se marca automáticamente como `INELIGIBLE` guardando el motivo exacto (`ineligibleReason`) y el enlace de verificación (`ineligibleUrl`), incluso si `fetchAvailableModels` responde 100%.
  - En `switchAccountWorkflow`: aborta el cambio antes de reiniciar el IDE si `loadCodeAssist` confirma que la cuenta no es elegible, evitando caer en la pantalla bloqueada de `"Authentication Required / Continue with Google"`.
  - Auto-recuperación: al refrescar o re-autenticar una cuenta `INELIGIBLE` meses después, si Google la desbloquea vuelve automáticamente a `ACTIVE`.
- **Tarjetas estilo `EXPIRED` para `INELIGIBLE`, cuarentena manual y barra de filtros de estado:**
  - En `account-card.template.ts`, `account-card-actions.template.ts` y `webview.styles.ts`: borde discontinuo rojo/coral, insignia `INELIGIBLE` / `NO ELEGIBLE`, banner con el motivo real de Google, botones `Verificar` / `Re-sign in` / `Restaurar` / `Remove` (sin botón azul `Activate` para evitar clics accidentales), y botón discreto en cabecera + selección masiva (`Select`) para marcar o desmarcar cualquier cuenta manualmente en cuarentena.
  - Nueva barra de filtros rápidos de estado (`All` / `Usable` / `Ineligible` / `Expired`) integrada con el filtro de workflow, búsqueda y botón `REFRESH` (al seleccionar `Ineligible` y pulsar `REFRESH` se escanean únicamente tus cuentas no elegibles).
  - En `AccountsWebviewProvider.sortAccounts` y `StatusBarProvider`: cuentas `INELIGIBLE` descienden automáticamente al final junto a `EXPIRED` y se excluyen del contador de cuota sana y de la auto-rotación.

## [0.3.77] - 2026-11-26

### Arreglado
- **Inyección completa del almacén del agente (`writer_id`) y captura real de re-login en Google:**
  - En `AgentVaultReader` y `StateDbService.injectAccountState`: preservación/generación de `writer_id` en el payload `gemini:antigravity` de escritorio (Windows/macOS/Linux), igualando exactamente el esquema nativo de Antigravity 2.8.0.
  - En `extension.ts`, `AccountService.adoptSessionTokens` y `AccountRepositoryImpl.storeTokens`: cuando el usuario vuelve a iniciar sesión con Google desde el IDE, la extensión ahora adopta de inmediato el nuevo `refresh_token` (incluso si el `expiry` en el vault está atrasado) y limpia `scopes` cacheados obsoletos para aprender los nuevos permisos concedidos (como `aicode`), evitando bucles de re-login al reactivar la cuenta.
- **Pre-chequeo de elegibilidad y diagnóstico de scopes al cambiar de cuenta:**
  - En `BalanceService.resolveAccountContext` y `AccountService.switchAccountWorkflow`: comprobación fiel a `out/main.js` (`free-tier` en `ineligibleTiers` sin `free-tier` en `allowedTiers`) y registro claro de scopes/`hasAicodeScope` antes de inyectar, ofreciendo acción directa de verificación o re-autenticación si Google exige consentimiento/verificación.

## [0.3.76] - 2026-11-25

### Arreglado
- **Tarjetas recién refrescadas al 100% ya no saltan al fondo de la lista tras ~40s (dando sensación de desaparición del badge `FREE`):**
  - En `AccountsWebviewProvider.sortAccounts` (`quota` y `default`) y `plan.utils.ts` (`getPlanSortWeight`): las cuentas al 100% ya no desempatan por la fecha deslizante `resetTime` de Google (`ahora + 7 días`, que hundía las cuentas recién refrescadas debajo de cuentas sin refrescar con caché vieja); ahora priorizan planes de pago (`ULTRA` > `PRO` > `TRIAL` > `ENT`) y mantienen orden alfabético natural estable (con `FREE` y `unknown` en el mismo nivel). Las cuentas por debajo del 100% siguen ordenándose por renovación más próxima.
- **Eliminado cuelgue de ~45s en cada re-renderizado del panel:**
  - En `AccountsWebviewProvider._doDetectAndPinActiveAccount`: `getNativeAuthEmail()` deja de bloquear el refresco del panel y pasa a `checkNativeAuthMismatch()` en segundo plano con throttle de 30s.
  - En `AccountService.getNativeAuthSession`: añadido timeout de 800ms por consulta y caché TTL de 30s con deduplicación.
- **Limpieza de avisos i18n en logs:** añadidas claves `commands.refreshBalances.title` y `commands.addAccount.title` en `en.json` y `es.json`.

## [0.3.75] - 2026-11-25

### Arreglado
- **Eliminación de falsos `PRO` en cuentas gratuitas (`Antigravity Starter Quota`) y detección completa de `FREE`:**
  - En `plan.utils.ts`: clasificado explícitamente `Antigravity Starter Quota` (devuelto por Google dentro de `paidTier` en cuentas gratuitas) como `FREE` en lugar de `PRO`/`PREMIUM`; eliminada la regla genérica que asumía cualquier `paidTier` desconocido como de pago; añadidas coincidencias por límite de palabra (`\b`) y detección de cuentas gratuitas cuando `loadCodeAssist` responde sin tier de pago (`allowedTiers`/`cloudaicompanionProject`).
  - En `BalanceService.resolveAccountContext`: añadido fallback automático a `cloudcode-pa.googleapis.com/v1internal:loadCodeAssist` cuando `daily-cloudcode-pa` devuelve respuesta vacía o falla, resolviendo las cuentas que quedaban sin insignia.
  - En `extension.ts`: migración automática `v6` que corrige al arrancar las cuentas previamente guardadas como `premium | Antigravity Starter Quota` a `free`.

## [0.3.74] - 2026-11-25

### Arreglado
- **Auto-reanudación de chat (`continua`) fiable en Antigravity 2.8.0:**
  - En `chat-resume.utils.ts`: corregido el ID de extensión oficial (`google.google-antigravity` en lugar de `google.antigravity`) para esperar su activación real tras el reinicio.
  - En `chat-resume.utils.ts`: enfocado el panel primero (`antigravity.panel.focus`) y añadido reintento con espera inteligente (`runWithRetry`) en `openConversation`, `addContext` y `triggerSend` cuando el iframe de Jetski aún está montando los handlers RPC (`ConnectError: Endpoint .../AddContext not implemented` / `Lexical editor is not found`).
  - En `chat-transcript.utils.ts`: corregida comparación de mayúsculas (`status === 'error'` en lugar de `'ERROR'`) y ampliadas palabras clave de cuota (`individual quota`, `baseline quota`, `limit reached`, `429`).
- **Auto-rotación más resiliente:**
  - En `AccountService.findBestAccountWithQuota`: excluidas también cuentas en estado `ERROR` e `INELIGIBLE`.
  - En `AccountService.triggerAutoRotation`: fallback automático hasta 3 candidatos sanos si el primer candidato falla al refrescar/inyectar credenciales.

## [0.3.73] - 2026-11-25

### Arreglado
- **Persistencia permanente del badge de plan (`ULTRA`/`PRO`/`TRIAL`/`FREE`) tras re-renderizados:**
  - En `AccountRepositoryImpl.getAccountSummaries()` y `AccountSummary`: añadidos los campos `plan` y `planLabel` que antes se omitían en el render completo (`_getHtmlForWebview`), haciendo que el badge desapareciera a los 15-30 segundos tras el refresco automático en segundo plano.
- **Eliminación de errores repetidos `401 Unauthorized` en `userinfo`:**
  - En `AccountService.adoptSessionTokens`: omitida la llamada a `userinfo` cuando el token entrante ya está expirado, evitando ruido cada 15 segundos en los logs y acelerando el polling activo.
- **Diseño 100% responsive en sidebar estrecha y ancha:**
  - En `webview.styles.ts` y `account-card.template.ts`: `workflow-bar` y `bulk-action-bar` con `flex-wrap: wrap` (sin recortes de `Radar Filtraciones` ni scrollbar horizontal), y cabecera de tarjeta/email/badge fluida (`min-width: 0`, `flex-wrap: wrap`, media query `<= 320px`).

## [0.3.72] - 2026-11-25

### Añadido
- **Insignia visual de plan en cada cuenta (`ULTRA`, `PRO`, `TRIAL`, `ENT`, `FREE`) y búsqueda por plan:**
  - Nuevo módulo `src/core/utils/plan.utils.ts`: detección precisa de suscripción desde `paidTier` y `currentTier` de `v1internal:loadCodeAssist` (`g1-ultra-tier` / Google AI Ultra, `g1-pro-tier` / Google AI Pro / Plus, Trial, Enterprise, Free).
  - En `BalanceService.getBalanceInfo`: consulta paralela de `loadCodeAssist` (sin latencia extra) para cuentas sin plan conocido o en refrescos manuales, guardando `plan` y `planLabel`.
  - En `account-card.template.ts` y `webview.styles.ts`: insignia compacta diferenciada por color junto al correo de cada cuenta y soporte de filtrado por plan desde la barra de búsqueda.
- **Importación directa a Workflow elegido y borrado masivo / completo de cuentas en Workflows:**
  - Nuevo módulo `src/presentation/webview/handlers/workflow-actions.handler.ts`.
  - Selector de importación mejorado: prioriza workflows existentes (activo primero) y creación de nuevo workflow antes de `Sin workflow (Todos)`, y reasigna cuentas ya existentes en `Todos` al workflow elegido si se reimportan.
  - Al eliminar un workflow con cuentas, ahora permite elegir entre eliminar solo el workflow o **eliminar el workflow Y borrar permanentemente todas sus cuentas (también de Todos)**; añadida también la opción directa de eliminar todas las cuentas de un workflow.
  - Botón rojo **Borrar (`bulkDeleteAccounts`)** en la barra de selección masiva (`Select`) para eliminar varias cuentas seleccionadas de una sola vez.

## [0.3.71] - 2026-11-25

### Arreglado
- **Deteccion exacta de la cuenta y cuota activa en Antigravity 2.x (OS Credential Vault + `agy.onboarding.lastLoginUsername`):**
  - Creado nuevo modulo desacoplado `src/infrastructure/storage/agent-vault.reader.ts` + `read-cred.ps1` (multiplataforma: Windows Credential Manager `gemini:antigravity`, macOS Keychain, Linux `secret-tool` con cache TTL de 25s).
  - En `StateDbService.readCurrentEmailFromDb` y `readActiveAccountInfoFromDb`: priorizados el almacén real del agente (`gemini:antigravity`) y `google.google-antigravity` (`agy.onboarding.lastLoginUsername`) sobre el antiguo `antigravityUnifiedStateSync.userStatus`. Cuando el usuario inicia sesión manualmente desde los Ajustes de Antigravity, el panel, la barra de estado y el polling de cuota ahora reflejan al instante la cuenta real activa sin quedar pegados a la cuenta anterior ni cruzar tokens caducados.

## [0.3.70] - 2026-11-25

### Arreglado
- **Deteccion exacta de tokens revocados (cero falsos positivos en boton `Re-sign in`):**
  - En `AuthService.refreshAccessToken`: parseo del cuerpo OAuth de Google (`OAuthRefreshError`) para distinguir revocacion permanente (`invalid_grant`, `unauthorized_client`, `invalid_token` en HTTP 400/401) de fallos transitorios de red/5xx.
  - En `BalanceService.getBalanceInfo`: corregido el manejo de rechazos en `Promise.allSettled`, que antes tragaba los errores HTTP 401 y 429 impidiendo clasificar cuentas con token muerto como `TOKEN_EXPIRED`.
  - En `AccountService` (`switchAccountWorkflow`, `refreshActiveAccountFast`, `refreshBalancesWorkflow`, `refreshSingleAccountBalance`, `ensureCredentialsBelongTo`): `AccountStatus.TOKEN_EXPIRED` (que muestra el boton `Re-sign in` en la tarjeta) se asigna unicamente cuando hay certeza absoluta de revocacion/expiracion irrecuperable, evitando falsos positivos por cortes de red.

## [0.3.69] - 2026-11-20

### Arreglado
- **Botón de Re-autenticación Exclusivo para Cuentas Expiradas/Revocadas:**
  - En `account-card-actions.template.ts`: corregido para que el botón "Volver a iniciar sesión" / "Re-sign in" se muestre ÚNICAMENTE en aquellas cuentas cuyo token haya sido explícitamente revocado o expirado (`isExpired` / `TOKEN_EXPIRED`) o requieran consentimiento (`SCOPE_MISSING`). Cuentas activas y sanas (como la activa del usuario con cuota operativa) muestran de nuevo exclusivamente su acción limpia de `Remove` sin inducir a confusión.
  - En `account-card.template.ts`: retirado el icono de re-autenticación redundante de la cabecera en tarjetas sanas, manteniendo la barra limpia y reservando el flujo de relogueo a tarjetas que realmente lo requieren.

### Arreglado
- **Detección y Reparación de Cuentas con Token Revocado/Expirado:**
  - En `AccountService.determineQuotaStatus`: corregida la condición de clasificación para priorizar `TOKEN_EXPIRED` cuando `isAuthError` o `status === TOKEN_EXPIRED`, evitando que se clasifiquen genéricamente como `ERROR` y oculten el estado real del token.
  - En `AccountService.ensureCredentialsBelongTo`: validación estricta de identidad. Se rechaza la inyección de credenciales si el token refrescado no puede verificarse con Google (`candidateOwner` nulo o disconforme), previniendo la inyección de tokens muertos en `state.vscdb` y almacén de credenciales del SO que disparaban el diálogo "Inicia sesión con Google".
  - En `switchAccountWorkflow`: añadido botón interactivo de "Volver a iniciar sesión" (`reAuthenticate`) en las notificaciones de error para re-autenticar de inmediato sin romper cuentas sanas.

### Añadido
- **Botón y Acción Rápida de Sign In / Re-autenticación en Tarjetas:**
  - En `account-card-actions.template.ts`: botón destacado "Volver a iniciar sesión" en tarjetas expiradas, en error y en la cuenta activa (permitiendo restaurar la sesión activa ante revocaciones de Google sin eliminar la cuenta).
  - En `account-card.template.ts`: botón directo de re-autenticación (`.btn-card-reauth`) en la cabecera de cada tarjeta junto al botón de refresco individual.
  - En `webview.styles.ts`: estilos para `.btn-card-reauth`, `.error-badge` y borde punteado en `.account-card.error`.
- **Compatibilidad Multiplataforma Total:**
  - Verificada la persistencia limpia de credenciales tras re-autenticación en Windows (`write-cred.ps1`), Ubuntu/Linux (`secret-tool`) y macOS (`security add-generic-password`).

### Arreglado
- **Corrección de Cuotas en 0% Reportadas como 100%:**
  - En `BalanceService`: en Proto3 JSON, campos numéricos con valor por defecto `0` (como `remainingFraction`) se omiten de la respuesta. La condición anterior `raw === undefined ? 1.0` asignaba erróneamente 100% a cuentas agotadas (0%). Corregido para mapear `undefined` a `0`.
- **Detección Autoritativa de Cuenta Activa desde `state.vscdb`:**
  - En `AccountService.getActiveAntigravityEmail`: invertido el orden de detección para priorizar `state.vscdb` (UnifiedStateSync) sobre la sesión nativa de VS Code. La sesión nativa interactiva mantenía la cuenta antigua en memoria e impedía reflejar el cambio de cuenta en la barra y tarjeta activa del webview.

## [0.3.66] - 2026-11-19

### Cambiado
- **Modularidad Quirúrgica y Regla de Máximo 300 Líneas por Archivo:**
  - Descompuesto `model.utils.ts` (de 331 a 176 líneas) extrayendo catálogo de modelos a `model-catalog.constants.ts`.
  - Descompuesto `account-card.template.ts` (de 414 a 195 líneas) extrayendo parsing de balances y countdown a `account-card-balances.utils.ts` y acciones/tags a `account-card-actions.template.ts`.
  - Descompuesto `account.repository.impl.ts` (de 490 a 288 líneas) delegando gestión de workflows a `workflow.storage.ts` y sincronización CLI a `token-cli.storage.ts`.
  - Descompuesto `chat-resume.utils.ts` (de 765 a 236 líneas) desacoplando escaneo de WAL a `chat-wal.utils.ts`, análisis de transcripts a `chat-transcript.utils.ts` y peers multi-ventana a `chat-peer.utils.ts`.
  - Establecido e integrado estándar de arquitectura y anti-patrón de modularidad (<= 300 líneas por archivo) en Obsidian y reglas del repositorio.

## [0.3.65] - 2026-11-19

### Arreglado
- **Eliminacion de texto CSS residual en cabecera webview:**
  - Corregido fragmento duplicado `.workflow-hidden { display: none !important; }` que se mostraba como texto plano visible sobre la barra de cuentas tras la modularizacion.

## [0.3.64] - 2026-11-19

### Añadido
- **Soporte oficial y disponibilidad de Gemini 4 Neon:**
  - Actualizado el estado de **Gemini 4 Neon** (`gemini-pro-orchestrator-neon`) a modelo oficial en produccion e inferencia.
  - Reconocimiento activo en el catalogo de modelos preferidos para ruteo de agentes, planificacion y ejecucion de subagentes en paralelo.
  - Actualizada la ficha tecnica en el Radar de Modelos con su identificador canonico de ruteo y estado activo.

## [0.3.63] - 2026-11-19

### Arreglado
- **Correccion de falso 0% en modelos tiered y cuentas activas:**
  - Corregido el parsing de `remainingFraction` en `BalanceService`: campos omitidos en la serializacion de endpoints ya no caen a 0% de forma erronea, asignando 100% por defecto a modelos no agotados.
  - Priorizacion del endpoint de staging `daily-cloudcode-pa` como fuente primaria de cuota metrica y fusion inteligente con produccion, garantizando precision en cuentas de consumo y deteccion de Gemini 4 Hydrogen.
- **Interfaz responsiva adaptable a paneles estrechos:**
  - Barra de herramientas con `flex-wrap: wrap` y distribucion flexible en 2x2 para evitar desbordamientos horizontales en paneles laterales estrechos.
  - Truncamiento inteligente con tooltip en contadores de renovacion (`quota-countdown`) previniendo saltos de linea desalineados.

### Refactorizacion
- **Modularizacion arquitectonica de la vista webview:**
  - Desacoplado el archivo monolitico `accounts-webview.provider.ts` (reducido de 6.264 a 2.524 lineas).
  - Creada la carpeta modular `src/presentation/webview/` con responsabilidades separadas:
    - `styles/webview.styles.ts`: Hoja de estilos CSS pura, temas y media queries responsivas.
    - `scripts/webview.client.ts`: Scripts cliente para manipulacion de DOM, drag & drop, atajos y eventos.
    - `templates/modals.template.ts`: Plantillas de dialogos modales (configuracion, confirmacion y radar de filtraciones).
    - `templates/account-card.template.ts`: Renderizado desacoplado de tarjetas de cuenta, barras de progreso y modelos.

## [0.3.62] - 2026-11-18

### Añadido
- **Radar de Filtraciones Antigravity (Leak Radar):**
  - Nuevo botón y panel en la barra de herramientas para consultar modelos filtrados y en pruebas internas.
  - Incorporada la ficha técnica de **Gemini 4 Neon** (`gemini-pro-orchestrator-neon`), descubierto en el binario Antigravity CLI v1.5.11 y Google Cloud Pricing Catalog (modelo orquestador Pro para agentes).
  - Incluido **Gemini 4 Hydrogen** (`gemini-4-hydrogen-sonar`) con integración directa desde la API de staging (`daily-cloudcode-pa`).
  - Mapeo y selección disponibles en el selector de modelos preferidos para Gemini 4 Hydrogen y Gemini 4 Neon.

### Arreglado
- **Recuperación del contador de renovación y cuotas exactas:**
  - Restaurado el cálculo de `nextResetTime` para que todas las cuentas con fecha de renovación futura muestren su tiempo restante (`Renews in Xh Ym` o `<1m`), sin ocultarse en cuentas al 100%.
  - Mecanismo dual de obtención de cuotas en `BalanceService`: consulta en paralelo de producción (`cloudcode-pa`) con proyecto canónico `aicode-consumers` para cuotas 100% reales y tiempos de renovación oficiales, junto con la detección y fusión de modelos de staging/filtrados (`daily-cloudcode-pa`).
- **Refresco proactivo en cambio de cuenta para evitar cierre de sesión:**
  - Forzado el refresco de tokens OAuth antes de la inyección en `gemini:antigravity` y `state.vscdb`, impidiendo que tokens expirados provoquen la pantalla "Continue with Google" / "Authentication Required" al activar cuentas.

## [0.3.60] - 2026-11-18

### Arreglado
- **Compatibilidad con Antigravity IDE 1.107+ en cambio de cuenta:**
  - Corregido el restablecimiento forzado de sesion a pantalla de onboarding ("Inicia sesion con Google") al activar cuentas.
  - Inyeccion dual requerida en el topico Protobuf `antigravityUnifiedStateSync.oauthToken`: adicion de `authStateWithContextSentinelKey` (`state: signedIn`) junto a `oauthTokenInfoSentinelKey`.
  - Extraccion selectiva de entradas en `parseTokensFromBase64` y `extractEmailFromUserStatus` mediante escaneo por clave sentinel (`extractTopicEntry`), tolerando mensajes Topic con entradas multiples.
  - Propagacion de `projectId` y directivas TOS al contexto unificado de autenticacion del workbench.


## [0.3.59] - 2026-11-16

### Arreglado
- **Eliminacion total de la restriccion y estado INELIGIBLE:**
  - Suprimida por completo la comprobacion de `ineligibleTiers` y los falsos positivos que vaciaban los saldos a 0% en cuentas perfectamente sanas.
  - Desbloqueado el cambio y activacion manual en todas las cuentas: el usuario puede pulsar Activar libremente en cualquier cuenta sin impedimentos.
  - Retirados el distintivo rojo, el banner de advertencia y las restricciones de interfaz, restaurando la visualizacion completa de modelos y cuotas reales.
  - Implementada migracion automatica al iniciar para restaurar a estado activo cualquier cuenta previamente marcada como inegible.
- **Sincronizacion robusta de la cuenta activa en tiempo real:**
  - Lectura resiliente en `state.vscdb` combinando `userStatus` con `AGY_GLOBAL_STATE` (`agy.onboarding.lastLoginUsername`) para reflejar con exactitud la cuenta mostrada en los Ajustes de Antigravity.
  - Ampliado el timeout de resolucion de sesion nativa (`antigravity_auth` / `google`) a 2000ms para evitar caidas prematuras al cache antiguo.
  - Sincronizacion bidireccional inmediata del pin activo sin dejarlo anclado a cuentas antiguas.

## [0.3.58] - 2026-11-16

### Arreglado
- **Botón de inicio de sesión y reactivación automática en cuentas no elegibles:**
  - Añadido el botón de "Volver a iniciar sesión" directamente en las tarjetas de cuentas no elegibles.
  - Abre el flujo OAuth con `login_hint` fijado para esa cuenta específica, permitiendo solventar en el navegador cualquier verificación pendiente de Google.
  - Tras el login, se comprueba en el acto la elegibilidad y cuota real con `loadCodeAssist`: si Google ha levantado la restricción, la cuenta pasa automáticamente a estado activo y recupera sus saldos.
- **Arreglo definitivo del botón de eliminar (Remove):**
  - Eliminado el diálogo modal que quedaba bloqueado o sin responder detrás del webview en determinados entornos de Windows.
  - Sustituido el filtrado de cuentas por comparación insensible a mayúsculas (`isEmailMatch`) y saneamiento en `SecretStorage`.
  - Refresco inmediato de la interfaz tras pulsar eliminar para que la tarjeta desaparezca sin recargas manuales.
- **Ajuste universal y portabilidad entre distintos equipos:**
  - Búsqueda resiliente de la base de datos `state.vscdb` comprobando variantes de carpeta (`Antigravity IDE` y `Antigravity`) en Windows, macOS y Linux.
  - Incorporado fallback transparente con `cmdkey` en `write-cred.ps1` para actualizar las credenciales del agente en equipos Windows con directivas restrictivas o modo de lenguaje restringido donde `Add-Type` no puede compilar.
  - Si una cuenta carece de tokens en el equipo actual (por sincronización de ajustes sin contraseñas), al intentar activarla se presenta directamente la opción de iniciar sesión.

## [0.3.57] - 2026-11-13

### Arreglado
- **Detección inmediata de la cuenta activa en el IDE:**
  - Priorización del proveedor de autenticación en vivo (`antigravity_auth` / `google`) frente a lecturas estáticas de `state.vscdb` en disco, asegurando sincronización en tiempo real (~0ms) tras cambios interactivos de sesión.
  - Sincronización precisa entre la barra de estado inferior, el selector de cuentas y los ajustes de Antigravity.
- **Desbloqueo del cambio de cuenta y eliminación del aviso falso de 'token missing':**
  - Eliminado el bloqueo estricto por comprobación de `aicode` en cuentas de Google estándar, permitiendo el cambio fluido e inyección de credenciales.
  - Implementada la migración v5 en `migrateAndSanitizeStorage` para restaurar automáticamente a estado activo todas las cuentas marcadas erróneamente como `scope_missing`.
- **Detección real de cuentas no elegibles y fin a los falsos 100%:**
  - Detección profunda en `resolveAccountContext` a través de `loadCodeAssist` inspeccionando `ineligibleTiers` y `upgradeSubscriptionUri` (`why-am-i-ineligible-for-a-google-one-ai-plan`).
  - Si una cuenta restringida devuelve cuota ficticia al 100%, se limpia el saldo a 0% y se marca con estado `INELIGIBLE`.
  - Distintivo rojo `No elegible`, banner explicativo para reactivación en navegador y filtrado inmediato desde el buscador tecleando `no elegible` o `ineligible`.
- **Saneamiento de tokens vencidos en cambio de cuenta:**
  - `ensureCredentialsBelongTo` refresca preventivamente el `accessToken` mediante `refreshToken` cuando ha caducado, evitando inyectar credenciales inactivas.

## [0.3.56] - 2026-11-11

### Arreglado
- **El cambio manual de cuenta ya no se revierte solo:**
  - Al cambiar manualmente de cuenta (incluso si está al 0% o agotada), se guarda un bloqueo temporal persistente (*hold*) de 15 minutos en `globalState` que sobrevive al reinicio/recarga de la ventana del IDE.
  - El monitor rápido (`Fast Monitor`) y la auto-rotación respetan este bloqueo y pausan el cambio automático con el registro `Auto-rotation paused: ... was selected manually`.
  - El bloqueo se libera automáticamente si la cuenta recupera cuota antes de expirar el tiempo.
- **Fin al bucle de tokens y errores 401 Unauthorized:**
  - Se eliminó la condición ciega en la sincronización de tokens que comparaba hashes y sobrescribía tokens frescos recién refrescados en `SecretStorage` con credenciales caducadas de `state.vscdb`.
  - La sincronización ahora solo escribe si el token entrante es estrictamente más reciente (`expiresAt` mayor y vigente) o si aporta un `refreshToken` ausente.
  - Blindaje estricto en el repositorio: los `refreshToken` nunca se sobrescriben con cadenas vacías o valores nulos, ni en `SecretStorage` ni en los tokens CLI exportados.
  - `adoptSessionTokens` fusiona de manera segura las credenciales de la sesión activa con el `refreshToken` persistente.

## [0.3.55] - 2026-11-11

### Añadido
- **Soporte nativo para Remote SSH y servidores Linux headless:**
  - Compatibilidad completa en sesiones remotas donde no existe `state.vscdb` ni llaveros de escritorio (DBus / GNOME Keyring).
  - Lectura e inyección directa en el almacenamiento standalone del agente (`~/.gemini/jetski-standalone-oauth-token`) y sincronización con cuentas CLI (`~/.gemini/antigravity-cli/`).
  - Detección precisa de sesiones remotas con la API oficial de VS Code (`vscode.env.remoteName`).
  - Generación dinámica de `writer_id` aleatorio y permisos estrictos (`0o600` / `0o700`) para proteger los tokens OAuth en sistemas compartidos.
  - Reinicio seguro del agente `agy --hub` acotado exclusivamente a los procesos del usuario actual.
  - Añadido `extensionKind: ["workspace", "ui"]` en el manifiesto para ejecución remota en sesiones SSH.
  - Agradecimiento especial a [@Dinod-Methnula](https://github.com/Dinod-Methnula) (PR #1).

## [0.3.54] - 2026-11-10

### Arreglado
- **En Ubuntu/Linux el cambio de cuenta no cambiaba el chat.** La extensión guardaba la credencial del agente con el nombre de Windows (`gemini:antigravity`), pero en Linux el agente la busca como dos atributos separados: `service=gemini` y `username=antigravity`. Se escribía una credencial que nadie leía, así que el panel cambiaba y el chat seguía gastando la cuota de la cuenta anterior. Ahora se escribe en la clave correcta (y también en la anterior, por compatibilidad) y se comprueba leyéndola de vuelta.
- Al reiniciar el IDE desde la extensión en Linux/macOS se perdía el entorno de la sesión gráfica. Sin `XAUTHORITY` o `XDG_CURRENT_DESKTOP`, el IDE podía no arrancar o mostrar el aviso de que no encuentra el llavero de claves. Ahora se recuperan esas variables antes de relanzar.
- El reinicio abría otra instalación si tenías dos copias de Antigravity: se relanza el mismo binario que está en ejecución.
- Se detiene el proceso del agente (`agy --hub`) de forma más fiable, para que lea la credencial nueva.

### Notas
- Un único paquete universal: el mismo archivo funciona en Windows, Linux y macOS, y elige el método adecuado en cada sistema (Administrador de credenciales, llavero de macOS o libsecret).
- Eliminados los scripts que generaban paquetes por plataforma.

## [0.3.53] - 2026-10-29

### Arreglado
- Si la IA ya había terminado y la cuenta se agota después, al cambiar de cuenta se abre el mismo chat pero **no** se escribe «continua». Antes bastaba con que el último movimiento del chat fuera de hace menos de 45 segundos, aunque el trabajo estuviera acabado.
- Ahora se mira si la conversación quedó a medias: el modelo esperando una herramienta, una herramienta terminada sin respuesta, o tu mensaje sin contestar. Solo en ese caso se reanuda sola.

## [0.3.52] - 2026-10-29

### Arreglado
- El orden de las cuentas no coincidía con lo que enseña cada tarjeta: una cuenta con tu modelo al 0% se colocaba como si tuviera el 100%, solo porque otro modelo distinto seguía lleno. Ahora se ordena por el mismo porcentaje que ves en la tarjeta.
- «Cuota restante» y «Tiempo de recarga» usan también ese mismo número y la misma fecha de recarga, así que el orden ya no se contradice con lo que pone la tarjeta.
- Las cuentas caducadas o con error quedan siempre al final, sin mezclarse con las agotadas.

## [0.3.51] - 2026-10-29

### Arreglado
- Al cambiar de cuenta se abría un chat que no era el tuyo. Se buscaba en una carpeta antigua y sin mirar el proyecto que tenías abierto. Ahora se reabre el chat del proyecto en el que estás; y si no se puede saber con seguridad, se deja el que Antigravity ya tenía abierto.
- El "continua" no se escribía: solo se pulsaba enviar con la caja de texto vacía. Ahora se escribe el mensaje y después se envía.

## [0.3.50] - 2026-10-29

### Arreglado
- Al cambiar de cuenta se cerraba la conversación: ahora se vuelve a abrir el mismo chat.
- Si la IA se quedó a medias porque se acabó la cuota, al volver se le escribe "continua" para que siga sola.
- El reanudado automático que había antes no llegaba a ejecutarse; ahora sí.

## [0.3.49] - 2026-10-29

### Arreglado
- El chat en el que estabas trabajando desaparecía al cambiar de cuenta. Ahora Antigravity lo reabre con lo que tuvieras escrito.

## [0.3.48] - 2026-10-28

### Mejorado
- El cambio de cuenta funciona igual en Windows, macOS y Linux.

## [0.3.47] - 2026-10-28

### Arreglado
- Los créditos se gastaban en la cuenta anterior aunque el panel mostrara la nueva. Ahora el cambio es real.
- La pantalla de Ajustes de Antigravity podía seguir enseñando la cuenta vieja.

## [0.3.46] - 2026-10-28

### Arreglado
- Ajustes de Antigravity mostraba una cuenta distinta a la que estaba activa.

## [0.3.45] - 2026-10-28

### Mejorado
- Cambiar de cuenta ya no abre ninguna ventana de Google. Solo se abre si tú pulsas "Re-sign in".

## [0.3.44] - 2026-10-28

### Arreglado
- Al pulsar Activate en una cuenta con las credenciales estropeadas no pasaba nada; ahora avisa.

## [0.3.43] - 2026-10-28

### Arreglado
- La cuota saltaba sola de 100% a 0% sin haber gastado nada.
- Algunas tarjetas enseñaban cuota de modelos que ya no existen.
- Una cuenta podía aparecer con los datos de otra.

## [0.3.42] - 2026-10-28

### Mejorado
- Mensaje más claro cuando las credenciales guardadas no son de esa cuenta.

## [0.3.41] - 2026-10-28

### Arreglado
- El panel tardaba varios segundos en aparecer al abrirlo.

## [0.3.40] - 2026-10-28

### Arreglado
- Después de cambiar, el panel seguía marcando como activa la cuenta anterior.

## [0.3.39] - 2026-10-28

### Arreglado
- La tarjeta decía 100% mientras el IDE decía que la cuota estaba agotada.

## [0.3.38] - 2026-10-28

### Fixed
- **Refresco de Una Sola Cuenta de ~48s a ~2s**:
  - `getActiveAntigravityAccountInfo()` consultaba siempre la sesión nativa de VS Code después de leer `state.vscdb`; esa consulta encadena hasta 8 llamadas secuenciales a `vscode.authentication.getSession()` y bloqueaba cada refresco individual. Trazas reales: click a las `10:53:25` y primera petición a la API a las `10:54:13`.
  - Ahora sólo se consulta la sesión nativa cuando el token persistido falta o caduca en menos de 2 minutos, y siempre con un límite de 1.5s (`Promise.race`). En el caso normal el refresco usa directamente el token de `state.vscdb`.
- **El Escaneo se Quedaba Bloqueado y Ya No Dejaba Volver a Escanear**:
  - Si el escaneo moría sin llegar a su bloque `finally` (cerrar el panel, recargar la ventana, matar el host), los flags `_isRefreshing` / `_isRefreshingProgress` quedaban en `true` para siempre: el botón de refrescar desaparecía y cualquier nuevo escaneo se descartaba silenciosamente.
  - Añadido **watchdog de bloqueo obsoleto** en `refreshBalancesWorkflow`: si el ciclo lleva más de 10 minutos, se libera el candado y se inicia el escaneo nuevo (`Stale refresh lock … Releasing it`).
  - Añadida reconciliación de estado en la webview (`reconcileRefreshProgress`): si se muestra “escaneando” pero ya no hay `AbortController` activo, se limpia la barra de progreso y se vuelve a mostrar el botón de refrescar al re-renderizar.

## [0.3.37] - 2026-10-28

### Fixed
- **Sondeo de Disponibilidad Dirigido al Modelo Preferido**:
  - La cuota real de Google ahora se aplica **por familia de modelo**: la cuenta puede tener `Gemini 3.8 Flash (High)` agotado (*"Individual quota reached… baseline quota will refresh on 11/3"*) mientras otros modelos siguen respondiendo.
  - El sondeo de 0.3.35 usaba siempre un modelo ligero (`gemini-2.5-flash-lite`), que respondía 200 y hacía que la tarjeta siguiera mostrando 100% para un modelo que el IDE bloqueaba.
  - Ahora `BalanceService` recibe `probeModel` (el modelo preferido del panel), lo resuelve contra las claves canónicas devueltas por la API (`resolveProbeModelKey`, vía `getFriendlyModelName`/`normalizeModelKey`) y lo usa como primer candidato del sondeo, incluyendo el alias heredado `-high` como respaldo.
  - Si el sondeo del modelo preferido devuelve 429, sólo se marcan al 0% los modelos de esa misma familia (Gemini o Claude/GPT) y se conserva la fecha de renovación extraída del error; el estado de la cuenta pasa a `DEPLETED` y la rotación automática ya no elige esa cuenta para ese modelo.
  - `probeModel` se propaga en las tres rutas de refresco: comprobación rápida de la cuenta activa, escaneo global y refresco individual de tarjeta.

## [0.3.36] - 2026-10-28

### Fixed
- **Refresco de Cuota Lento por el Sondeo de Disponibilidad**:
  - El sondeo añadido en 0.3.35 podía encadenar hasta tres peticiones de `generateContent` con 15s de timeout cada una, alargando cada refresco hasta 45s adicionales y haciendo que el panel pareciera bloqueado.
  - Reducido a **4s de timeout** y **dos modelos como máximo** (`gemini-2.5-flash-lite`, `gemini-3-flash`), deteniéndose en cuanto hay respuesta concluyente.
  - Los resultados no concluyentes también se cachean 10 minutos, de modo que un mismo problema de red no se reintenta en cada refresco.
- **Error `ENOENT .inject-payload.json` al Cambiar de Cuenta tras Actualizar**:
  - Si el VSIX se actualiza mientras el host de extensiones sigue ejecutándose, el directorio de la versión anterior se elimina y `__dirname` apunta a una ruta inexistente; el cambio de cuenta fallaba con `ENOENT: no such file or directory`.
  - La escritura del payload y del worker ahora está protegida y devuelve un mensaje claro indicando que hay que recargar la ventana para cargar la versión nueva.

## [0.3.35] - 2026-10-28

### Fixed & Core Engine
- **Adaptación Completa al Nuevo Motor de Cuotas de Antigravity 1.107**:
  - A partir de Antigravity 1.107.0 el endpoint `v1internal:fetchAvailableModels` dejó de devolver la cuota real: ahora devuelve únicamente 16 modelos, todos con `remainingFraction: 1` y un `resetTime` sintético de `now + 7 días` (ventana semanal rodante). Cualquier cuenta, gastada o no, se mostraba al 100%.
  - El límite que realmente bloquea el chat (*"Individual quota reached… baseline quota will refresh on …"*) es una cuota de ventana corta que **no** se expone en ese endpoint, por lo que el panel mostraba 100% en cuentas que el IDE rechazaba al instante.
  - Añadida detección explícita del reporte *placeholder* (`isPlaceholderQuotaReport`): cuando todos los modelos vienen al 100% con renovación ≈ `now + 7 días`, la extensión no confía en ese dato.
  - Nuevo **sondeo de disponibilidad real** (`probeAvailability`): una petición mínima de `v1internal:generateContent` (1 token, modelo ligero) reproduce exactamente la comprobación que hace el IDE antes de enviar un mensaje. Si Google responde 429, todos los modelos se marcan al 0%, la cuenta pasa a `DEPLETED` y se conserva la pista de renovación extraída del error.
  - El sondeo se cachea 10 minutos por cuenta y los códigos 403/404 se tratan como no concluyentes para evitar falsos 0% por desajuste de proyecto o modelo no disponible.
- **Purga Definitiva de Claves Zombi en Balances**:
  - `mergeBalancesPreservingResetTime` conservaba indefinidamente los alias heredados `gemini-3.8-flash-high/-low/-medium`, que ya no son devueltos por la API y quedaban congelados al 100%.
  - Ahora se eliminan automáticamente esas variantes cuando existe la clave canónica `gemini-<versión>-flash-tiered`.
- **Detección Fiable de la Cuenta Activa tras el Cambio de Cuenta**:
  - `getActiveAntigravityEmail` y `getActiveAntigravityAccountInfo` priorizan ahora `state.vscdb` (UnifiedStateSync) en lugar de la sesión `vscode.authentication`, que en 1.107 puede seguir devolviendo la cuenta antigua indefinidamente y hacía que el panel mantuviera marcada como ACTIVE una cuenta ya reemplazada.
  - Los tokens en memoria sólo se usan si pertenecen a la misma cuenta que la sesión persistida.
- **Endpoints y Versión Actualizados**:
  - Añadidos los endpoints canónicos `v1internal:retrieveUserQuotaSummary` y `v1internal:retrieveUserQuota` (nuevo modelo de cuota agrupada semanal) y `v1internal:generateContent` para el sondeo.
  - `API.DEFAULT_VERSION` actualizado a `1.107.0` para el `User-Agent` y la metadata de `loadCodeAssist`.

## [0.3.34] - 2026-10-21

### Fixed & Core Engine
- **Eliminación Definitiva del Error `ServiceWorker InvalidStateError` en Webviews**:
  - Eliminada la opción `retainContextWhenHidden: true` en el registro del `WebviewViewProvider` (`extension.ts`). En especificaciones de VS Code/Electron, retener contextos ocultos de barra lateral genera colisiones de ciclo de vida e impide que Chromium registre Service Workers limpios tras recargas o cambios de pestaña.
  - Implementado retardo seguro de handshake (60ms) en `resolveWebviewView` antes de inyectar el DOM masivo, garantizando que Chromium establezca su conexión interna de Service Worker sin cancelaciones de navegación.
  - Añadido mecanismo de auto-recuperación y reintento resiliente en `refresh()` ante `InvalidStateError`.
  - Mejorada la auto-sanación de `PathUtils.repairServiceWorkerIfCorrupted` para purgar logs LevelDB truncados (`LOG` de 0 bytes) provocados por cierres abruptos.

## [0.3.33] - 2026-10-21

### Fixed & Core Engine
- **Corrección Crítica de Salto Falso de Cuota a 0% y Auto-Switch Indeseado (Bug HTTP 429 Rate Limit)**:
  - En la API de Google Cloud, el código de estado HTTP 429 devuelve canónicamente `status: "RESOURCE_EXHAUSTED"` cuando se supera el límite de peticiones por minuto.
  - La extensión interpretaba erróneamente cualquier 429 como agotamiento mensual de la cuota del modelo (`__isDepleted = true`), vaciando los balances y forzando la rotación automática de cuentas en plena sesión cuando la cuenta aún tenía cuota disponible (ej. 86%).
  - Corregido: HTTP 429 se gestiona estrictamente como rate limit temporal (`isRateLimited = true`); se conservan los balances y cuotas existentes sin vaciarlos a 0% y sin forzar rotaciones indebidas.
- **Corrección de Discrepancia 100% vs 0% en Otros Equipos (Eliminación de Endpoint Inconsistente)**:
  - Eliminado el fallback a `cloudcode-pa.googleapis.com` en `FETCH_MODELS_URLS` que en cuentas personales o sin GCP ToS devolvía estructuras vacías o placeholders estáticos de cuota al 100%, provocando alternancias erráticas entre 0% y 100%.
  - Unificado en el endpoint canónico de alta velocidad `daily-cloudcode-pa.googleapis.com` y ampliado su timeout a 8000ms para evitar cancelaciones prematuras por latencia de red.
- **Resolución Instantánea de la Cuenta Activa (Eliminación de Lag al Cambiar de Cuenta)**:
  - Resuelto el retraso de hasta 4 segundos que sufría el editor para detectar la cuenta activa al iniciar o cambiar de cuenta.
  - Reducido el timeout de sondeo de sesión nativa en memoria a 500ms y priorizada la lectura ultrarrápida (<5ms) de la base de datos `state.vscdb` mediante decodificación directa de Protobuf.
- **Empaquetado Autónomo de `sql.js` (Fix `MODULE_NOT_FOUND`)**:
  - `sql-wasm.js` y `sql-wasm.wasm` ahora se integran y copian directamente dentro del directorio `dist/` en el proceso de compilación y empaquetado del VSIX.
  - Garantiza que `StateDbService` funcione de forma 100% autónoma en cualquier instalación sin depender de `node_modules` externos.

## [0.3.32] - 2026-10-20

### Fixed & Core Engine
- **Eliminación Definitiva de Pantalla Negra y Error ServiceWorker InvalidStateError**:
  - Resuelto el bug crítico `InvalidStateError: Failed to register a ServiceWorker: The document is in an invalid state..` que dejaba el panel lateral en negro tras reiniciar, recargar o cambiar de cuenta.
  - Implementada cola de renderizado seguro con semáforo de concurrencia (`_isRendering` y `_renderQueued`) y `debouncedRefresh()`: evita la destrucción y recreación inmediata y continua del iframe de la webview mientras Chromium está registrando el Service Worker.
  - Comprobación de visibilidad de la Webview (`this._view.visible`): nunca se reasigna `webview.html` si el panel está oculto o colapsado; las actualizaciones pendientes se retienen y se dibujan limpiamente al recibir el evento `onDidChangeVisibility`.
  - Gestión limpia del ciclo de vida del Webview con `onDidDispose` para evitar referencias obsoletas o manipulaciones sobre webviews destruidas.
- **Auto-Healing de Caché y Desbloqueo de Service Worker**:
  - Añadida utilidad de autorreparación automática (`PathUtils.repairServiceWorkerIfCorrupted`): detecta y purga bloqueos residuales (`LOCK` huérfanos) en el almacenamiento LevelDB de Chromium (`%APPDATA%\Antigravity IDE\Service Worker\Database`) provocados por cierres abruptos.
  - Añadido comando nativo `antigravity-account.repairWebview` en la paleta de comandos para recuperación en 1 clic.
- **Ampliación de Tiempo de Cierre Seguro a 12s en Worker de Inyección**:
  - Aumentado el margen de espera de salida elegante de Antigravity en `inject-worker` de 5s a 12s para permitir que Chromium e IndexedDB vuelquen y liberen todos sus archivos y bloqueos antes de forzar la terminación.
  - Limpieza preventiva de archivos `LOCK` residuales en el directorio de Service Worker antes de relanzar el editor.
  - Corregido el doble lanzamiento en Linux/macOS donde se ejecutaba el script nohup y el spawn directo simultáneamente.
- **Content Security Policy (CSP) Estricto en Webview**:
  - Incorporada cabecera `<meta http-equiv="Content-Security-Policy">` en el HTML de la webview para cumplimiento normativo con Electron y Chromium moderno, eliminando advertencias y bloqueos silenciosos de scripts.

## [0.3.31] - 2026-10-20

### Fixed & Core Engine
- **Resolución Canónica de Modelos y Purga de Claves Zombi (Fix Discrepancia 100% vs Cuota Real)**:
  - En la API de Google Cloud Code PA (`daily-cloudcode-pa.googleapis.com`), la clave oficial canónica para Gemini 3.8 Flash es `gemini-3.8-flash-tiered`. La clave `gemini-3.8-flash-high` era un alias heredado que quedaba obsoleto congelado al 100% en el almacenamiento.
  - Actualizado `getModelBalanceValue` y `getModelBalanceEntry` en `model.utils.ts` para evaluar y priorizar las claves canónicas con sufijo `-tiered` sobre alias heredados (`-high`, `-med`).
  - Añadida deduplicación canónica en `accounts-webview.provider.ts` y `status-bar.provider.ts`: ante múltiples entradas para un mismo modelo amigable, se toma siempre el valor dinámico real.
  - Migración v4 automática en arranque (`migrateAndSanitizeStorage` en `extension.ts`): purga de forma transparente las claves zombi obsoletas de todas las cuentas guardadas en cualquier ordenador o dispositivo.
- **Corrección Definitiva del Temporizador de Renovación al Refrescar Cuentas Individuales**:
  - Enlazado `mergeBalancesPreservingResetTime` en `refreshSingleAccountBalance`: al pulsar el botón de recarga de una tarjeta individual, se conserva la fecha fija de renovación futura previamente calculada para modelos al 100%, evitando que la ventana deslizante relativa de Google reinicie la cuenta atrás de forma errática.
- **Fijación Determinista del Tiempo de Renovación al Modelo Preferido**:
  - El temporizador de cabecera de la tarjeta vincula su cálculo al `preferredModelData.resetTime`. Si todos los modelos están al 100%, se muestra la renovación del modelo preferido en lugar de tiempos aleatorios de modelos secundarios (como `gpt-oss-120b-medium`).
- **Sincronización Total de la Barra de Estado**:
  - La barra de estado en el pie del editor ahora refleja con precisión la cuota del modelo preferido activo (ej. `3.8 Flash (High): 7%`), en perfecta concordancia con lo que muestra la tarjeta del panel.

## [0.3.30] - 2026-10-20

### Fixed & Core Engine
- **Restauración de Visualización del Tiempo de Renovación en Todas las Cuentas**:
  - Restaurada la visualización del tiempo de renovación (`Renews in ...`) en las tarjetas de todas las cuentas, incluidas aquellas con cuota al 100%, manteniendo la visibilidad completa del ciclo en el panel.
- **Preservación de Fecha Fija en Cuentas al 100% (Prevención de Salto a 59 Minutos)**:
  - Implementado `mergeBalancesPreservingResetTime` en `AccountService`: cuando una cuenta o modelo sigue al 100%, se preserva la fecha de expiración/renovación futura que ya tenía asignada en lugar de sobreescribirla con la ventana deslizante `now + 7 days` que Google genera en cada llamada a la API.
  - La cuenta atrás sigue corriendo de manera fluida y continua sin reiniciarse arbitrariamente a 59 minutos al pulsar refrescar.
  - Se mantiene la prioridad visual inmediata para modelos con cuota consumida (`< 100%`) o que renuevan en lapsos cortos (ej. pocas horas).

## [0.3.29] - 2026-10-20

### Fixed & Core Engine
- **Supresión de Contador Flotante en Cuentas al 100% (Fix Salto Recurrente a 59 Minutos)**:
  - Para cuentas con saldo completo (100%), la API de Google devuelve un timestamp dinámico relativo (`now + 7 days`). Al pulsar refresh tras unos minutos, Google recalculaba `now + 7d`, haciendo que el contador saltara erráticamente de vuelta a 59 minutos.
  - El temporizador de cabecera en `renderAccountCard` ahora se restringe estrictamente a cuentas con consumo real (`value < 100%`), donde la fecha de expiración y regeneración es fija y verídica.
- **Eliminación del Escaneo Progresivo Automático Invasivo**:
  - Eliminado el auto-disparo incondicional de `handleProgressiveRefresh` al abrir el webview (`resolveWebviewView`) y la reanudación automática tras un cambio de cuenta (`pendingRefreshEmails`).
  - El escaneo masivo de cuentas con barra de progreso morada ahora solo se ejecuta bajo demanda explícita del usuario mediante el botón manual de refresco de la cabecera.
- **Limpieza del Estado de Cola en SQLite**:
  - Vaciada la clave `pendingRefreshEmails` en `state.vscdb` al iniciar la vista, impidiendo bucles de refresco residuales entre recargas de la extensión.

## [0.3.28] - 2026-10-20

### Fixed & Core Engine
- **Corrección Definitiva del Scroll y Desincronización del Ratón (UI/UX)**:
  - Eliminado `content-visibility: auto` y `contain-intrinsic-size: auto 140px` en `.account-card`. Esta optimización rompía la proporcionalidad de la barra de desplazamiento en Chromium, haciendo que el ratón se desplazara al fondo mientras el scrollbar se quedaba desfasado arriba.
  - Añadido `overflow-x: hidden` y `max-width: 100vw` en `html` y `body`, suprimiendo la barra horizontal parásita inferior.
- **Monitoreo Reactivo y Rápido de Cuota Activa en Uso**:
  - Reducido el intervalo de sondeo de la cuenta activa en `extension.ts` (15s normal, 10s en uso y 6s en cuota baja) y reducido el throttle en `account.service.ts` a 8 segundos (5 segundos en crítico).
  - Refresco rápido forzado al enfocar la ventana del IDE (`onDidChangeWindowState`), manteniendo la cuota actualizada mientras se chatea o programa.
- **Detección de la Próxima Renovación Real más Cercana**:
  - En `renderAccountCard`, el temporizador de cabecera evalúa la fecha de recarga más cercana (`minDiffMs`) entre los modelos consumidos. Si una cuenta tiene modelos que recargan en pocas horas (ej. 6.3 horas), la tarjeta refleja esa recarga inmediata en lugar de saltar a la ventana semanal de 7 días.

## [0.3.27] - 2026-10-20

### Fixed & Core Engine
- **Restauración del Endpoint de Cuotas Vivas Dinámicas (daily-cloudcode-pa)**:
  - Reestablecido `daily-cloudcode-pa.googleapis.com` como endpoint primario en `FETCH_MODELS_URLS`. Se comprobó empíricamente que `cloudcode-pa.googleapis.com` devuelve cuotas ficticias estáticas al 100% (`remainingFraction: 1`), mientras que `daily-cloudcode-pa` responde en ~300ms con las cuotas reales y dinámicas de uso.
  - Ajustado el timeout a 3500ms en `tryFetchAvailableModels` para evitar caídas innecesarias a fallback.
- **Visualización Incondicional del Tiempo de Renovación**:
  - Eliminada la restricción que ocultaba el contador de renovación cuando el porcentaje marcaba 100%, restaurando la visualización del tiempo de reseteo (`resetTime`) del modelo preferido en la cabecera de cada tarjeta.
  - Si no hay modelo preferido con reseteo, busca automáticamente el siguiente modelo con fecha de renovación válida.

## [0.3.26] - 2026-10-20

### Fixed & Core Engine
- **Switch de Cuentas Fluido y Universal (Fix "Amago" de Activación)**:
  - Eliminado el diálogo modal bloqueante incondicional en el webview provider que cancelaba la activación de cuenta de forma silenciosa e instantánea en máquinas con diferentes locales o cuando la confirmación previa estaba deshabilitada por configuración.
  - Delegación fluida en `switchAccountWorkflow` respetando la preferencia `isConfirmOnSwitchEnabled()`.
- **Búsqueda Insensible a Mayúsculas/Minúsculas en Tokens (Cross-Platform Compatibility)**:
  - Implementada búsqueda insensible a mayúsculas/minúsculas en `getTokens` de `AccountRepositoryImpl`, garantizando compatibilidad total al cambiar de cuenta en cualquier instalación de Windows o Linux sin importar diferencias en la capitalización del email almacenado en SQLite.
- **Rendimiento Ultrarrápido en Refresh de Saldos (Eliminación de Cuelgues por Timeout)**:
  - Priorizado el endpoint de producción `cloudcode-pa.googleapis.com` en `FETCH_MODELS_URLS` con fallback secundario a `daily-cloudcode-pa`.
  - Añadido timeout adaptativo (2.5s para endpoints inestables/daily y 4.5s para producción) en `tryFetchAvailableModels`, eliminando los congelamientos de 7 segundos y errores 503 que bloqueaban la cola de actualización.
- **Fijación Precisa del Temporizador de Renovación (Fix Salto Falso a 7 Días)**:
  - Corregido el cálculo del contador de renovación (`nextResetTime` en cabecera de tarjeta y `getAccountNextRegenTime` en ordenamiento): se prioriza estrictamente el tiempo de reseteo del modelo preferido consumido (`< 100%`).
  - Excluidos los modelos con cuota al 100% que informan fechas de expiración a 7 días vista, impidiendo que el contador de renovación salte erróneamente a 7 días al pulsar refresh.

## [0.3.25] - 2026-10-19

### Fixed & Core Engine
- **Priorización del Endpoint de Cuotas Vivas (daily-cloudcode-pa)**:
  - Establecido `daily-cloudcode-pa.googleapis.com` como endpoint primario en `FETCH_MODELS_URLS` con fallback transparente a `cloudcode-pa.googleapis.com`.
  - Corrige la discrepancia introducida tras la actualización de Antigravity donde `cloudcode-pa` devolvía un `remainingFraction: 1` (100% estático ficticio), restaurando la lectura en tiempo real de los porcentajes y reseteos de Gemini 3.8 Flash y modelos asociados.
- **Recuperación Automática de Token ante Errores 401 (Auth Recovery)**:
  - Implementado reintento y refresco transparente con `refreshToken` ante respuestas HTTP 401 Unauthorized en `refreshBalancesWorkflow`, `refreshSingleAccountBalance` y `refreshActiveAccountFast`.
  - Eliminada la restricción que impedía refrescar el access token de la cuenta activa cuando su sesión expiraba en memoria o disco.
- **Sincronización de Auto-Refresh con Intervalo Configurado (Cache TTL Fix)**:
  - Corregido el conflicto en el ciclo de escaneo periódico y apertura del webview: cuando el usuario define un intervalo de refresco automático (e.g. 15m), el TTL de comprobación se acopla dinámicamente a dicho intervalo en vez del límite de 7 días.
  - Al abrir el panel con auto-refresh habilitado, se evalúan y actualizan progresivamente las cuentas cuyo tiempo transcurrido supere el intervalo fijado.
- **Normalización y Priorización de Modelos Gemini 3.8 Flash**:
  - Incorporados `gemini-3.8-flash-high`, `gemini-3.8-flash-tiered`, `gemini-3.8-flash-medium` y `gemini-3.8-flash-low` en `primaryKeys` de tarjetas para priorizar su cuenta regresiva y reseteo.
  - Limpieza de prefijos `models/` en `normalizeModelKey` y adición de mapeos consistentes para `3.8 Flash (Low)`.
- **Resiliencia ante Rate Limits Multi-URL**:
  - Manejo adaptativo en `tryFetchAvailableModels` que evalúa todos los endpoints configurados antes de activar salvaguardas de rate-limiting (429), evitando detenciones prematuras de la cola de actualización.

## [0.3.24] - 2026-10-14

### Fixed & Packaging
- **Empaquetado Universal Cross-Platform (.vsix universal)**:
  - Generación de paquete VSIX universal (`antigravity-account-0.3.24.vsix`) sin restricción de plataforma (`--target win32-x64`).
  - Corrige el problema de actualización e instalación en distribuciones Linux (Ubuntu/Debian) y macOS, que ignoraban o marcaban como incompatible el paquete exclusivo de Windows.
- **Limpieza de Eventos de Activación en Manifest**:
  - Eliminado el evento de activación redundante `onView:antigravity-account.accountsView` en `package.json`, eliminando el warning de validación del IDE dado que Antigravity/VS Code registra automáticamente la activación de las vistas declaradas en `contributes.views`.

## [0.3.23] - 2026-10-09

### Fixed & Performance
- **Arranque Instantáneo del Banner de Recarga (<10ms)**:
  - Eliminado el bloqueo síncrono previo de resolución de sesión en `handleProgressiveRefresh`, utilizando la caché local en base de datos de la cuenta activa e iniciando la detección pesada en segundo plano.
  - El banner y el cálculo de la cola arrancan de inmediato sin retraso inicial de varios segundos.
- **Cancelación Reactiva Instantánea (0ms)**:
  - Reestructurado `confirmCancel()` en el webview para descartar el modal de confirmación, ocultar el banner de progreso, limpiar temporizadores y restaurar todos los controles de la interfaz en 0ms.
  - Omitido el re-renderizado pesado HTML síncrono de todas las cuentas al abortar el proceso, liberando la interfaz al instante sin dejar el estado colgado en "Cancelando...".
- **Cuenta Regresiva Viva Segundo a Segundo en Pausas Anti-Ban**:
  - Implementado temporizador interactivo en el cliente webview que descuenta segundo a segundo el tiempo de espera anti-ban (`(6s) -> (5s) -> (4s)...`), aportando dinamismo visual y total transparencia del ciclo de seguridad.
- **Selector de Tarjetas Case-Insensitive y Reemplazo Preciso**:
  - Selector con modificador insensible a mayúsculas/minúsculas y fallback mediante recorrido del DOM para garantizar que `accountRefreshDone` localice y actualice con exactitud cada tarjeta al completarse su cuota.

## [0.3.22] - 2026-10-09

### Fixed & UI/UX Redesign
- **Rediseño Premium del Banner de Progreso de Cuotas**:
  - Transformación visual completa con glassmorphism, desenfoque de fondo (`backdrop-filter: blur(12px)`), borde sutil púrpura y brillo reactivo.
  - Añadido punto de actividad dinámico con animación de pulso neón (`.refresh-pulse-glow`) que pulsa en violeta durante escaneo y en ámbar durante pausas de protección.
  - Chip unificado para estadísticas de escaneo (`.refresh-progress-pill`) con conteo (`N / Total`) y porcentaje separados limpiamente.
  - Barra de progreso estilizada (6px, redondeada completa a 999px) con gradiente tricromático (`#6366f1` a `#8b5cf6` a `#ec4899`) y animación continua de brillo deslizante (`progressShimmer`) que garantiza visibilidad de actividad constante.
  - Indicador visual inicial mínimo del 2% al iniciar escaneo para evitar barras vacías o imperceptibles al arrancar.
- **Transparencia en Tiempo Real durante la Protección Anti-Ban**:
  - Incorporado evento en vivo `accountAntiBanWait` que notifica a la interfaz webview los segundos exactos de la pausa anti-ban obligatoria (4s a 8s) y la cuenta próxima a verificar.
  - La interfaz muestra explícitamente el distintivo de protección con cuenta regresiva, eliminando la falsa impresión de bloqueo o lentitud del sistema.
  - Corrección de avance de índice en cuentas evaluadas desde caché, garantizando que la barra y el porcentaje progresen con exactitud sin quedar varados en 0%.
- **Persistencia Robusta de la Cuenta Activa (Active Pin Guard)**:
  - Protegido `_pinnedActiveEmail` en `_doDetectAndPinActiveAccount()` para evitar que un retraso temporal de lectura o sesión vacía en Antigravity sobrescriba con `null` la cuenta activa establecida.
  - Incrementado el timeout de resolución de sesión nativa de 1000ms a 2500ms, evitando pérdidas de estado en momentos de alta carga en el sistema.

## [0.3.21] - 2026-10-09

### Fixed & Responsiveness
- **Cancelación Instantánea de Recarga de Cuotas**:
  - Instanciación inmediata de `AbortController` al pulsar el botón de recarga, evitando que una cancelación temprana quede ignorada por llegar mientras se detectaba la cuenta activa.
  - El retardo anti-ban de 4s a 8s ahora evalúa el estado de aborto de forma inmediata (`options?.signal?.aborted`), despertando en 0ms en vez de esperar el timeout completo.
  - Propagación de `AbortSignal` a `ApiClient.request` y `balanceService.getBalanceInfo`, cancelando peticiones HTTP en vuelo instantáneamente al confirmar la cancelación.
  - El diálogo modal de confirmación de cancelación ahora alterna vistas limpiamente (`cancelPromptView` y `cancelSpinnerView`) sin destruir el DOM con `innerHTML`.
- **Corrección de Conteo en Banner de Progreso (0/0 a 0/N)**:
  - Eliminado mensaje prematuro con conteo cero; la barra de progreso ahora se inicializa directamente con el número total real de cuentas a escanear (ej. `0 / 87 0%`).
  - `showProgressBanner` inicializa explícitamente porcentaje, barra de ancho y etiqueta de correo a estado limpio.
  - Optimizado `_doDetectAndPinActiveAccount()` para auto-capturar sin forzar refresco pesado síncrono previo al flujo progresivo.

## [0.3.20] - 2026-10-09

### Fixed & Performance
- **Detección Instantánea de Cuenta Activa y Auto-Captura Habilitada**:
  - Habilitada por defecto la auto-captura de cuentas (`autoCaptureAccounts: true`) tanto en `extension.config.ts` como en `package.json`, asegurando que cualquier cuenta iniciada directamente en Antigravity IDE se registre automáticamente en el pool de cuentas con sus cuotas y tokens.
  - Priorizada la sesión de autenticación nativa en vivo (`antigravity_auth` y `google`) en memoria en `getActiveAntigravityEmail()` y `getActiveAntigravityAccountInfo()`, eliminando los retrasos de 2.5s al leer disco `state.vscdb` y resolviendo la cuenta activa en <5ms sin congelar la interfaz.
  - Asegurado que `_pinnedActiveEmail` permanezca fijado con la cuenta activa de Antigravity incluso antes de registrarse en base de datos, garantizando que siempre se marque con el distintivo verde **Activa**.
  - El elemento de la barra de estado (`StatusBarItem`) ahora muestra el correo activo directamente en vez de ocultarse si la cuenta aún no figuraba en la base de datos local.
- **Corrección de Recarga de Cuotas y Respuesta Táctil Inmediata**:
  - En `refreshSingleAccountBalance` y `refreshBalancesWorkflow`, las cuentas activas utilizan directamente el token de acceso válido de la sesión nativa de Antigravity en vivo, evitando llamadas erróneas a `refreshAccessToken` que provocaban errores `invalid_grant` (400) y marcaban la cuenta como falsamente expirada.
  - Pase obligatorio de `{ projectId: account.projectId }` en `refreshBalancesWorkflow` a `balanceService.getBalanceInfo`, asegurando la detección precisa de cuotas por proyecto o el fallback canónico `aicode-consumers`.
  - El botón de recarga (`handleRefresh` y `handleSingleRefresh`) ahora proporciona respuesta visual instantánea: activación de spinner (`spinning`), deshabilitación de acciones y despliegue del banner de progreso sin demora perceptible.

## [0.3.19] - 2026-10-08

### Fixed & Stability
- **Fijado Infalible de Cuenta Activa y Cero Lag en Deteccion**:
  - Eliminado el timeout prematuro de 300ms en `getActiveAntigravityEmail()`, reemplazado por lectura asincrona protegida con resolucion segura a `undefined` (en vez de `null`), impidiendo que un retraso de inicializacion de sql.js borre la cuenta activa del estado en memoria o de la base de datos.
  - Implementada precarga proactiva en memoria de `sql.js` en el arranque de la extension (`stateDbService.preload()`) y deduplicacion mediante Promise singleton para evitar inicializaciones paralelas.
  - Añadido fallback de extraccion por expresiones regulares en `extractEmailFromUserStatus()` para decodificar correos en buffers no estandar de `userStatus`.
  - Bloqueo de concurrencia single-flight (`_detectActivePromise`) en `detectAndPinActiveAccount()` para evitar llamadas simultaneas a `state.vscdb`.
- **Correccion de Default Sort y Deteccion de Cuentas con Cuota**:
  - Reestructurado el calculo de cuota en `getAccountQuotaValue()` y `sortAccounts()`: las cuentas con cuota disponible (>0%) ya no se descartan si su estado almacenado era stale `depleted` o si un modelo especifico tenia 0%, priorizando siempre el valor maximo utilizable entre los modelos principales.
  - Las 13 cuentas con cuota se agrupan ordenadas al inicio de la lista por cuota descendente.
- **Boton General de Recarga de Cuentas (REFRESH)**:
  - El boton de la barra de herramientas `[ REFRESH ]` ahora ejecuta directamente la recarga global de cuentas (`handleRefresh()`) sin depender de un select desplegable oculto.
  - Eliminado el re-renderizado destructivo previo de la webview en `handleProgressiveRefresh()`, evitando parpadeos y garantizando que el banner de progreso y los mensajes de actualizacion se muestren de inmediato.

## [0.3.18] - 2026-10-08

### Performance & Ultra-Fast Loading
- **Eliminación Total de Pantalla Negra y Carga Lenta de la Extensión**:
  - `_getHtmlForWebview` optimizado para renderizado instantáneo en Frame 0 (<5ms): eliminadas todas las llamadas bloqueantes a la API de red o de autenticación durante la generación de HTML, utilizando la caché en memoria de `globalState`.
  - `getActiveAntigravityEmail()` en [AccountService](file:///c:/Users/Usuario/Desktop/ac/src/features/accounts/account.service.ts) ahora prioriza la lectura local directa de `state.vscdb` (~3ms sin peticiones de red), resolviendo la cuenta activa en caliente sin demoras.
  - `getNativeAuthSession()` optimizado para resolver directamente desde la etiqueta de sesión en memoria `session.account.label` (0ms), evitando la llamada HTTP a `userinfo` y reduciendo el timeout de respaldo a 800ms.
  - El botón **REFRESH** (recargar cuentas) y la apertura inicial del panel ahora responden de forma inmediata sin congelar la interfaz ni mostrar la barra de progreso bloqueada.

## [0.3.17] - 2026-10-08

### Fixed & Visual Polish
- **Activación Visual y Posicionamiento de Cuenta Activa en el Panel Webview**:
  - Reemplazada la igualdad estricta de strings (`===`) por la utilidad de coincidencia flexible [isEmailMatch](file:///c:/Users/Usuario/Desktop/ac/src/core/utils/account.utils.ts) en todas las comprobaciones de cuenta activa en [AccountsWebviewProvider](file:///c:/Users/Usuario/Desktop/ac/src/presentation/providers/accounts-webview.provider.ts) (`acc.isActive`, `activeAccount`, `getDisplayOrderEmails` y [sortAccounts](file:///c:/Users/Usuario/Desktop/ac/src/presentation/providers/accounts-webview.provider.ts)). Esto garantiza que la cuenta activa reciba el badge verde **ACTIVE**, oculte el botón **Activate** y se posicione siempre como la primera tarjeta de la lista.
  - Resolución inmediata en caliente de la cuenta activa en `_getHtmlForWebview`: si la variable en memoria `_pinnedActiveEmail` no está cargada aún al dibujar el frame, se consulta de inmediato [getActiveAntigravityEmail](file:///c:/Users/Usuario/Desktop/ac/src/features/accounts/account.service.ts), evitando que la webview dibuje las tarjetas sin estado activo.
  - Sanitización de sufijos en etiquetas de cuentas nativas en [AccountService](file:///c:/Users/Usuario/Desktop/ac/src/features/accounts/account.service.ts): eliminación de terminaciones como ` (Google Auth)` o ` (Antigravity Auth)` para asegurar la resolución canónica del correo.

## [0.3.16] - 2026-10-08

### Fixed & Critical Fixes
- **Corrección Crítica de Inyección y Relanzamiento en Windows**:
  - Eliminado el fallo de sintaxis (`SyntaxError: Invalid or unexpected token`) en el worker generado `.inject-worker.js` debido a un escape roto de nueva línea (`split('\n')` en template literal). Ahora se utiliza `String.fromCharCode(10)`, eliminando por completo cualquier riesgo de escape en la compilación.
  - El worker de inyección ahora se ejecuta siempre con éxito, realiza la escritura limpia en `state.vscdb` y relanza Antigravity sin quedarse cerrado.
  - Normalizado el comando de relanzamiento en Windows con PowerShell `Start-Process` entrecomillado con comillas simples para soportar de manera infalible rutas con espacios (`Antigravity IDE.exe`) y desvinculación de `ELECTRON_RUN_AS_NODE`.
- **Sincronización Inmediata de Cuenta Activa (Menú IDE vs Webview)**:
  - `getActiveAntigravityEmail()` ahora consulta prioritariamente la sesión de autenticación nativa en vivo de VS Code / Antigravity (`getNativeAuthEmail()` comprobando proveedores `google` y `antigravity_auth`) antes de recurrir a la lectura estática de la base de datos `state.vscdb`.
  - Persistencia y actualización instantánea de la cuenta activa en la caché del repositorio (`setActiveAccountEmail`) tanto al activar como durante `detectAndPinActiveAccount()`, evitando que se muestren cuentas anteriores desincronizadas en la interfaz webview.

## [0.3.15] - 2026-10-08

### Fixed & Improved
- **Eliminación de Cuenta Fantasma y Validación Estricta de Correo ("146" vs Email)**:
  - Corregido `extractEmailFromUserStatus` en `state-db.service.ts` dando prioridad estricta al campo 7 del Protobuf (email canónico) sobre el campo 3 (ID numérico o nombre corto como "146").
  - Validación con expresión regular en `account.repository.impl.ts` y auto-purga transparente de cualquier cuenta sin formato de email válido (`@`) en `getAllAccounts()`.
- **Estabilidad de UI en Webview (Persistencia de Modal de Settings y Edición de Alias)**:
  - Implementados flags de control de interacción (`_isSettingsOpen`, `_isEditingAlias`) en `AccountsWebviewProvider` para suspender re-renders destructivos del HTML completo mientras el usuario está modificando ajustes o renombrando cuentas.
  - Eventos de ciclo de vida bidireccionales (`settingsOpened`, `settingsClosed`, `aliasEditingStarted`, `aliasEditingFinished`).
  - Temporizador de inactividad de 3 minutos (180s) para el modal de configuración con reseteo automático ante cualquier movimiento o pulsación del usuario.
- **Minimización y Control de Notificaciones**:
  - Añadido el ajuste `antigravityAccount.showNotifications` (desactivado por defecto para una experiencia silenciosa y sin distracciones).
  - Silenciadas las notificaciones intrusivas de auto-captura en segundo plano, colas de refresco y finalización de escaneo cuando el modo verboso está desactivado.
  - Toggle configurable en la interfaz gráfica del modal de ajustes con soporte multiidioma (es/en).
- **Restaura Robusta de Conversación ("continua")**:
  - Ampliado el tiempo de estabilización post-reinicio a 4.5 segundos para permitir la inicialización completa del Language Server y la carga de la conversación previa.
  - Reemplazado el enfoque de panel por `antigravity.openChatView` con cooldown adicional de 2.5 segundos para evitar que el prompt de reanudación se envíe a un borrador vacío.
- **Relanzamiento Directo en Windows**:
  - Añadido retardo de liberación de bloqueo de base de datos de 1.2 segundos y lanzamiento desacoplado directo sin scripts `.bat` intermediarios defectuosos.

## [0.3.14] - 2026-10-08

### Fixed
- **Resolución y Filtrado Estricto de Modelo Preferido (Gemini 3.8 Flash)**:
  - Corregido el mapeo en `getFriendlyModelName` para reconocer y formatear de forma exhaustiva `gemini-3.8-flash-tiered`, `gemini-3.8-flash-high`, `gemini-3.8-flash-med` y prefijos `models/`.
  - Eliminado el fallback arbitrario a `processedModels[0]` que reemplazaba silenciosamente el modelo preferido por Opus o Sonnet cuando una cuenta no tenía cuota disponible o la clave difería.
  - Implementado `getModelBalanceEntry` para resolver con exactitud la cuota y tiempo de regeneración del modelo seleccionado en cada tarjeta.
  - Sincronizado el algoritmo de ordenación `sortAccounts` y la estimación de recarga incorporando las claves primarias de Gemini 3.8 Flash.
- **Relanzamiento Robusto en Linux y DGX Spark (NVIDIA DGX / Ubuntu)**:
  - Corregido el script desacoplado `.relaunch-antigravity.sh` integrando `nohup` y `setsid` para evitar la terminación inmediata del proceso por `SIGHUP` cuando el subshell finaliza en Linux.
  - Añadido soporte automático de flag `--no-sandbox` en entornos de ejecución con privilegios root o contenedores Docker en servidores DGX.
  - Ampliadas las rutas de búsqueda del binario en Linux (`/opt/antigravity/antigravity`, `/usr/local/bin/antigravity`, `which antigravity`).
  - Filtrado estricto en la detección de procesos para no confundir ni terminar procesos genéricos de Node en servidores compartidos.

## [0.3.13] - 2026-10-05

### Fixed
- **Detección Real de Cuotas y Cuentas Agotadas (0% vs 100%)**:
  - En llamadas a Google Cloud Code PA (`fetchAvailableModels`), ahora se inyecta siempre por defecto el proyecto canónico `aicode-consumers` cuando la cuenta no tiene un `projectId` explícito, evitando que Google devuelva un catálogo estático falso con cuotas al 100%.
  - Detección precisa de cuota agotada (`0%`) cuando Google omite `remainingFraction` en Protobuf/JSON.
  - Marcado automático de estado `DEPLETED` (`Agotada`) cuando todos los modelos principales de Gemini están en 0%, preservando el temporizador `resetTime` para mostrar la cuenta atrás exacta de recarga ("Renews in Xd Yh").
  - Filtrado estricto de endpoints de preview/depuración internos (`chat_*`, `tab_*`, `tap_*`) al evaluar la salud y disponibilidad de cuota de la cuenta.
  - Normalización y mapeo completo de `gemini-3.8-flash-tiered` en utilidades de modelos.

## [0.3.12] - 2026-10-05

### Fixed & Optimized
- **Activación Inmediata de Webview (Cero Pantalla Negra)**: Añadido el evento de activación `onView:antigravity-account.accountsView` en package.json. Al iniciar el IDE con el panel visible o hacer clic en el icono, la extensión se inicializa instantáneamente sin esperar a que finalicen las tareas de fondo de `onStartupFinished`.
- **Migración de Storage No Bloqueante & Caché de Flag**: Desacoplada la rutina `migrateAndSanitizeStorage` del ciclo sincrónico de `activate()`. Se añade `MIGRATION_FLAG` y borrado condicional estricto, eliminando más de 800 llamadas IPC redundantes a Windows Credential Manager en cada arranque y eliminando el bloqueo de 60 segundos.
- **Renderizado Instantáneo en Frame 0**: `resolveWebviewView` ahora renderiza el HTML completo del panel de inmediato (< 2ms) con el estado en memoria de `globalState` y la cuenta activa pre-anclada, sin esperar lecturas de disco SQLite ni peticiones de red.
- **Desacoplamiento de Sesión Nativa Asíncrona**: Eliminadas las consultas de red bloqueantes a Google UserInfo de la generación del DOM HTML; la verificación de discrepancia de sesión nativa se ejecuta ahora en segundo plano sin congelar la interfaz.
- **Corrección de Importación**: Corregido error de importación de `ExtensionConfig` en `chat-resume.utils.ts`.

## [0.3.11] - 2026-10-05

### Changed & Fixed
- **Estabilidad de Chat & Auto-Resume**: Eliminado el comando `antigravity.toggleChatFocus` que cerraba la ventana de chat si ya estaba abierta. Desactivada por defecto la reanudación automática (`autoResumeChat: false`) y eliminado el envío accidental de "continua" en cambios de cuenta manuales.
- **Ultra-Fast Quota Refresh**: `fetchAvailableModels` establecido como Estrategia 1 (Primaria) directa. Se eliminan las esperas de timeout de 14s en endpoints legados; cada cuenta se consulta ahora en ~300ms.
- **Anti-Ban Preservado Intacto**: Mantenido estrictamente el ritmo de seguridad "medio medio" (4s a 8s con pausas naturales de 6s-10s cada 8-12 cuentas) para proteger el pool de cuentas contra detección de Google.
- **Refresco Individual Instantáneo**: El botón de recarga de tarjeta individual ya no bloquea toda la interfaz ni destruye el DOM completo, actualizando únicamente la tarjeta seleccionada en menos de 0.5s.
- **Auto-Capture Desactivado**: Desactivada por defecto la monitorización y captura automática de sesiones nativas de VS Code/Google Auth para evitar desincronizaciones y llamadas de red bloqueantes.
- **Renderizado Inmediato Webview**: El panel de cuentas ahora renderiza su vista inicial en frame 0 sin esperar operaciones asíncronas de red, eliminando por completo la pantalla negra/vacía al abrirlo.
- **Acceso Directo a Base de Datos Local**: Detección de cuenta activa revertida a lectura local directa de `state.vscdb` en milisegundos sin latencia HTTP.

## [0.3.10] - 2026-10-05

### Native Antigravity Auth Provider (`antigravity_auth`) & Live Session Auto-Capture
- **Internal `antigravity_auth` Support**: Registered Antigravity IDE's internal auth provider ID (`antigravity_auth`), enabling full real-time detection when users sign in or switch accounts using the native IDE Google Auth menu.
- **In-Memory Live Session Priority**: Introduced `getNativeAuthSession()` to read active sessions directly from IDE memory, eliminating latency and stale readings caused by delayed SQLite disk writes to `state.vscdb`.
- **Verified Account Identity Resolution**: Authenticated sessions automatically resolve canonical Google emails, names, and avatars via Google UserInfo API using the active access token.
- **Autonomous Account Ingestion & Quota Initialization**: Logging in or switching to a new account natively in Antigravity automatically registers the account in the repository, provisions a dedicated `DeviceProfile`, fetches model quotas, and pins it as `ACTIVE`.
- **Automatic Refresh Token Association**: Seamlessly detects and links `refreshToken` from `state.vscdb` as soon as it is flushed to disk, allowing captured accounts to be reactivated seamlessly.
- **Unblocked Direct Activation**: `switchAccountWorkflow` allows activating newly auto-captured accounts immediately while their initial `accessToken` remains valid.

## [0.3.9] - 2026-10-05

### Visual Settings Controls & IDE Session Mismatch Synchronization
- **Expanded Settings Modal**: Exposed full configuration toggles and inputs in the sidebar settings modal:
  - Auto-Capture Native Logins (`autoCaptureAccounts`)
  - Dynamic Adaptive Quota Polling (`adaptiveQuotaPolling`)
  - Chat Auto-Resume on Depletion (`autoResumeChat`)
  - Custom Auto-Resume Prompt (`autoResumePrompt`)
  - Notice Duration Before Switch (`noticeDurationSeconds`: 0s, 3s, 5s, 10s)
  - Confirm Before Switch Dialog (`confirmOnSwitch`)
- **Native Session Mismatch Detection & 1-Click Activation**: Detected when the user logs into Google Auth in Antigravity IDE with an account different from the SQLite injected state in `state.vscdb`. Renders an interactive banner and notification allowing instant 1-click activation to keep Cloud Code and AI models synchronized.
- **Privacy & Documentation Sanitization**: Completely sanitized all documentation, examples, and changelogs to exclusively use generic placeholder emails.

## [0.3.8] - 2026-10-05

### Multi-Account Auto-Capture & VS Code Authentication Integration
- **Real-Time Google Auth Session Detection**: Integrated directly with `vscode.authentication.onDidChangeSessions` and periodic checks (`syncFromAuthenticationSessions`). Logging in with Google accounts inside Antigravity IDE (e.g. `user@gmail.com`, `account2@gmail.com`) is now detected and captured automatically within seconds.
- **Verified Google UserInfo Resolution**: Discovered sessions automatically fetch official email and profile details from Google's UserInfo endpoint, eliminating discrepancies between usernames and full email addresses.
- **SecretStorage Self-Healing Reconciliation**: Added `reconcileOrphanedSecretAccounts()` to scan `state.vscdb` for any accounts existing in encrypted SecretStorage but omitted from ``globalState`.accounts.list`, restoring them on startup with full balance verification.
- **Configurable Auto-Capture Toggle**: Added `antigravityAccount.autoCaptureAccounts` (default: `true`), allowing users and AI agents to enable or disable automatic ingestion of IDE logins.
- **Chat Auto-Resume on Quota Depletion**: Automatically reopens the active chat session and types `continua` only if the assistant was actively executing tasks when quota depleted.
- **New Commands & API**:
  - `antigravity-account.toggleAutoCapture`
  - `antigravity-account.toggleAutoResume`
  - `antigravity-account.reconcileAccounts`
  - `antigravity-account.getConfig`
  - `antigravity-account.updateConfig`

## [0.3.7] - 2026-10-05

### Dynamic Adaptive Quota Polling (< 10% Quota Trigger)
- **Calibrated Accelerated Polling**: Automatically scales polling interval when active account quota drops to critical levels:
  - Critical `<= 10%`: Polls every 8 seconds, ensuring quota exhaustion (0% / 429) triggers auto-switch immediately with zero delay.
  - Low `<= 25%`: Polls every 20 seconds.
  - Normal `> 25%`: Polls every 40-45 seconds to minimize network traffic and API usage.
- **Window Focus Proactive Trigger**: Senses window focus changes (`onDidChangeWindowState`) and automatically refreshes quota if remaining balance is under 15% and at least 8 seconds elapsed since the last check.
- **Strict Anti-Rate-Limit Protection**: Enforces an 8-second safety floor between checks to guarantee zero 429 penalties from Google Cloud Code PA.
- **New Setting**: `antigravityAccount.adaptiveQuotaPolling` (default: `true`).

## [0.3.6] - 2026-10-05

### Claude Sonnet 5.5 & Opus 5.5 Support
- Added comprehensive model normalization and friendly display mapping for Claude Sonnet 5.5 (`Sonnet 5.5`) and Opus 5.5 (`Opus 5.5`).
- Enhanced `availableModelKeysSet` and dynamic Claude sorting to prioritize Sonnet 5.5 and Opus 5.5 in preferred model selection.

### 429 RESOURCE_EXHAUSTED Quota Fix
- Differentiated standard Google rate limits from true quota depletion (`RESOURCE_EXHAUSTED` / `Resource has been exhausted`).
- Account balances and status now transition to 0% and `DEPLETED` on exhaustion, triggering instant auto-switch without stalling.

### Seamless Background Auto-Switch & Manual Refresh
- Eliminated reload confirmation modals (`confirmOnSwitch: false` by default) for completely autonomous account rotation.
- Fixed single-account manual card refresh by bypassing the 30-second cooldown (`force: true`) and ensuring expired tokens refresh proactively.

## [0.3.5] - 2026-10-05

### 🚀 Auto-Capture Native Antigravity Logins
- **Automatic Account Ingestion**: Logging into a Google account natively inside Antigravity IDE now automatically captures and saves the account in the manager without requiring manual OAuth popups or manual data entry.
- **State DB Token & Avatar Synchronization**: Automatically reads OAuth credentials, user status, and profile avatar directly from Antigravity's internal `state.vscdb`, generating plausible device profiles and telemetry seamlessly.
- **Continuous Syncing**: Detects external account changes within 4 seconds and synchronizes refreshed tokens automatically into encrypted SecretStorage.

### ⚡ Fast Active Quota Monitoring & Sub-Second Polling
- **Dedicated Fast Quota Path**: Active account quota is now polled through an optimized direct path (`fetchAvailableModels`) responding in ~200ms without traversing slow sandbox endpoints.
- **Rapid Background Monitor**: Added `antigravityAccount.activeQuotaRefreshIntervalSeconds` (default: 45s, min: 15s) ensuring quota gauges reflect prompt usage in near real-time.
- **Network Resilience**: Implemented `AbortController` timeouts (7s default) preventing stuck network calls on unstable connections.

### 🔄 Intelligent Auto-Switch on Quota Depletion
- **Autonomous Rotation**: Automatically detects when the active account's quota is exhausted (0% / depleted) and switches to the healthy account with the highest remaining credits.
- **Heuristic Ranking**: Ranks candidates based on user-preferred model balances first, followed by total available quota across models.
- **User-Friendly Countdown & Non-Blocking Injection**: Displays a 4-second notification countdown toast allowing cancellation before switching, and supports `skipPrompt` for non-blocking autonomous worker execution.
- **Direct Toolbar Toggle**: Added an Auto-Switch toggle button directly on the extension header bar for instant enabling/disabling.

### 🤖 Programmatic AI API & Automation Commands
- **Public Extension Export**: The extension now returns `AntigravityAccountApi` upon activation, allowing AI agents, MCP servers, and background scripts to inspect and control accounts programmatically.
- **Contributed VS Code Commands**:
  - `antigravity-account.getAccounts`: Returns all registered accounts with balances and statuses.
  - `antigravity-account.getActiveAccount`: Returns currently active account details.
  - `antigravity-account.switchAccount`: Switches accounts programmatically accepting `(email, { skipPrompt })`.
  - `antigravity-account.autoSwitch`: Immediately switches to the best account with available quota.
  - `antigravity-account.refreshActiveQuota`: Triggers an instant fast-path quota reload.
  - `antigravity-account.toggleAutoSwitch`: Toggles or updates auto-rotation configuration.
  - `antigravity-account.syncActiveAccount`: Forces an immediate rescan of Antigravity's active session.

### 🧠 Gemini 3.8 Model Support
- Added model normalization and display mapping for `3.8 Flash (High)` and `3.8 Flash (Med)`.

## [0.3.4] - 2026-09-30

### 🎨 Slim & Ultra-Compact Card Redesign
- **Zero-Height Workflow Badge**: Workflow tags are now placed inline right next to the email address on the exact same line, restoring the original slim card height and eliminating unnecessary vertical bulk.
- **Discreet Unassigned Action**: Accounts without a workflow no longer show bulky dashed buttons; instead, a minimal and subtle `+📁` icon button sits quietly beside the email and highlights on hover.
- **Consistent Proportions**: Preserved original 3-line user information layout (Name + Alias/Refresh, Email + Workflow Pill, Quota Countdown).

### ⚡ Bulk Account Management & Multi-Select System
- **Checkbox-Based Workflow Account Manager**: Clicking `⋮` on any workflow chip now provides a *"Manage accounts with checkboxes"* option that opens a VS Code multi-select dialog listing all accounts (pre-checked if already belonging to the workflow) with real-time fuzzy search.
- **Batch Move & Clear Actions**:
  - *"Move ALL accounts to this workflow"*: Assigns all registered accounts to the workflow in a single click.
  - *"Move uncategorized accounts to this workflow"*: Batch-assigns all orphaned accounts at once.
  - *"Clear accounts from this workflow"*: Unassigns all accounts in bulk without deleting them.
- **In-Webview Bulk Select Mode**:
  - New **"Select"** toggle button in the top control bar.
  - Checkboxes appear on each account card with click-to-select support.
  - Floating bottom action bar displays selected count, *"All"*, *"None"*, *"Move to Workflow..."*, and *"Export Selection"*.

### 📤 Direct Workflow Export (.json)
- Added direct **"Export workflow accounts (.json)"** option to each workflow chip's menu, automatically filtering and generating an encrypted backup named `antigravity-backup-[workflow].json`.

### ⚡ Balanced & Safe Refresh Pacing ("Medio Medio")
- **Calibrated Anti-Ban Delay**: Tuned base delay between accounts to a balanced **4.0s–8.0s** with natural random jitter, and brief 6s–10s micro-pauses every 8–12 accounts. Refreshes are significantly faster while keeping requests well within safe, natural human patterns.

## [0.3.3] - 2026-09-30

### 📁 Workflows & Account Categorization System
- **Custom Workflows / Categorization**: Users can now organize and categorize their Google Antigravity accounts into custom Workflows (e.g., *"Casa"*, *"Trabajo"*, *"Clientes"*, *"Testing"*).
- **Interactive Workflow Navigation Bar**:
  - Horizontal chip/pill bar displayed above account cards: `[Todos (N)] [📁 Casa (X)] [📁 Trabajo (Y)] [Sin categoría (Z)] [+ Nuevo]`.
  - Instant client-side filtering by workflow with smooth animations.
  - Active workflow state is persistently saved across sessions and IDE reloads.
  - Context menu on workflow chips to easily rename or delete workflows (deleting a workflow unlinks accounts safely without deleting the accounts themselves).
- **Account Card Workflow Badges & Assignment**:
  - Each account card now displays an interactive workflow badge (`📁 Casa` or `+ Sin categoría`).
  - Clicking the badge opens a quick picker to reassign the account, unlink it, or create a brand new workflow on the fly.
  - Automatically associates newly logged-in OAuth accounts with the currently active workflow.

### 🛡️ Targeted Workflow-Only Quota Refresh & Safe Scans
- **Workflow-Scoped Refresh**: When a specific workflow is selected, clicking the global Refresh button (`⚡`) only refreshes and scans accounts belonging to that workflow, dramatically reducing API requests and further minimizing any risk of hitting Google rate limits or heuristic triggers.
- **Segment Scans Respect Workflows**: Toolbar segment scans (*"Escanear con cuota"*, *"Escanear sin cuota"*) now exclusively target accounts within the active workflow.

### 📦 Workflow-Aware Encrypted Backup & Import
- **Selective Encrypted Export**: When exporting accounts, users can choose between exporting **all accounts**, exporting only accounts from the **currently active workflow**, or exporting accounts from any individual workflow.
- **Targeted Workflow Import**:
  - During backup import, users are prompted to choose whether to keep original workflows, assign all imported accounts to an existing workflow, or create a new workflow specifically for the import.
  - Backup files store and restore workflow assignments seamlessly across devices with AES-256-GCM encryption.

## [0.3.2] - 2026-09-29

### 🛡️ Enhanced Anti-Ban Protection & Safe Defaults
- **Auto-Refresh Disabled by Default**: `antigravityAccount.autoRefreshEnabled` is now set to `false` by default. Accounts and cached quota data load instantly from local storage on webview open without firing unexpected network requests.
- **Background Periodic Refresh Off by Default**: `antigravityAccount.refreshIntervalMinutes` is now set to `0` (disabled) by default. When enabled by user, it strictly respects `isAutoRefreshEnabled()` and preserves cached balances (`force: false`).
- **Eliminated Aggressive 30-Second Polling**: Removed unconditional 30-second active account polling from the background event loop. Quota depletion checks now only run if `autoRotateEnabled` is explicitly enabled, with a safe 10-minute interval.
- **Account Switch Cooldown**: Added a 5-minute cooldown before requesting balance updates for newly activated accounts to avoid duplicate requests.
- **Dynamic User-Agent**: Replaced static version string in HTTP headers with real-time detection of the installed Antigravity IDE version (`getAntigravityVersion()`).

### ⏳ High-Entropy Randomized Delays & Human-Like Breaks
- **Extended Random Delays**: Increased random delays between account queries from `3s–7s` to **`12s–28s`**.
- **Natural Human Breaks**: Introduced a randomized pause of **15s–35s** every 3 to 6 accounts processed, breaking automated linear patterns and evading Google's bot heuristic detectors.

### ⚡ Non-Blocking Account Switching During Scan & Auto-Resume
- **Interactive Switching During Scan**: The "Activar" (Switch Account) buttons and search bar remain fully clickable and interactive even while an account scan is running in the background.
- **Pending Queue Persistence**: If an account switch is triggered while accounts are being refreshed, the remaining un-scanned account queue is automatically saved to persistent storage.
- **Automatic Resume on Relaunch**: After Antigravity IDE reloads with the new active account, the extension automatically detects the saved queue and seamlessly resumes refreshing from where it left off.

### 🛑 HTTP 429 Safety Brake & Single-Card Debounce
- **Emergency Stop on Rate Limit**: If Google APIs return HTTP 429 (Too Many Requests), the entire scan sequence halts immediately with a native warning, protecting all remaining accounts in the pool from cascaded bans.
- **Single-Card Debounce**: Added a 30-second cooldown per card to prevent button spamming.

## [0.3.1] - 2026-08-25

### 🛠️ Fixed Settings Persistence & Cross-Platform Stability
- **Cross-Platform Settings Save Fix (Linux & Windows)**: Resolved a critical issue where clicking the "Save" button in the Settings modal failed to persist changes or re-render properly across Ubuntu Linux and Windows environments.
- **Configuration Schema Constraints**: Updated `antigravityAccount.refreshIntervalMinutes` schema in `package.json` to allow `minimum: 0` (for Immediate on launch mode) and `maximum: 1440` (for 1 Day interval), eliminating VS Code schema validation rejections.
- **Sequential Configuration Writes**: Replaced parallel `Promise.all` configuration updates with robust sequential execution, preventing write collisions and lockouts on VS Code's global `settings.json`.
- **Instant Language Switching**: Synchronously updated the internal internationalization engine (`I18nService`) locale during settings save, ensuring immediate panel re-rendering in the newly selected language.
- **Enhanced Error Handling & Feedback**: Added comprehensive `try/catch` error handling with detailed logging and native notification toasts (`vscode.window.showInformationMessage`) upon successful settings updates.
- **Internationalization Updates**: Added localized `"settings.saved"` confirmation messages across all 10 supported languages (English, Español, 中文, Português, Français, Deutsch, 日本語, Русский, 한국어, العربية).

## [0.3.0] - 2026-08-24

### 🌌 Brand Identity & Visual Evolution
- **Striking New Extension Logo**: Introduced a futuristic emblem featuring a levitating geometric 'A' monogram with luminous orbital energy rings in electric violet, cyan, and deep purple gradients over an obsidian background.
- **Multi-Theme Customization Engine**: Choose between four curated visual themes directly in Settings:
  - 🟣 **Dark Purple (Original / Default)**: The iconic obsidian `#0c0a17` dark aesthetic with rich `#161327` cards, glowing purple active borders, and emerald indicators.
  - 🖤 **Midnight Black (OLED Pure)**: Deep `#06070a` OLED background with `#0c0e14` minimalist cards and neon cyan highlights.
  - 🌊 **Deep Ocean Blue**: Navy blue `#060c1a` surfaces with sapphire accents.
  - 🪟 **VS Code Adaptive**: Native binding to active editor theme colors (`--vscode-*`).

### 🛠️ Balance & Model Quota Enhancements
- **Accurate Model Quota Matching**: Fixed an issue where legacy model keys (`Gemini 3.7 Flash Tiered`, `Gemini 3.7 Flash`, `gemini-3.7-flash`) failed exact match against formatted balances, showing phantom 0% badges. Bidirectional normalization (`normalizeModelKey`) now guarantees accurate quota extraction across all model variants.
- **Smart Fallback Display**: If a preferred model is not configured on an account, the card automatically falls back to showing the account's best available model instead of an artificial 0% badge.
- **Full Gemini 3.7 Flash & Claude Support**: Native support and friendly names for **Gemini 3.7 Flash**, **Claude Sonnet 4.6**, **Claude Opus 4.6**, **Gemini 3.5 Flash**, **Gemini 3.1 Pro**, and **GPT-OSS 120B**.

### 🎨 UI/UX Polish & Ergonomics
- **Enhanced Card Hierarchy**: Crisp distinction between Account Display Name, custom editable Alias (with pencil trigger), and Google Account email.
- **Renewal Timer Pill**: Dedicated renewal countdown badge with clock icon and live renewal calculation (*"Recarga en 2h 45m"* / *"Disponible ahora"*).
- **Collapsible Model Drawer**: Interactive 1-click model switcher with real-time preview and semantic color gradients (Emerald ≥60%, Amber 20%–59%, Red <20%).
- **Integrated Search Toolbar**: Client-side filtering with search icon and instant clear button (`✕`).
- **Interactive Settings Modal**: Direct theme switching, auto-refresh toggles, and cache duration options with smooth glassmorphism.

## [0.2.6] - 2026-08-17

### Fixed
- **Accurate Quota & Renewal Sorting**: Resolved internal autocompletion token interference in balance calculations, correctly identifying accounts with usable Gemini model quota vs depleted accounts.
- **Renewal Countdown Precision**: Prioritized primary Gemini model reset times, displaying accurate renewal countdowns and "Available now" states.

## [0.2.5] - 2026-08-17

### Added
- **Expanded Internationalization (10 Languages)**: Full native localization support for **English**, **Español**, **中文 (简体)**, **Português (Brasil)**, **Français**, **Deutsch**, **日本語**, **Русский**, **한국어**, and **العربية** (with RTL text support), plus automatic editor language detection.
- **Quota Accounts Counter Badge**: Discreet header counter (`● X/Y`) showing the exact number of accounts with available quota at a glance.
- **Intelligent Renewal-Aware Sorting**: Default sorting (`default`) now automatically organizes accounts into distinct, intuitive priority tiers:
  1. Active pinned account at the top.
  2. Accounts with available quota (> 0%) ordered by highest remaining quota percentage descending.
  3. Depleted accounts (0% quota) ordered by **soonest recharge/renewal countdown** ascending (accounts closest to renewing appear first; accounts already recharged appear at the top of this group).
  4. Inactive, expired, and error accounts grouped at the bottom.
- **Persistent Scan Progress**: The refresh/scan progress banner state is now fully tracked in the backend provider and preserved across tab switches, webview reopens, and focus changes without losing percentage or current account details.

### Fixed
- **Segment Scanning Reliability**: Fixed `hasQuota` evaluation in Webview to accurately match friendly model names (`3.5 Flash (High)`, `Sonnet 4.6`, etc.) and ensure "Scan With Quota" and "Scan Without Quota" segments query live balance data without cache skips.
- **Elapsed Renewal Time Calculation**: Fixed an issue where accounts whose reset time had already passed (`diffMs <= 0`) were assigned infinite duration and sent to the bottom of the list. They are now correctly identified as "Available now" and prioritized for use.
- **DOM Stability During Refresh**: Removed destructive full-DOM rebuilds during progressive scans to ensure smooth, flicker-free single-card updates.
- **Antigravity IDE 2.0 Compatibility**: Resolved legacy `%APPDATA%\Antigravity` path conflict that caused recurring *"Migrate Settings, Keybindings, and Extensions"* prompt on IDE startup.

## [0.2.4] - 2026-06-24

### Fixed
- **Segment Scanning for Unset Global Models**: Fixed a bug where "Scan With Quota" and "Scan Without Quota" segment buttons did not correctly filter accounts when no global preferred model was selected in settings. The scan logic now correctly evaluates each account's specific active/selected model before falling back to the global preference or checking overall model balances.
- **VSIX Untracking**: Corrected Git tracking status for compiled `.vsix` files to prevent uploading compiled extension packages.

## [0.2.3] - 2026-06-12

### Added
- **Sort by Email**: Added options to sort registered accounts strictly by their Gmail address in alphabetical (A-Z) or reverse alphabetical (Z-A) order.
- **Model-Aware Segment Scanning**: Enhanced "Scan segment" functionality so that if a preferred model is selected, "Scan With Quota" and "Scan Without Quota" segments filter accounts based on whether they have quota for that specific preferred model.

## [0.2.2] - 2026-06-12

### Added
- **Periodic Background Refresh**: Implemented an automated background balance refresh that runs every 30 minutes (or based on `refreshIntervalMinutes`), fetching credits for all accounts silently to keep cache data up-to-date and prevent massive sudden refreshes.

### Fixed
- **Google One AI display**: Hidden zero-value credit badges (like `GOOGLE ONE AI 0`) in the sidebar panel and status bar tooltip for accounts without active paid subscriptions.
- **Segment Refresh Scan**: Bypassed the 30-second cooldown for manually triggered refreshes (such as clicking scan segment filters or refresh button) to execute them immediately.
- **Misleading success toasts**: Fixed a bug where skipped refreshes (cooldown active or empty results) still displayed "refreshed successfully" by checking actual execution run status.
- **Active Account Auto-Update**: Unconditionally refresh the active account balance in the background (every 30 seconds) and immediately trigger a balance update when the active account is changed in the IDE.
- **Auto-Rotation Triggering**: Centralized account status calculation so that if the preferred model's remaining percentage drops to 0%, the status correctly becomes `DEPLETED`, triggering auto-rotation to the next healthy account.
- **Instant Preferred Model Update**: Clicking on a model card in any card now immediately sets it as the preferred model, updating the status bar, re-sorting the list, and pinning it to the top.

## [0.2.1] - 2026-06-09

### Added
- **Background Active Account Balance Polling**: Periodically polls the active account's balance in the background (every 30 seconds) if auto-rotation is enabled, ensuring credit depletion is automatically detected.
- **Scanner Segment Warnings**: Provides immediate feedback/warning to the user if they attempt to scan a segment (with quota or without quota) that contains no accounts.

### Fixed
- **Stuck Activation Button**: Fixed a selector issue in `accountSwitchCancelled` that targeted the refresh button instead of the activate button, which left the button stuck in "Activando..." state when switching was cancelled.
- **Independent Activation Fallbacks**: Stored fallback timeouts directly on the button element's dataset to support multiple independent activations without global variable conflict.

## [0.2.0] - 2026-06-08

### Added
- **Custom OAuth Credentials**: Added new configuration options (`antigravityAccount.oauthClientId` and `antigravityAccount.oauthClientSecret`) to use personal developer credentials, avoiding the default 7-day Google OAuth testing token expiration.

### Improved
- **Robust Background Token Refresh**: Enhanced active account status monitoring. Expired active account tokens are now automatically refreshed during background scans.

### Fixed
- **State DB Initialization Parse**: Corrected typescript syntax/compilation issues in `state-db.service.ts` by restoring the class structure.
- **Terminal output masking**: Fixed indentation in `query_db.py` and restricted database reads to only Antigravity-related keys to prevent telemetry/token leaks, while properly masking active tokens.
- **Diagnostic tool**: Imported the missing `sys` library in `analyze.py`.

## [0.1.9] - 2026-06-05

### Added
- **Cooldown Auto-Queue**: Instead of showing blocking cooldown messages when requesting rapid balance updates, refreshes are now automatically scheduled to run as soon as the cooldown period expires.

### Fixed
- **Deduplicated Card Rendering**: Cleaned up the template structure to resolve inconsistencies where manually refreshed cards lost alias rename controls and initial cards lacked manual refresh buttons. Both buttons are now unified on the card header.
- **Native Dropdown Triggering**: Replaced container elements in the sort and scan toolbar dropdowns with `<label>` tags linked to select elements, resolving clicking capture issues and preventing highlight behavior.
- **Compact Toolbar Layout**: Implemented responsive container queries (`@container (max-width: 340px)`) to hide the "Sort by" label prefix and transition the scan action to a shorter "Refresh" text label on narrow sidebars, preventing layout squeezing or horizontal screen overflow.

## [0.1.8] - 2026-06-05

### Added
- **Account Aliases**: Inline editing (pencil button next to account names) to assign custom nicknames (e.g., "Work", "Personal") directly from the sidebar.
- **Customizable Low Credit Notifications**: Integrated settings toggle in sidebar and package.json to enable/disable native alerts when model credits run low.
- **Visual Upgrades**: Modern gradient progress bars (Emerald/Teal, Amber, Red/Rose) with a glassmorphic shimmer micro-animation.
- **Watch & Auto-Sync**: Developer automation script to watch files and compile/sync assets directly to the active IDE extensions directory in real-time.
- **Filtering & Sorting Toolbar**: Visual controls for sorting accounts (Default, Name A-Z, Name Z-A, Date Added, Remaining Quota) and segment scanning (All, With Quota, Without Quota).
- **Local Scanning Cache**: New `cacheDurationDays` setting to cache account balance status and skip scanning recently updated accounts, reducing API hits and rate limiting.
- **Real-Time Card Updates**: The panel UI now updates cards in real-time as they finish scanning instead of waiting for the full process to complete.
- **Per-Account Refresh**: Added a manual refresh icon directly on each account card to force a scan of that specific account.
- **Refreshed Visuals**: Shimmering/glowing border animations on active cards, and a spinning refresh icon next to the account name during scanning.

### Fixed
- **Settings Modal**: Resolved an issue where clicking Settings did not open the modal directly due to type safety compilation errors.
- **Refresh Interruption on Hide**: Configured `retainContextWhenHidden` via provider registration options so background refreshes continue running when switching views (e.g. to search or explorer).

## [0.1.4] - 2026-05-13

### Improved
- **Settings Panel**: Improved auto-refresh controls - clearer toggle states and preset interval options.
- **Refresh UX**: Replaced per-card loading indicators with a unified progress banner showing completion percentage and current account.
## [0.1.3] - 2026-05-13

### Added
- **Session Re-authentication**: "Re-sign in" button for expired sessions — no need to remove and re-add accounts.
- **Encrypted Backups**: Backup files are now password-encrypted. Legacy unencrypted imports still supported.
- **Auto-Refresh Settings**: Configurable automatic balance refresh with enable/disable toggle and customizable interval (default: 15 minutes). Available in both VS Code settings and the in-panel settings modal.
- **Active-Only Refresh**: When auto-refresh is disabled, only the active account's balance is updated on panel open (if stale for 5+ minutes).
- **Editor Compatibility Check**: The extension now detects whether it's running inside Antigravity. Non-Antigravity editors display a dedicated screen with a download link instead of the full panel.

### Fixed
- **Active Account Display**: Fixed a bug where cancelling a balance refresh caused the active account to temporarily lose its active status and be treated as a normal account.
- **Active Account Detection**: Active account now correctly detected on launch regardless of how it was activated.
- **Cancel Dialog**: Cancel confirmation dialog buttons are no longer disabled during refresh — they now respond to clicks as expected.
- **Cancel Flow**: Confirming cancellation now shows a "Cancelling..." loading state while waiting for the current account to finish, then applies sorting and shows a completion toast.

### Changed
- **Inline Balance Refresh**: Per-account loading indicator replaces the full-screen overlay. Buttons are disabled during refresh with a cancellable confirmation dialog.
- Expired accounts now have a distinct visual warning style.

### Security
- **Device Fingerprint Isolation**: Each account gets a fully unique set of telemetry identifiers to prevent cross-account correlation.
- Re-authentication now verifies email match to prevent accidental account mix-ups.

## [0.1.2] - 2026-05-10

### Added
- **Profile Pictures**: Account avatars are now displayed in the sidebar.

### Improved
- **Active Account Sync**: Active account is detected from Antigravity's internal state and pinned to the top of the list.

## [0.1.1] - 2026-05-09

### Added
- Initial release with core account management, OAuth login, multi-language support (EN/AR), and VS Code theme integration.
