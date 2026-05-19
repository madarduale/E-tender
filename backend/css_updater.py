import os

content = """/* --- APP SHELL & LAYOUT --- */
.app-shell { min-height: 100vh; padding-bottom: 32px; position: relative; display: flex; flex-direction: column; }
.brand-banner { top: 16px; width: min(1360px, calc(100vw - 32px)); margin: 0 auto; border: 1px solid rgba(255, 255, 255, 0.4); border-radius: 20px; box-shadow: var(--shadow-sm), var(--shadow-glass); background: rgba(255, 255, 255, 0.65); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px); position: relative; z-index: 10; transition: all 0.3s ease; }
.brand-lockup { width: 100%; min-height: 80px; padding: 16px 24px; }
.brand-primary { gap: 20px; }
.brand-mark { width: 48px; height: 48px; border-radius: 14px; color: #ffffff; background: linear-gradient(135deg, var(--accent), var(--accent-strong)); box-shadow: 0 8px 16px -4px rgba(37, 99, 235, 0.5); display: flex; align-items: center; justify-content: center; transition: transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1); }
.brand-mark:hover { transform: scale(1.05) rotate(-3deg); }
.eyebrow { font-size: 0.72rem; letter-spacing: 0.1em; text-transform: uppercase; color: var(--ink-soft); margin-bottom: 4px; font-weight: 700; }
.brand-lockup h1 { font: 700 1.25rem/1.2 'Outfit', sans-serif; letter-spacing: -0.02em; color: var(--ink-strong); }
.meta-chip, .intro-badge { border: 1px solid var(--line); background: rgba(255, 255, 255, 0.8); color: var(--ink); font-weight: 600; font-size: 0.85rem; padding: 4px 12px; border-radius: 999px; display: inline-flex; align-items: center; gap: 6px; box-shadow: var(--shadow-sm); }
.meta-dot { width: 8px; height: 8px; border-radius: 50%; background: currentColor; }
.meta-dot.success { color: var(--success); box-shadow: 0 0 0 4px rgba(5, 150, 105, 0.15); }
.app-main { width: min(1360px, calc(100vw - 32px)); margin: 32px auto 0; flex: 1; position: relative; z-index: 1; }
.glass-panel { border: 1px solid rgba(255, 255, 255, 0.5); border-radius: 20px; background: rgba(255, 255, 255, 0.85); backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px); box-shadow: var(--shadow-sm), var(--shadow-soft); }
.workspace-grid { display: grid; grid-template-columns: 280px minmax(0, 1fr); gap: 24px; align-items: start; }
.workspace-aside { position: sticky; top: 24px; }
.workspace-aside, .workspace-main, .supplier-shell, .confirmation-shell { padding: 24px; }
.workspace-main { display: grid; gap: 24px; }
.page-intro { border: 1px solid var(--line); border-radius: 16px; padding: 20px 24px; background: linear-gradient(135deg, rgba(239, 246, 255, 0.7), rgba(255, 255, 255, 0.9) 100%); box-shadow: var(--shadow-sm); display: flex; justify-content: space-between; align-items: center; gap: 16px; }
.page-intro h2, .panel-heading h2, .section-heading h2, .section-heading h3, .supplier-header h2, .confirmation-headline h2, .stage-card h3, .evaluation-card h3, .confirmation-summary h3 { font-family: 'Outfit', sans-serif; letter-spacing: -0.015em; color: var(--ink-strong); font-weight: 600; margin: 0; }
.panel-heading h2 { font-size: 1.15rem; }
.page-intro h2 { font-size: clamp(1.4rem, 2.5vw, 1.7rem); }
.intro-actions { display: flex; align-items: center; gap: 12px; }
.summary-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px; }

.analytics-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(360px, 1fr)); gap: 16px; }
.analytics-card { padding: 20px; background: #ffffff; border-radius: 16px; border: 1px solid var(--line); box-shadow: var(--shadow-sm); }
.analytics-bars { display: grid; gap: 12px; }
.analytics-chart-wrap { width: 100%; height: 240px; margin-top: 10px; }
.analytics-legend-list { margin-top: 12px; display: grid; gap: 8px; }
.analytics-legend-row { display: flex; justify-content: space-between; gap: 12px; align-items: center; border: 1px solid var(--line); border-radius: 12px; padding: 10px 14px; background: var(--panel); transition: all 0.2s ease; }
.analytics-legend-row:hover { background: rgba(241, 245, 249, 0.5); }
.analytics-legend-row span { color: var(--ink-soft); font-size: 0.9rem; }
.analytics-legend-actions { display: flex; align-items: center; gap: 8px; }
.analytics-modal-overlay { position: fixed; inset: 0; z-index: 50; background: rgba(2, 6, 23, 0.4); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); display: grid; place-items: center; padding: 24px; animation: fadeIn 0.2s ease; }
@keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
.analytics-modal { width: min(680px, 100%); padding: 24px; background: var(--panel-strong); border-radius: 20px; box-shadow: var(--shadow-lg), 0 0 0 1px rgba(255, 255, 255, 0.2) inset; transform: translateY(0) scale(1); animation: modalPop 0.3s cubic-bezier(0.34, 1.56, 0.64, 1); }
@keyframes modalPop { from { opacity: 0; transform: translateY(16px) scale(0.96); } to { opacity: 1; transform: translateY(0) scale(1); } }
.analytics-legend-row strong { color: var(--ink-strong); font-size: 0.95rem; font-weight: 600; }
.bar-row { display: grid; grid-template-columns: 140px minmax(0, 1fr) auto; align-items: center; gap: 16px; }
.bar-row span { font-size: 0.88rem; color: var(--ink-soft); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bar-row strong { text-align: right; color: var(--ink-strong); font-weight: 600; }
.bar-track { height: 12px; border-radius: 999px; overflow: hidden; background: var(--line); }
.bar-fill { height: 100%; border-radius: inherit; min-width: 8px; background: linear-gradient(90deg, #fbbf24, #f59e0b); transition: width 1s cubic-bezier(0.34, 1.56, 0.64, 1); }
.bar-fill.accent { background: linear-gradient(90deg, var(--accent), var(--accent-strong)); }
.summary-card { border: 1px solid var(--line); background: var(--panel-strong); border-radius: 16px; padding: 20px; display: flex; align-items: center; gap: 16px; box-shadow: var(--shadow-sm); transition: transform 0.2s, box-shadow 0.2s; }
.summary-card:hover { transform: translateY(-2px); box-shadow: var(--shadow); }
.summary-icon { width: 52px; height: 52px; border-radius: 14px; background: linear-gradient(135deg, rgba(37, 99, 235, 0.1), rgba(37, 99, 235, 0.05)); color: var(--accent); display: grid; place-items: center; }
.summary-card strong { font-size: 1.8rem; font-family: 'Outfit', sans-serif; color: var(--ink-strong); line-height: 1.1; display: block; margin-bottom: 2px; }
.summary-card p { margin: 0; color: var(--ink-soft); font-size: 0.9rem; font-weight: 500; }

.workspace-toolbar { border: 1px solid var(--line); background: rgba(255, 255, 255, 0.9); backdrop-filter: blur(12px); border-radius: 12px; padding: 6px; display: grid; gap: 4px; }
button { font-family: inherit; border: 1px solid transparent; background: transparent; display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 10px 16px; font-size: 0.92rem; transition: all 0.2s ease; }
.tab-button, .ghost-button, .soft-button, .outline-button, .primary-button, .upload-button { border-radius: 10px; font-weight: 600; }
.tab-button { color: var(--ink-soft); justify-content: flex-start; }
.tab-button.active { background: var(--panel-strong); color: var(--accent-strong); box-shadow: var(--shadow-sm); border-color: var(--line); }
.tab-button:hover:not(.active) { background: rgba(241, 245, 249, 0.6); color: var(--ink); }
.ghost-button { color: var(--ink-soft); }
.ghost-button:hover { background: rgba(241, 245, 249, 0.8); color: var(--ink-strong); }
.outline-button { border-color: var(--line-strong); background: var(--panel-strong); color: var(--ink); box-shadow: var(--shadow-sm); }
.outline-button:hover { border-color: var(--ink-soft); box-shadow: var(--shadow); }
.primary-button, .upload-button { background: var(--ink-strong); color: #fff; border-color: transparent; box-shadow: 0 4px 12px rgba(2, 6, 23, 0.2); }
.primary-button:hover, .upload-button:hover { background: var(--ink); transform: translateY(-1px); box-shadow: 0 6px 16px rgba(2, 6, 23, 0.25); }
.soft-button { background: var(--accent-soft); color: var(--accent-strong); }
.soft-button:hover { background: rgba(219, 234, 254, 0.8); transform: translateY(-1px); }
button:disabled { opacity: 0.5; cursor: not-allowed; pointer-events: none; }

.message-banner { border-radius: 12px; border: 1px solid rgba(5, 150, 105, 0.2); background: rgba(5, 150, 105, 0.05); color: var(--success); padding: 12px 16px; font-weight: 500; display: flex; align-items: center; gap: 10px; }
.loading-panel { padding: 40px; display: flex; flex-direction: column; align-items: center; gap: 12px; color: var(--ink-soft); }
.empty-drawer, .empty-state-card { padding: 40px 24px; text-align: center; color: var(--ink-soft); border: 2px dashed var(--line-strong); border-radius: 16px; background: rgba(248, 250, 252, 0.5); display: flex; flex-direction: column; align-items: center; gap: 12px; }
.aside-block { padding: 20px; border: 1px solid var(--line); border-radius: 16px; background: var(--panel-strong); box-shadow: var(--shadow-sm); margin-bottom: 16px; }
.accent-block { background: linear-gradient(135deg, var(--accent), var(--accent-strong)); color: #fff; border: none; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.2), var(--shadow); }
.accent-block p, .accent-block span, .accent-block h2, .accent-block h3, .accent-block li { color: #f8fafc; }
.mini-card, .notification-card, .stage-card, .complaint-card, .registry-row, .document-row, .uploaded-card, .security-note, .info-card, .confirmation-summary, .evaluation-card { border: 1px solid var(--line); border-radius: 14px; background: var(--panel-strong); box-shadow: var(--shadow-sm); transition: all 0.2s ease; }
.notification-card span, .mini-card strong, .registry-row strong, .registry-row small, .uploaded-card span, .document-actions span, .supplier-meta span, .panel-copy, .intro-copy, .complaint-card span { color: var(--ink-soft); }
.status-pill { border: 1px solid transparent; font-size: 0.75rem; letter-spacing: 0.04em; font-weight: 700; text-transform: uppercase; padding: 4px 10px; border-radius: 999px; display: inline-flex; align-items: center; }
.status-pill.success { background: #dcfce7; color: var(--success); }
.status-pill.warning, .required-chip, .countdown-chip { background: #fef3c7; color: var(--warning); }
.status-pill.danger { background: #fee2e2; color: var(--danger); }
.status-pill.muted, .optional-chip { background: #f1f5f9; color: var(--ink-soft); }
.required-chip, .countdown-chip, .optional-chip { padding: 4px 8px; font-size: 0.75rem; border-radius: 6px; font-weight: 600; }

.form-panel, .list-panel, .table-panel, .stage-panel, .insight-panel, .share-panel, .drawer-panel { padding: 24px; background: var(--panel-strong); border-radius: 16px; border: 1px solid var(--line); box-shadow: var(--shadow-sm); }
.form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }
.form-grid .wide { grid-column: 1 / -1; }
label { display: grid; gap: 8px; color: var(--ink-strong); font-weight: 600; font-size: 0.9rem; }
input, textarea, select { width: 100%; min-height: 44px; border-radius: 10px; border: 1px solid var(--line-strong); background: #fff; color: var(--ink-strong); padding: 10px 14px; outline: none; font-size: 0.95rem; transition: all 0.2s ease; box-shadow: var(--shadow-sm); }
textarea { min-height: 120px; resize: vertical; }
input:focus, textarea:focus, select:focus { border-color: var(--accent); box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.15); }
.checkbox-row { display: flex; align-items: center; gap: 12px; margin: 16px 0; font-weight: 500; cursor: pointer; }
.checkbox-row input { width: 20px; min-height: 20px; padding: 0; cursor: pointer; accent-color: var(--accent); }
.committee-panel, .upload-panel { margin-top: 16px; padding: 20px; border: 1px dashed var(--line-strong); border-radius: 16px; background: rgba(248, 250, 252, 0.5); }
.committee-grid, .uploaded-list, .document-rows, .complaint-list, .stage-grid, .notification-list, .mini-list, .evaluation-bids, .dashboard-stack { display: grid; gap: 16px; }
.committee-row, .uploaded-card, .document-actions, .action-row, .complaint-topline, .confirmation-headline, .supplier-meta, .supplier-footer, .section-heading, .toolbar-actions, .brand-primary, .brand-meta, .intro-actions, .drawer-link { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.upload-dropzone { border: 2px dashed var(--line-strong); background: rgba(241, 245, 249, 0.5); color: var(--ink-soft); display: inline-flex; align-items: center; justify-content: center; gap: 10px; padding: 16px 24px; border-radius: 12px; cursor: pointer; font-weight: 600; transition: all 0.2s ease; width: 100%; }
.upload-dropzone:hover { background: rgba(241, 245, 249, 1); border-color: var(--accent-strong); color: var(--accent-strong); }
.action-row { justify-content: flex-end; flex-wrap: wrap; margin-top: 24px; padding-top: 16px; border-top: 1px solid var(--line); }
.search-input { position: relative; display: inline-flex; align-items: center; gap: 10px; padding: 0 14px; border: 1px solid var(--line-strong); border-radius: 12px; min-width: min(320px, 100%); background: var(--panel-strong); box-shadow: var(--shadow-sm); transition: all 0.2s ease; }
.search-input:focus-within { border-color: var(--accent); box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.15); }
.search-input input { border: 0; box-shadow: none; min-height: 44px; padding: 0; background: transparent; flex: 1; }

.table-wrapper { margin-top: 16px; overflow: auto; border: 1px solid var(--line); border-radius: 16px; box-shadow: var(--shadow-sm); background: var(--panel-strong); }
table { width: 100%; border-collapse: collapse; min-width: 900px; }
thead th { text-align: left; font: 700 0.75rem/1 "Outfit", sans-serif; letter-spacing: 0.05em; text-transform: uppercase; color: var(--ink-soft); background: var(--line); padding: 14px 16px; }
tbody td { padding: 16px; border-bottom: 1px solid var(--line); vertical-align: top; font-size: 0.95rem; }
tbody tr:last-child td { border-bottom: none; }
tbody tr:hover td { background: rgba(248, 250, 252, 0.8); }
tbody tr.row-active td { background: var(--accent-soft); }
td strong, .stacked-data strong, .summary-stat strong, .registry-row strong, .confirmation-summary dd { color: var(--ink-strong); font-weight: 600; }
td span, .stacked-data span, .registry-row span, .summary-stat span, .notification-card p, .complaint-card p { display: block; color: var(--ink-soft); font-weight: 500; font-size: 0.9rem; margin-top: 4px; }

.dashboard-columns { grid-template-columns: minmax(0, 1fr) 340px; align-items: start; }
.submitted-layout { grid-template-columns: minmax(0, 1fr) 380px; }
.complaints-layout { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
.evaluation-layout { display: grid; grid-template-columns: 360px minmax(0, 1fr); gap: 24px; }
.stage-grid { grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); }
.stage-card { cursor: pointer; padding: 16px; background: var(--panel-strong); }
.stage-card.active-card, .stage-card:hover { transform: translateY(-2px); border-color: var(--accent); box-shadow: var(--shadow-md); }
.stage-card p, .stage-card span, .stage-card small { color: var(--ink-soft); }

.evaluation-summary-bar { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.summary-stat { border: 1px solid var(--line); border-radius: 12px; padding: 14px; background: var(--panel); }
.evaluation-card { padding: 20px; }
.evaluation-header { display: flex; justify-content: space-between; gap: 12px; align-items: start; margin-bottom: 16px; }
.evaluation-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-bottom: 16px; }
.evaluation-grid .wide { grid-column: 1 / -1; }
.drawer-panel { position: sticky; top: 120px; }
.security-note { padding: 14px; display: flex; align-items: start; gap: 12px; color: var(--warning); border-color: rgba(217, 119, 6, 0.2); background: rgba(217, 119, 6, 0.05); }
.registry-row { padding: 16px; }

.transparency-shell { display: grid; gap: 20px; }
.transparency-stats { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.transparency-grid { display: grid; grid-template-columns: 1.5fr 1fr; gap: 16px; }
.transparency-filters { display: grid; grid-template-columns: 1.5fr repeat(3, minmax(0, 1fr)); gap: 12px; margin-bottom: 12px; }
.transparency-detail-grid { display: grid; grid-template-columns: 1.2fr 1fr; gap: 20px; }
.detail-timeline-card, .detail-meta-card { padding: 20px; }
.detail-kv-grid { margin-top: 10px; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.detail-kv-grid span { display: block; font-size: 0.8rem; color: var(--ink-soft); text-transform: uppercase; letter-spacing: 0.06em; font-weight: 700; }
.detail-kv-grid strong { color: var(--ink-strong); font-size: 1rem; }
.timeline-list { margin: 12px 0 0; padding: 0; list-style: none; display: grid; gap: 16px; position: relative; }
.timeline-list::before { content: ''; position: absolute; top: 10px; bottom: 20px; left: 5px; width: 2px; background: var(--line); z-index: 0; }
.timeline-list li { display: grid; grid-template-columns: 24px minmax(0, 1fr); gap: 12px; align-items: start; position: relative; z-index: 1; }
.timeline-dot { width: 12px; height: 12px; margin-top: 6px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 0 4px var(--panel-strong), 0 0 0 6px var(--accent-soft); }
.timeline-list strong { font-size: 1.05rem; color: var(--ink-strong); }
.timeline-list p, .timeline-list small { margin: 4px 0 0; color: var(--ink-soft); line-height: 1.4; }

.detail-signal-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.signal-card { border: 1px solid var(--line); border-radius: 12px; padding: 14px; background: var(--panel); display: flex; gap: 12px; align-items: flex-start; }
.signal-card svg { color: var(--accent); flex-shrink: 0; }
.transparency-list { display: grid; gap: 12px; }
.transparency-card { border: 1px solid var(--line); border-radius: 16px; background: var(--panel-strong); padding: 20px; display: grid; gap: 12px; transition: transform 0.2s, box-shadow 0.2s; }
.transparency-card:hover { transform: translateY(-2px); box-shadow: var(--shadow-md); border-color: var(--line-strong); }
.transparency-card-head { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; }
.transparency-card-head strong { font-size: 1.1rem; color: var(--ink-strong); line-height: 1.3; }
.transparency-meta { display: flex; flex-wrap: wrap; gap: 8px 16px; font-size: 0.9rem; color: var(--ink-soft); }
.document-quicklist { display: flex; gap: 10px; flex-wrap: wrap; }

.report-shell { display: grid; gap: 16px; }
.report-toolbar { padding: 20px; display: flex; justify-content: space-between; align-items: center; background: var(--panel-strong); border: 1px solid var(--line); border-radius: 16px; box-shadow: var(--shadow-sm); }
.report-sheet { width: min(1000px, 100%); margin: 0 auto; border: 1px solid var(--line); border-radius: 20px; background: #ffffff; padding: 40px; box-shadow: var(--shadow-md); }
.report-header { border-bottom: 2px solid var(--line); margin-bottom: 24px; padding-bottom: 20px; }
.report-header h1 { margin: 0 0 8px; font: 800 1.75rem/1.2 "Outfit", sans-serif; color: var(--ink-strong); }
.report-section { margin-top: 20px; }
.report-section h3 { margin: 0 0 12px; font: 700 1.15rem/1.2 "Outfit", sans-serif; color: var(--ink-strong); }

@media print {
  body { background: none; }
  .app-shell::before, .app-shell::after, .brand-banner, .report-toolbar { display: none !important; }
  .report-sheet { box-shadow: none; border: none; padding: 0; width: 100%; }
  .app-main { width: 100%; margin-top: 0; }
  table { border: 1px solid #000; }
  thead th, tbody td { border: 1px solid #000; padding: 8px; }
}
"""

with open(r"C:\Users\Tabse\E-tender\frontend\src\theme-redesign.css", "w", encoding="utf-8") as f:
    f.write(content)
