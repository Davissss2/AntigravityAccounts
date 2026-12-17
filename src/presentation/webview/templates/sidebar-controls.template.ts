/**
 * Sidebar Controls Template
 * Renders the search box, unified 2x2 action grid, status filter bar, and workflows bar.
 */

import { AccountStatus } from '../../../core/domain/models/account.model';
import { Workflow } from '../../../core/domain/models/workflow.model';

export interface SidebarControlsOptions {
  i18n: any;
  accounts: any[];
  workflows: Workflow[];
  activeWorkflowId?: string | null;
  statusFilter: 'all' | 'usable' | 'ineligible' | 'expired';
  configSortBy: string;
  configAutoRotate: boolean;
  sortByLabel: string;
}

export function renderSidebarControlsHtml(opts: SidebarControlsOptions): string {
  const {
    i18n,
    accounts,
    workflows,
    activeWorkflowId,
    statusFilter,
    configSortBy,
    configAutoRotate,
    sortByLabel
  } = opts;

  const totalAccounts = accounts.length;
  const hasAccounts = totalAccounts > 0;

  const searchAndToolbarHtml = hasAccounts ? `
        <div class="search-container" id="searchContainer">
          <svg class="search-leading-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input type="text" id="searchInput" class="search-input" placeholder="${i18n.t('accounts.searchPlaceholder')}" autocomplete="off" />
          <button type="button" class="search-clear-btn" id="searchClearBtn" onclick="clearSearch()" aria-label="Clear search">
            <svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>

        <div class="controls-grid">
          <label class="control-tile control-sort" for="sortSelect" title="${i18n.t('webview.sortBy')}: ${sortByLabel}">
            <svg class="control-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 16 4 4 4-4"/><path d="M7 20V4"/><path d="m21 8-4-4-4 4"/><path d="M17 4v16"/></svg>
            <span class="control-sort-value toolbar-value" id="sortLabelDisplay">${sortByLabel}</span>
            <svg class="control-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
            <select id="sortSelect" onchange="handleSortChange()">
              <option value="default" ${configSortBy === 'default' ? 'selected' : ''}>${i18n.t('webview.sortDefault')}</option>
              <option value="name-asc" ${configSortBy === 'name-asc' ? 'selected' : ''}>${i18n.t('webview.sortNameAsc')}</option>
              <option value="name-desc" ${configSortBy === 'name-desc' ? 'selected' : ''}>${i18n.t('webview.sortNameDesc')}</option>
              <option value="email-asc" ${configSortBy === 'email-asc' ? 'selected' : ''}>${i18n.t('webview.sortEmailAsc')}</option>
              <option value="email-desc" ${configSortBy === 'email-desc' ? 'selected' : ''}>${i18n.t('webview.sortEmailDesc')}</option>
              <option value="date-added" ${configSortBy === 'date-added' ? 'selected' : ''}>${i18n.t('webview.sortDateAdded')}</option>
              <option value="quota" ${configSortBy === 'quota' ? 'selected' : ''}>${i18n.t('webview.sortQuota')}</option>
              <option value="quota-regen" ${configSortBy === 'quota-regen' ? 'selected' : ''}>${i18n.t('webview.sortQuotaRegen')}</option>
            </select>
          </label>

          <button type="button" class="control-tile toolbar-autoswitch-btn ${configAutoRotate ? 'active' : ''}" id="btnToggleAutoSwitch" onclick="sendMessage('toggleAutoSwitch')" title="${configAutoRotate ? i18n.t('settings.autoSwitchEnabled') : i18n.t('settings.autoSwitchDisabled')}">
            <svg class="control-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>
            <span class="autoswitch-btn-text">Auto: ${configAutoRotate ? 'ON' : 'OFF'}</span>
          </button>

          <button type="button" class="control-tile toolbar-bulk-btn" id="btnToggleBulk" onclick="toggleBulkSelectMode()" title="${i18n.t('workflows.bulkSelect')}">
            <svg class="control-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 11 3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
            <span class="bulk-btn-text">${i18n.t('workflows.bulkSelect')}</span>
          </button>

          <button type="button" class="control-tile control-leaks-btn" onclick="openLeaksModal()" title="Radar de Filtraciones: gemini-helium-medium">
            <svg class="control-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49m-8.48-.01a6 6 0 0 1 0-8.49"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14m-14.14 0a10 10 0 0 1 0-14.14"/></svg>
            <span class="control-leaks-label">Leaks</span>
            <span class="control-leaks-tag">Helium</span>
          </button>
        </div>
  ` : '';

  const ineligibleCount = accounts.filter(a => a.status === AccountStatus.INELIGIBLE).length;
  const expiredCount = accounts.filter(
    a => a.status === AccountStatus.TOKEN_EXPIRED || a.status === AccountStatus.SCOPE_MISSING
  ).length;
  const usableCount = accounts.filter(
    a => a.status !== AccountStatus.INELIGIBLE
      && a.status !== AccountStatus.TOKEN_EXPIRED
      && a.status !== AccountStatus.SCOPE_MISSING
      && a.status !== AccountStatus.ERROR
  ).length;

  const statusFilterBarHtml = hasAccounts ? `
        <div class="status-filter-bar" id="statusFilterBar">
          <button type="button" class="status-filter-chip ${statusFilter === 'all' ? 'active' : ''}" data-status-filter="all" onclick="selectStatusFilter('all')">
            <span>${i18n.t('accounts.statusFilter.all')}</span>
            <span class="status-filter-count" id="statusCountAll">${totalAccounts}</span>
          </button>
          <button type="button" class="status-filter-chip filter-usable ${statusFilter === 'usable' ? 'active' : ''}" data-status-filter="usable" onclick="selectStatusFilter('usable')">
            <span>${i18n.t('accounts.statusFilter.usable')}</span>
            <span class="status-filter-count" id="statusCountUsable">${usableCount}</span>
          </button>
          <button type="button" class="status-filter-chip filter-ineligible ${statusFilter === 'ineligible' ? 'active' : ''}" data-status-filter="ineligible" onclick="selectStatusFilter('ineligible')">
            <span>${i18n.t('accounts.statusFilter.ineligible')}</span>
            <span class="status-filter-count" id="statusCountIneligible">${ineligibleCount}</span>
          </button>
          ${expiredCount > 0 ? `
          <button type="button" class="status-filter-chip filter-expired ${statusFilter === 'expired' ? 'active' : ''}" data-status-filter="expired" onclick="selectStatusFilter('expired')">
            <span>${i18n.t('accounts.statusFilter.expired')}</span>
            <span class="status-filter-count" id="statusCountExpired">${expiredCount}</span>
          </button>` : ''}
        </div>
  ` : '';

  const uncategorizedCount = accounts.filter(a => !a.workflow).length;
  let workflowChipsHtml = '';

  if (workflows.length > 0) {
    workflowChipsHtml += `
      <button type="button" class="workflow-chip ${!activeWorkflowId || activeWorkflowId === 'all' ? 'active' : ''}" data-workflow-id="all" onclick="selectWorkflowFilter('all')">
        <span>${i18n.t('workflows.all')}</span>
        <span class="workflow-chip-count">${totalAccounts}</span>
      </button>
    `;

    for (const wf of workflows) {
      const count = accounts.filter(a => a.workflow === wf.id).length;
      const isActive = activeWorkflowId === wf.id;
      workflowChipsHtml += `
        <div class="workflow-chip ${isActive ? 'active' : ''}" data-workflow-id="${wf.id}" onclick="selectWorkflowFilter('${wf.id}')">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
          <span>${wf.name}</span>
          <span class="workflow-chip-count">${count}</span>
          <span class="workflow-chip-btn" onclick="showWorkflowActions(event, '${wf.id}', '${wf.name.replace(/'/g, "\\'")}')" title="${i18n.t('accounts.more')}">
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="1.5"/><circle cx="12" cy="5" r="1.5"/><circle cx="12" cy="19" r="1.5"/></svg>
          </span>
        </div>
      `;
    }

    if (uncategorizedCount > 0) {
      const isActive = activeWorkflowId === 'uncategorized';
      workflowChipsHtml += `
        <button type="button" class="workflow-chip ${isActive ? 'active' : ''}" data-workflow-id="uncategorized" onclick="selectWorkflowFilter('uncategorized')">
          <span>${i18n.t('workflows.uncategorized')}</span>
          <span class="workflow-chip-count">${uncategorizedCount}</span>
        </button>
      `;
    }
  }

  workflowChipsHtml += `
      <button type="button" class="btn-new-workflow" onclick="handleCreateWorkflow()" title="${i18n.t('workflows.newWorkflow')}">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
        <span>${i18n.t('workflows.newWorkflow')}</span>
      </button>
  `;

  const workflowBarHtml = (hasAccounts || workflows.length > 0) ? `
        <div class="workflow-section ${workflows.length === 0 ? 'workflow-section-empty' : ''}">
          ${workflows.length > 0 ? `<span class="filter-section-label">Workflows</span>` : ''}
          <div class="workflow-bar" id="workflowBar">
            ${workflowChipsHtml}
          </div>
        </div>
  ` : '';

  return `${searchAndToolbarHtml}${statusFilterBarHtml}${workflowBarHtml}`;
}
