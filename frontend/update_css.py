import os
with open(r'c:\Users\Tabse\E-tender\frontend\src\theme-redesign.css', 'w', encoding='utf-8') as f:
    f.write("""/* --- APP SHELL --- */
.app-shell { min-height: 100vh; display: flex; flex-direction: column; background: #EAEAEA; }
.brand-banner { display: none; }
.app-main { width: 100%; max-width: 1400px; margin: 0 auto; flex: 1; padding: 20px; }

/* --- TOOLBAR / NAV BAR --- */
.workspace-toolbar { 
  display: flex; align-items: center; justify-content: space-between;
  background: var(--nav-bg); padding: 0; margin-bottom: 20px; border-bottom: 1px solid var(--nav-bg);
}
.tab-strip { display: flex; gap: 0; }
.tab-button {
  background: transparent; color: #BECBD3; border: none; font-size: 0.9rem; padding: 12px 20px;
  cursor: pointer; font-weight: 500; transition: all 0.2s; border-radius: 0;
}
.tab-button:hover { background: var(--nav-hover); color: #FFF; }
.tab-button.active { background: #EBEBEB; color: var(--ink-strong); font-weight: 600; box-shadow: none; border-top: 2px solid var(--submit-btn); }

.toolbar-actions { display: flex; gap: 8px; padding-right: 16px; }
.toolbar-actions button { color: #FFF; border: none; background: transparent; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }

/* --- LAYOUT GRIDS --- */
.workspace-grid { display: flex; gap: 16px; align-items: flex-start; }
.workspace-aside { width: 260px; flex-shrink: 0; background: var(--panel); border: 1px solid var(--line); border-radius: 4px; padding: 16px; }
.workspace-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 16px; background: transparent; }

.dashboard-columns { display: grid; grid-template-columns: 1fr 240px; gap: 16px; align-items: start; }
.submitted-layout .dashboard-columns { grid-template-columns: 1fr; }

/* --- ASIDE WIDGETS --- */
.aside-block { margin-bottom: 24px; }
.aside-block:last-child { margin-bottom: 0; }
.section-heading { display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid var(--line); padding-bottom: 8px; margin-bottom: 12px; }
.section-heading h2, .section-heading h3 { font-size: 1rem; font-weight: 600; color: #333; }

.status-stacks { display: flex; flex-direction: column; gap: 8px; margin-bottom: 16px; }
.status-pill { font-size: 0.8rem; display: flex; align-items: center; gap: 6px; }
.status-pill::before { content: ''; width: 8px; height: 8px; border-radius: 50%; }
.status-pill.success::before { background: var(--success); }
.status-pill.warning::before { background: var(--warning); }
.status-pill.danger::before { background: var(--danger); }

.mini-list { display: flex; flex-direction: column; gap: 12px; }
.mini-card { font-size: 0.85rem; border-bottom: 1px solid var(--line); padding-bottom: 8px; }
.mini-card p { margin: 0 0 4px; color: var(--ink-soft); }
.mini-card strong { color: var(--ink); }

/* --- FORM PANELS --- */
.form-panel, .table-panel, .glass-panel { background: var(--panel); border: 1px solid var(--line); border-radius: 4px; padding: 24px; box-shadow: var(--shadow-sm); }
.page-intro { display: none; }
.panel-heading { margin-bottom: 24px; }
.panel-heading h2 { font-size: 1.25rem; font-weight: 500; border-bottom: 1px solid var(--line); padding-bottom: 10px; margin-bottom: 20px; }
.panel-copy { display: none; }

.form-grid { display: grid; grid-template-columns: 1fr; gap: 16px; }
label { display: grid; grid-template-columns: 180px 1fr; align-items: center; gap: 16px; font-size: 0.9rem; font-weight: 500; color: #444; }
input, textarea, select { width: 100%; border: 1px solid var(--line-strong); padding: 8px 12px; border-radius: 4px; font-family: inherit; font-size: 0.9rem; background: #FFF; transition: border-color 0.2s; }
input:focus, textarea:focus, select:focus { border-color: var(--accent); outline: none; box-shadow: 0 0 0 2px rgba(46, 109, 164, 0.2); }
textarea { min-height: 80px; }

.checkbox-row { display: flex; align-items: center; justify-content: flex-end; gap: 8px; font-size: 0.85rem; }
.checkbox-row input { width: 16px; min-height: 16px; margin: 0; }

.committee-panel, .upload-panel { border: 1px solid #C4D3DE; background: #F4F8FA; padding: 16px; border-radius: 4px; margin-top: 16px; }
.committee-panel .section-heading h2 { font-size: 0.95rem; color: #333; margin-bottom: 10px; border: none; padding: 0; }
.committee-grid { display: grid; grid-template-columns: 1fr 1fr auto; gap: 8px; align-items: end; }
.committee-row { display: contents; }
.committee-row input { font-size: 0.85rem; padding: 6px 10px; }

.upload-panel { text-align: center; border: 1px dashed var(--accent); padding: 24px; }
.upload-dropzone { display: inline-flex; flex-direction: column; align-items: center; gap: 8px; color: var(--ink-strong); font-weight: 600; cursor: pointer; }
.upload-dropzone .upload-button { font-size: 0.85rem; padding: 8px 16px; }

.standalone-features { display: flex; flex-direction: column; gap: 12px; }
.feature-card { background: #EDEDED; border: 1px solid #D6D6D6; border-radius: 6px; padding: 12px; font-size: 0.85rem; color: #333; text-align: left; box-shadow: inset 0 1px 0 #FFF; font-weight: 500; }

button { border-radius: 4px; font-size: 0.9rem; padding: 8px 16px; font-weight: 500; cursor: pointer; border: 1px solid transparent; display: inline-flex; align-items: center; gap: 6px; justify-content: center; }
.primary-button { background: var(--submit-btn); color: #FFF; border-color: #2F6955; box-shadow: 0 1px 2px rgba(0,0,0,0.1); }
.primary-button:hover { background: var(--submit-btn-hover); }
.upload-button { background: var(--accent); color: #FFF; border-color: var(--accent-strong); }
.ghost-button { background: #E0E0E0; border-color: #CCC; color: #333; }
.outline-button { background: #FFF; border: 1px solid #CCC; color: #333; }

.action-row { display: flex; justify-content: center; gap: 12px; margin-top: 24px; }

/* TABLES */
.table-wrapper { width: 100%; overflow-x: auto; background: #FFF; border: 1px solid var(--line); border-radius: 4px; }
table { width: 100%; border-collapse: collapse; font-size: 0.85rem; }
thead th { background: #2E4C5F; color: #FFF; font-weight: 500; text-align: left; padding: 10px 12px; border-right: 1px solid #3A5F76; }
thead th:last-child { border-right: none; }
tbody td { padding: 10px 12px; border-bottom: 1px solid var(--line); border-right: 1px solid var(--line); vertical-align: middle; }
tbody td:last-child { border-right: none; }
tbody tr:nth-child(even) td { background: #F9FAFB; }
tbody tr:hover td { background: #F0F4F8; }

.table-filters { display: flex; gap: 12px; margin-bottom: 16px; background: #FFF; padding: 12px; border: 1px solid var(--line); border-radius: 4px; }
.search-input { display: flex; align-items: center; flex: 1; border: 1px solid var(--line-strong); padding: 4px 8px; border-radius: 4px; height: 32px; background: #FFF; }
.search-input input { border: none; height: 100%; padding: 0 8px; flex: 1; font-size: 0.85rem; outline: none; }

td strong { color: var(--ink-strong); font-weight: 600; display: block; }
td span { color: var(--ink-soft); font-size: 0.8rem; margin-top: 4px; display: block; }
""")
