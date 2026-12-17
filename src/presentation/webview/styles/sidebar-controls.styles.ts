/**
 * Sidebar Controls Styles
 * Clean, high-contrast layout for narrow IDE sidebars without generic AI slop gradients or glow spam.
 */

export function getSidebarControlsStyles(): string {
  return `
          /* ── Search Box Polish ── */
          .search-container {
            position: relative;
            margin-bottom: 8px;
          }
          .search-leading-icon {
            position: absolute;
            inset-inline-start: 10px;
            top: 50%;
            transform: translateY(-50%);
            width: 13px;
            height: 13px;
            color: var(--text-secondary);
            opacity: 0.75;
            pointer-events: none;
          }
          .search-input {
            padding-inline-start: 30px !important;
            border-radius: 6px !important;
          }

          /* ── Unified 2x2 Controls Grid ── */
          .controls-grid {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 6px;
            margin-bottom: 10px;
          }
          .control-tile {
            position: relative;
            display: inline-flex;
            align-items: center;
            justify-content: flex-start;
            gap: 6px;
            min-width: 0;
            height: 32px;
            padding: 0 9px;
            border-radius: 6px;
            background: var(--surface-subtle);
            border: 1px solid var(--border-color);
            color: var(--text-primary);
            font-size: 0.74rem;
            font-weight: 500;
            cursor: pointer;
            user-select: none;
            transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
          }
          .control-tile:hover {
            background: var(--surface-light);
            border-color: var(--focus-border);
          }
          .control-tile:focus-visible,
          .status-filter-chip:focus-visible,
          .workflow-chip:focus-visible,
          .btn-new-workflow:focus-visible,
          .leaks-close-btn:focus-visible {
            outline: 2px solid var(--focus-border);
            outline-offset: 1px;
          }
          .control-icon {
            width: 13px;
            height: 13px;
            flex-shrink: 0;
            color: var(--text-secondary);
          }
          .control-sort-value {
            flex: 1 1 auto;
            min-width: 0;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            font-size: 0.74rem;
            font-weight: 500;
            color: var(--text-primary);
          }
          .control-chevron {
            width: 12px;
            height: 12px;
            flex-shrink: 0;
            color: var(--text-secondary);
            opacity: 0.8;
          }
          .control-sort select {
            position: absolute;
            inset: 0;
            width: 100%;
            height: 100%;
            opacity: 0;
            cursor: pointer;
            appearance: none;
            -webkit-appearance: none;
          }
          .control-sort select option {
            background: var(--vscode-dropdown-background, var(--vscode-editor-background));
            color: var(--vscode-dropdown-foreground, var(--text-primary));
          }
          .control-tile.toolbar-autoswitch-btn {
            flex: unset;
            justify-content: flex-start;
            color: var(--text-secondary);
            font-weight: 500;
          }
          .control-tile.toolbar-autoswitch-btn.active {
            border-color: rgba(16, 185, 129, 0.45);
            background: rgba(16, 185, 129, 0.12);
            color: var(--success-color);
          }
          .control-tile.toolbar-autoswitch-btn.active .control-icon {
            color: var(--success-color);
          }
          .control-tile.toolbar-bulk-btn {
            flex: unset;
            justify-content: flex-start;
            color: var(--text-secondary);
            font-weight: 500;
          }
          .control-tile.toolbar-bulk-btn.active {
            border-color: var(--focus-border);
            background: var(--surface-light);
            color: var(--text-primary);
          }
          .control-leaks-btn {
            justify-content: flex-start;
            color: var(--text-primary);
          }
          .control-leaks-label {
            min-width: 0;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
          }
          .control-leaks-tag {
            margin-inline-start: auto;
            font-size: 0.64rem;
            font-weight: 600;
            padding: 1px 6px;
            border-radius: 4px;
            background: rgba(56, 189, 248, 0.14);
            color: #7dd3fc;
            border: 1px solid rgba(56, 189, 248, 0.35);
            flex-shrink: 0;
          }

          /* ── Status Filter Bar (Clean Segmented Row) ── */
          .status-filter-bar {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 5px;
            margin: 0 0 8px 0;
            padding: 0;
          }
          .status-filter-chip {
            border-radius: 6px !important;
            padding: 4px 8px !important;
            font-size: 0.72rem !important;
            font-weight: 500 !important;
            background: var(--surface-subtle) !important;
            border: 1px solid var(--border-color) !important;
            color: var(--text-secondary) !important;
          }
          .status-filter-chip:hover {
            background: var(--surface-light) !important;
            color: var(--text-primary) !important;
            border-color: var(--focus-border) !important;
          }
          .status-filter-chip.active {
            background: var(--primary-color) !important;
            border-color: var(--primary-color) !important;
            color: #ffffff !important;
            font-weight: 600 !important;
          }
          .status-filter-chip.filter-usable.active {
            background: rgba(16, 185, 129, 0.2) !important;
            border-color: rgba(16, 185, 129, 0.55) !important;
            color: #6ee7b7 !important;
          }
          .status-filter-chip.filter-ineligible.active {
            background: rgba(239, 68, 68, 0.2) !important;
            border-color: rgba(248, 113, 113, 0.55) !important;
            color: #fecaca !important;
          }
          .status-filter-chip.filter-expired.active {
            background: rgba(245, 158, 11, 0.2) !important;
            border-color: rgba(251, 191, 36, 0.55) !important;
            color: #fde68a !important;
          }
          .status-filter-count {
            border-radius: 4px !important;
            padding: 0 4px !important;
            font-size: 0.66rem !important;
            background: rgba(255, 255, 255, 0.1) !important;
          }

          /* ── Workflows Section (Separate & De-duplicated) ── */
          .workflow-section {
            display: flex;
            flex-direction: column;
            gap: 4px;
            margin-bottom: 10px;
            padding-top: 6px;
            border-top: 1px solid var(--border-color);
          }
          .workflow-section-empty {
            border-top: none;
            padding-top: 0;
            margin-bottom: 10px;
          }
          .filter-section-label {
            font-size: 0.66rem;
            font-weight: 600;
            color: var(--text-secondary);
            opacity: 0.75;
            letter-spacing: 0.03em;
          }
          .workflow-bar {
            padding: 0 !important;
            margin-bottom: 0 !important;
            gap: 5px !important;
          }
          .workflow-chip {
            border-radius: 6px !important;
            padding: 4px 8px !important;
            font-size: 0.72rem !important;
          }
          .workflow-chip.active {
            background: var(--primary-color) !important;
            color: #ffffff !important;
            border-color: var(--primary-color) !important;
            box-shadow: none !important;
          }
          .btn-new-workflow {
            border-radius: 6px !important;
            padding: 4px 8px !important;
            font-size: 0.72rem !important;
            color: var(--text-secondary) !important;
            border: 1px dashed var(--border-color) !important;
          }
          .btn-new-workflow:hover {
            color: var(--text-primary) !important;
            border-color: var(--focus-border) !important;
            background: var(--surface-light) !important;
            border-style: solid !important;
          }
  `;
}
