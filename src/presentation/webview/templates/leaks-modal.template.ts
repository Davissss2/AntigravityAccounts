/**
 * Leaks Radar Modal Template
 * Verified binary string analysis for upcoming Antigravity models.
 */

export function getLeaksModalHtml(): string {
  return `
        <!-- Radar de Filtraciones Modal -->
        <div id="leaksModal" class="modal-overlay leaks-overlay" onclick="if (event.target === this) closeLeaksModal()" style="display:none;">
          <div class="modal-content leaks-dialog" role="dialog" aria-modal="true" aria-labelledby="leaksModalTitle">
            <div class="leaks-header">
              <div class="leaks-title-row">
                <svg class="leaks-header-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49m-8.48-.01a6 6 0 0 1 0-8.49m11.31-2.82a10 10 0 0 1 0 14.14m-14.14 0a10 10 0 0 1 0-14.14"/></svg>
                <h3 id="leaksModalTitle">Radar de Filtraciones</h3>
              </div>
              <button type="button" class="leaks-close-btn" onclick="closeLeaksModal()" aria-label="Cerrar">&times;</button>
            </div>

            <div class="leaks-highlight-card">
              <div class="leaks-card-top">
                <span class="leaks-model-name">gemini-helium-medium</span>
                <span class="leaks-status-tag leaks-tag-new">1 MATCH · .rdata</span>
              </div>
              <p class="leaks-card-desc">
                Detectado en <code>language_server.exe</code> (251,475,608 B). Todavia sin etiqueta de UI ni presencia en los binarios de escritorio.
              </p>
              <div class="leaks-meta-grid">
                <div class="leaks-meta-item"><span>raw</span><code>0x4d715e8</code></div>
                <div class="leaks-meta-item"><span>RVA</span><code>0x4d721e8</code></div>
                <div class="leaks-meta-item"><span>VA</span><code>0x144d721e8</code></div>
                <div class="leaks-meta-item"><span>Seccion</span><code>.rdata</code></div>
              </div>
            </div>

            <div class="leaks-section">
              <div class="leaks-section-title">
                <span>language_server.exe</span>
                <span class="leaks-section-meta">251,475,608 B</span>
              </div>
              <div class="leaks-table">
                <div class="leaks-row">
                  <code>gemini-4-neon</code>
                  <span class="leaks-count count-active">7 matches</span>
                </div>
                <div class="leaks-row">
                  <code>gemini-4-hydrogen</code>
                  <span class="leaks-count count-active">7 matches</span>
                </div>
                <div class="leaks-row">
                  <code>gemini-4-argon</code>
                  <span class="leaks-count count-leak">5 matches</span>
                </div>
                <div class="leaks-row">
                  <code>gemini-4-carbon</code>
                  <span class="leaks-count count-leak">5 matches</span>
                </div>
                <div class="leaks-row">
                  <code>gemini-helium-medium</code>
                  <span class="leaks-count count-new">1 match</span>
                </div>
                <div class="leaks-row leaks-row-muted">
                  <code>Gemini Helium</code>
                  <span class="leaks-count count-zero">0 matches</span>
                </div>
                <div class="leaks-row leaks-row-muted">
                  <code>Titanium / Krypton</code>
                  <span class="leaks-count count-zero">0 matches</span>
                </div>
              </div>
            </div>

            <div class="leaks-section">
              <div class="leaks-section-title">
                <span>Otros binarios inspeccionados</span>
              </div>
              <div class="leaks-footnote">
                <code>app.asar</code>, UI embebida <code>main.js</code>, <code>agy-desktop-helper.exe</code> y <code>agy-desktop-rtc.exe</code>:
                <strong>0 matches</strong> para <code>gemini-helium</code>, <code>Gemini Helium</code>, <code>Titanium</code> y <code>Krypton</code>.
              </div>
            </div>

            <div class="leaks-footer">
              <button type="button" class="btn btn-primary leaks-done-btn" onclick="closeLeaksModal()">Entendido</button>
            </div>
          </div>
        </div>
  `;
}
