/**
 * Leaks Modal Styles
 * Structured binary evidence table styling for the Radar de Filtraciones modal.
 */

export function getLeaksModalStyles(): string {
  return `
          /* ── Leaks Modal (Structured Binary Evidence) ── */
          .leaks-overlay {
            position: fixed;
            inset: 0;
            background: rgba(0, 0, 0, 0.62);
            z-index: 1000;
            align-items: center;
            justify-content: center;
            padding: 12px;
          }
          .leaks-dialog {
            background: var(--surface-color);
            border: 1px solid var(--border-color);
            color: var(--text-primary);
            border-radius: 10px;
            width: 100%;
            max-width: 420px;
            padding: 16px;
            box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
            max-height: 86vh;
            overflow-y: auto;
          }
          .leaks-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding-bottom: 10px;
            margin-bottom: 12px;
            border-bottom: 1px solid var(--border-color);
          }
          .leaks-title-row {
            display: flex;
            align-items: center;
            gap: 7px;
          }
          .leaks-title-row h3 {
            margin: 0;
            font-size: 0.96rem;
            font-weight: 700;
            color: var(--text-primary);
          }
          .leaks-header-icon {
            color: #38bdf8;
            flex-shrink: 0;
          }
          .leaks-close-btn {
            background: transparent;
            border: 1px solid transparent;
            border-radius: 5px;
            color: var(--text-secondary);
            cursor: pointer;
            font-size: 1.15rem;
            line-height: 1;
            padding: 2px 6px;
          }
          .leaks-close-btn:hover {
            color: var(--text-primary);
            background: var(--surface-light);
          }
          .leaks-highlight-card {
            background: var(--surface-subtle);
            border: 1px solid rgba(56, 189, 248, 0.35);
            border-radius: 8px;
            padding: 11px 12px;
            margin-bottom: 12px;
          }
          .leaks-card-top {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 8px;
            margin-bottom: 6px;
          }
          .leaks-model-name {
            font-family: var(--vscode-editor-font-family, monospace);
            font-size: 0.84rem;
            font-weight: 700;
            color: var(--text-primary);
          }
          .leaks-status-tag {
            font-size: 0.64rem;
            font-weight: 700;
            padding: 2px 6px;
            border-radius: 4px;
            white-space: nowrap;
          }
          .leaks-tag-new {
            background: rgba(56, 189, 248, 0.16);
            color: #7dd3fc;
            border: 1px solid rgba(56, 189, 248, 0.4);
          }
          .leaks-card-desc {
            margin: 0 0 8px 0;
            font-size: 0.76rem;
            line-height: 1.45;
            color: var(--text-secondary);
          }
          .leaks-meta-grid {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 5px;
          }
          .leaks-meta-item {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 6px;
            background: rgba(0, 0, 0, 0.22);
            border: 1px solid var(--border-color);
            border-radius: 5px;
            padding: 4px 7px;
            font-size: 0.7rem;
            color: var(--text-secondary);
          }
          .leaks-meta-item code,
          .leaks-table code,
          .leaks-footnote code,
          .leaks-card-desc code {
            font-family: var(--vscode-editor-font-family, monospace);
            font-size: 0.72rem;
            color: var(--text-primary);
          }
          .leaks-section {
            margin-bottom: 12px;
          }
          .leaks-section-title {
            display: flex;
            justify-content: space-between;
            align-items: center;
            font-size: 0.74rem;
            font-weight: 600;
            color: var(--text-primary);
            margin-bottom: 6px;
          }
          .leaks-section-meta {
            font-family: var(--vscode-editor-font-family, monospace);
            font-size: 0.68rem;
            color: var(--text-secondary);
            font-weight: 400;
          }
          .leaks-table {
            display: flex;
            flex-direction: column;
            border: 1px solid var(--border-color);
            border-radius: 7px;
            overflow: hidden;
          }
          .leaks-row {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 8px;
            padding: 6px 9px;
            font-size: 0.74rem;
            background: var(--surface-subtle);
            border-bottom: 1px solid var(--border-color);
          }
          .leaks-row:last-child {
            border-bottom: none;
          }
          .leaks-row-muted code {
            color: var(--text-secondary);
          }
          .leaks-count {
            font-size: 0.68rem;
            font-weight: 600;
            padding: 1px 6px;
            border-radius: 4px;
            white-space: nowrap;
          }
          .count-active {
            background: rgba(16, 185, 129, 0.14);
            color: #6ee7b7;
          }
          .count-leak {
            background: rgba(245, 158, 11, 0.15);
            color: #fcd34d;
          }
          .count-new {
            background: rgba(56, 189, 248, 0.16);
            color: #7dd3fc;
          }
          .count-zero {
            background: rgba(148, 163, 184, 0.12);
            color: var(--text-secondary);
          }
          .leaks-footnote {
            font-size: 0.73rem;
            line-height: 1.45;
            color: var(--text-secondary);
            background: var(--surface-subtle);
            border: 1px solid var(--border-color);
            border-radius: 7px;
            padding: 8px 10px;
          }
          .leaks-footer {
            display: flex;
            justify-content: flex-end;
            margin-top: 4px;
          }
          .leaks-done-btn {
            padding: 6px 14px;
            font-size: 0.78rem;
          }
  `;
}
