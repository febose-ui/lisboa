/**
 * All W13 overlay styles are injected with the component, so mounting the UI
 * does not require editing the lead's global stylesheet.
 */
export const UI_STYLES = `
.lisboa-ui {
  --ink: #f7ecd6;
  --muted: #b9c0ae;
  --panel: rgba(14, 28, 26, 0.86);
  --panel-strong: rgba(12, 24, 22, 0.96);
  --line: rgba(240, 224, 190, 0.18);
  --accent: #e8a06c;
  --accent-soft: rgba(232, 160, 108, 0.16);
  --teal: #7fd0bd;
  --danger: #f08a72;
  --shadow: 0 18px 48px rgba(4, 12, 11, 0.42);
  position: fixed;
  inset: 0;
  z-index: 40;
  pointer-events: none;
  color: var(--ink);
  font: 0.875rem/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  -webkit-font-smoothing: antialiased;
}
.lisboa-ui *, .lisboa-ui *::before, .lisboa-ui *::after { box-sizing: border-box; }
.lisboa-ui [hidden] { display: none !important; }
.lisboa-ui button { font: inherit; }
.lisboa-ui p, .lisboa-ui h1, .lisboa-ui h2, .lisboa-ui h3 { margin: 0; }
.lisboa-kicker {
  font-size: 0.875rem;
  font-weight: 700;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--accent);
}
.lisboa-muted { color: var(--muted); }
.lisboa-small { font-size: 0.875rem; color: var(--muted); }

.lisboa-minimap-frame {
  position: absolute;
  top: 18px;
  right: 18px;
  width: 196px;
  padding: 8px 8px 6px;
  border: 1px solid var(--line);
  border-radius: 16px;
  background: var(--panel);
  box-shadow: var(--shadow);
  backdrop-filter: blur(10px);
  pointer-events: auto;
}
.lisboa-minimap {
  display: block;
  width: 100%;
  aspect-ratio: 1;
  border-radius: 10px;
  background: #efe6d2;
}
.lisboa-minimap-meta {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 4px 2px;
  font-size: 0.875rem;
  letter-spacing: 0.04em;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.lisboa-minimap-meta span:first-child { color: var(--ink); }

.lisboa-gps {
  position: absolute;
  top: 18px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  gap: 10px;
  align-items: flex-start;
  width: max-content;
  max-width: min(520px, calc(100vw - 460px));
  padding: 10px 16px 11px;
  border: 1px solid var(--line);
  border-left: 3px solid var(--accent);
  border-radius: 12px;
  background: var(--panel);
  box-shadow: var(--shadow);
  backdrop-filter: blur(10px);
}
.lisboa-gps-mark {
  width: 9px;
  height: 9px;
  margin-top: 8px;
  flex: none;
  border-radius: 2px;
  background: var(--accent);
  transform: rotate(45deg);
}
.lisboa-gps-copy { min-width: 0; }
.lisboa-gps-title {
  font-size: 0.875rem;
  font-weight: 650;
  letter-spacing: 0.01em;
  overflow-wrap: anywhere;
}
.lisboa-gps-detail {
  margin-top: 2px;
  font-size: max(.875rem,14px);
  color: var(--muted);
  overflow-wrap: anywhere;
}
.lisboa-gps[data-status="failed"] { border-left-color: var(--danger); }
.lisboa-gps[data-status="failed"] .lisboa-gps-mark { background: var(--danger); }

.lisboa-bottom-left {
  position: absolute;
  left: 18px;
  bottom: 18px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: flex-start;
}
.lisboa-speed-card {
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding: 6px 14px 8px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--panel);
  box-shadow: var(--shadow);
  backdrop-filter: blur(10px);
  font-variant-numeric: tabular-nums;
}
.lisboa-speed-value {
  font: 600 2.125rem/1 "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif;
  letter-spacing: -0.01em;
}
.lisboa-speed-unit { font-size: 0.875rem; color: var(--muted); letter-spacing: 0.08em; }
.lisboa-status-row { display: flex; gap: 6px; flex-wrap: wrap; }
.lisboa-pill {
  padding: 5px 10px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--panel);
  font-size: 0.875rem;
  font-variant-numeric: tabular-nums;
  backdrop-filter: blur(10px);
}
.lisboa-health {
  width: 96px;
  height: 29px;
  padding: 4px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--panel);
  backdrop-filter: blur(10px);
}
.lisboa-health span {
  display: block;
  height: 100%;
  width: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #6fb89e, #a9d5b6);
  transition: width 180ms ease-out;
}
.lisboa-health[data-low="true"] span { background: linear-gradient(90deg, #c9583f, #f08a72); }

.lisboa-mission-card {
  position: absolute;
  right: 18px;
  bottom: 52px;
  width: 236px;
  padding: 10px 14px 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--panel);
  box-shadow: var(--shadow);
  backdrop-filter: blur(10px);
}
.lisboa-mission-text { margin-top: 3px; font-size: 0.875rem; color: var(--ink); }
.lisboa-mission-card[data-empty="true"] .lisboa-mission-text { color: var(--muted); }

.lisboa-hint {
  position: absolute;
  right: 18px;
  bottom: 18px;
  padding: 5px 10px;
  border-radius: 8px;
  background: rgba(10, 20, 19, 0.7);
  font-size: 0.875rem;
  color: var(--muted);
  letter-spacing: 0.02em;
}
.lisboa-fixture-badge {
  position: absolute;
  top: 18px;
  left: 18px;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 11px;
  border: 1px dashed rgba(232, 160, 108, 0.5);
  border-radius: 999px;
  background: var(--panel);
  color: var(--accent);
  font-size: 0.875rem;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}
.lisboa-fixture-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--accent); }

.lisboa-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 38px;
  padding: 9px 14px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.05);
  color: var(--ink);
  cursor: pointer;
  text-align: left;
  transition: background 140ms ease, border-color 140ms ease, transform 140ms ease;
}
.lisboa-btn:hover { background: rgba(255, 255, 255, 0.11); border-color: rgba(240, 224, 190, 0.34); }
.lisboa-btn:active { transform: translateY(1px); }
.lisboa-btn:focus-visible, .lisboa-icon-btn:focus-visible, .lisboa-phone-tab:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.lisboa-btn-primary { background: var(--accent); border-color: var(--accent); color: #1a211e; font-weight: 650; }
.lisboa-btn-primary:hover { background: #f0b183; border-color: #f0b183; }
.lisboa-btn-ghost { background: transparent; }
.lisboa-btn[aria-pressed="true"] { background: var(--accent-soft); border-color: rgba(232, 160, 108, 0.6); }
.lisboa-icon-btn {
  appearance: none;
  width: 34px;
  height: 34px;
  display: inline-grid;
  place-items: center;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.05);
  color: var(--ink);
  font-size: 1.125rem;
  line-height: 1;
  cursor: pointer;
}
.lisboa-icon-btn:hover { background: rgba(255, 255, 255, 0.12); }

.lisboa-map-overlay {
  position: fixed;
  inset: 0;
  z-index: 10;
  display: grid;
  place-items: center;
  padding: clamp(10px, 2.2vw, 28px);
  background: rgba(6, 14, 13, 0.74);
  backdrop-filter: blur(3px);
  pointer-events: auto;
}
.lisboa-map-panel {
  display: flex;
  flex-direction: column;
  width: min(1360px, 100%);
  height: min(92dvh, 920px);
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: 18px;
  background: var(--panel-strong);
  box-shadow: 0 30px 80px rgba(0, 0, 0, 0.5);
}
.lisboa-map-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 18px 12px;
  border-bottom: 1px solid var(--line);
}
.lisboa-map-head h2 {
  margin-top: 2px;
  font: 550 1.5rem/1.35 var(--lb-font-display, Georgia, serif);
  letter-spacing: 0.02em;
}
.lisboa-map-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.lisboa-mission-pin {
  position: absolute;
  transform: translate(-50%, calc(-100% - 8px));
  border: 1px solid #392e1b;
  border-radius: 6px;
  padding: 7px 11px;
  background: #ffda84;
  color: #242311;
  font: 700 0.875rem/1.2 system-ui, sans-serif;
  white-space: nowrap;
  cursor: pointer;
}
.lisboa-mission-pin::after {
  content: "";
  position: absolute;
  left: 50%;
  top: 100%;
  transform: translateX(-50%);
  border: 8px solid transparent;
  border-top-color: #ffda84;
}
.lisboa-mission-pin:hover, .lisboa-mission-pin:focus-visible { outline: 3px solid #164745; }
.lisboa-map-stage { overflow: hidden; position: relative; flex: 1; min-height: 0; }
.lisboa-map-canvas { display: block; width: 100%; height: 100%; cursor: grab; touch-action: none; }
.lisboa-map-canvas[data-dragging="true"] { cursor: grabbing; }
.lisboa-scale-bar {
  position: absolute;
  left: 14px;
  bottom: 14px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 9px;
  border-radius: 8px;
  background: rgba(10, 20, 19, 0.78);
  color: var(--ink);
  font-size: max(.875rem,14px);
  font-variant-numeric: tabular-nums;
}
.lisboa-scale-line { display: block; height: 5px; border: 1px solid rgba(247, 236, 214, 0.7); border-top: 0; }
.lisboa-map-place {
  position: absolute;
  top: 12px;
  left: 50%;
  transform: translateX(-50%);
  max-width: 60%;
  padding: 6px 12px;
  border-radius: 999px;
  background: rgba(10, 20, 19, 0.8);
  font-size: 0.875rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.lisboa-map-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 10px 18px 12px;
  border-top: 1px solid var(--line);
  flex-wrap: wrap;
}
.lisboa-legend { display: flex; gap: 12px; flex-wrap: wrap; }
.lisboa-legend-item { display: inline-flex; align-items: center; gap: 5px; font-size: max(.875rem,14px); color: var(--muted); }
.lisboa-legend-swatch { width: 16px; height: 4px; border-radius: 2px; }
.lisboa-map-hint { font-size: max(.875rem,14px); color: var(--muted); }

.lisboa-modal {
  position: fixed;
  inset: 0;
  z-index: 20;
  display: grid;
  place-items: center;
  padding: 20px;
  background: rgba(5, 12, 11, 0.66);
  backdrop-filter: blur(4px);
  pointer-events: auto;
}
.lisboa-modal-top { z-index: 30; }
.lisboa-dialog {
  width: min(420px, 100%);
  border: 1px solid var(--line);
  border-radius: 18px;
  background: var(--panel-strong);
  box-shadow: 0 30px 80px rgba(0, 0, 0, 0.5);
}
.lisboa-pause { padding: 24px; }
.lisboa-pause h2 {
  margin-top: 4px;
  font: 500 2.125rem/1 "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif;
}
.lisboa-pause .lisboa-muted { margin-top: 6px; }
.lisboa-menu { display: flex; flex-direction: column; gap: 8px; margin: 20px 0 16px; }

.lisboa-phone {
  position: relative;
  display: flex;
  flex-direction: column;
  width: min(370px, 100%);
  height: min(650px, 88dvh);
  padding: 10px 12px 16px;
  border: 1px solid rgba(240, 224, 190, 0.24);
  border-radius: 34px;
  background: #0c1917;
  box-shadow: 0 34px 90px rgba(0, 0, 0, 0.6);
  overflow: hidden;
}
.lisboa-phone-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 10px 8px;
  font-size: 0.875rem;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.lisboa-phone-notch { width: 86px; height: 18px; border-radius: 999px; background: #050d0c; }
.lisboa-phone-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 8px 10px;
}
.lisboa-phone-head h2 {
  font: 500 1.375rem/1.1 "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif;
}
.lisboa-phone-head button {
  appearance: none;
  width: 30px;
  height: 30px;
  border: 1px solid var(--line);
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.05);
  color: var(--ink);
  cursor: pointer;
}
.lisboa-phone-tabs { display: flex; gap: 4px; padding: 0 6px 10px; }
.lisboa-phone-tab {
  flex: 1;
  padding: 8px 6px;
  border: 1px solid transparent;
  border-radius: 9px;
  background: transparent;
  color: var(--muted);
  font-size: 0.875rem;
  cursor: pointer;
}
.lisboa-phone-tab[aria-selected="true"] {
  background: var(--accent-soft);
  border-color: rgba(232, 160, 108, 0.4);
  color: var(--ink);
}
.lisboa-phone-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 2px 6px;
  scrollbar-width: thin;
}
.lisboa-phone-home {
  appearance: none;
  width: 120px;
  height: 4px;
  margin: 10px auto 0;
  border: 0;
  border-radius: 999px;
  background: rgba(247, 236, 214, 0.32);
  cursor: pointer;
}
.lisboa-phone-sec { margin-bottom: 16px; }
.lisboa-phone-sec h3 {
  margin-bottom: 6px;
  font-size: 0.875rem;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--muted);
}
.lisboa-dest {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 11px;
  margin-bottom: 6px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.04);
  color: var(--ink);
  cursor: pointer;
  text-align: left;
}
.lisboa-dest:hover { background: rgba(255, 255, 255, 0.09); }
.lisboa-dest strong { display: block; font-size: 0.875rem; font-weight: 600; }
.lisboa-dest span { font-size: 0.875rem; color: var(--muted); }
.lisboa-dest-distance { font-variant-numeric: tabular-nums; color: var(--accent) !important; }
.lisboa-message {
  padding: 10px 11px;
  margin-bottom: 7px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.04);
}
.lisboa-message header { display: flex; justify-content: space-between; gap: 8px; margin-bottom: 3px; }
.lisboa-message strong { font-size: 0.875rem; }
.lisboa-message time { font-size: 0.875rem; color: var(--muted); }
.lisboa-message p { font-size: 0.875rem; color: var(--muted); }

.lisboa-sheet { width: min(520px, 100%); max-height: min(84dvh, 720px); display: flex; flex-direction: column; }
.lisboa-sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 20px 12px;
  border-bottom: 1px solid var(--line);
}
.lisboa-sheet-head h2 {
  font: 550 1.5rem/1.35 var(--lb-font-display, Georgia, serif);
}
.lisboa-sheet-head button {
  appearance: none;
  width: 30px;
  height: 30px;
  border: 1px solid var(--line);
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.05);
  color: var(--ink);
  cursor: pointer;
}
.lisboa-sheet-body { padding: 16px 20px 22px; overflow: auto; }
.lisboa-field { display: flex; flex-direction: column; gap: 7px; padding: 12px 0; border-bottom: 1px solid rgba(240, 224, 190, 0.1); }
.lisboa-field:last-child { border-bottom: 0; }
.lisboa-field-label { font-size: 0.875rem; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
.lisboa-seg { display: flex; gap: 6px; flex-wrap: wrap; }
.lisboa-seg .lisboa-btn { min-height: 34px; padding: 6px 12px; font-size: 0.875rem; }
.lisboa-credits h3 { margin: 16px 0 6px; font-size: 0.875rem; letter-spacing: 0.1em; text-transform: uppercase; color: var(--accent); }
.lisboa-credits h3:first-child { margin-top: 0; }
.lisboa-credits ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.lisboa-credits li {
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.03);
}
.lisboa-credits a { color: var(--teal); text-decoration: none; font-weight: 600; }
.lisboa-credits a:hover { text-decoration: underline; }
.lisboa-credit-line { font-size: 0.875rem; color: var(--muted); margin-top: 3px; }
.lisboa-fixture-notice {
  margin-top: 16px;
  padding: 10px 12px;
  border: 1px dashed rgba(232, 160, 108, 0.5);
  border-radius: 10px;
  color: var(--accent);
  font-size: 0.875rem;
}

@media (max-width: 860px) {
  .lisboa-minimap-frame { width: 148px; top: 12px; right: 12px; }
  .lisboa-gps { top: auto; bottom: 96px; left: 12px; right: 12px; transform: none; max-width: none; width: auto; }
  .lisboa-mission-card { display: none; }
  .lisboa-bottom-left { left: 12px; bottom: 12px; }
  .lisboa-hint { display: none; }
  .lisboa-fixture-badge { top: 12px; left: 12px; }
  .lisboa-map-panel { height: 94dvh; }
  .lisboa-map-head { align-items: flex-start; flex-direction: column; }
  .lisboa-map-foot { align-items: flex-start; flex-direction: column; }
}
@media (max-width: 520px) {
  .lisboa-minimap-frame { width: 118px; }
  .lisboa-speed-value { font-size: 1.625rem; }
  .lisboa-speed-card { padding: 4px 10px 6px; }
  .lisboa-gps { bottom: 84px; }
  .lisboa-health { width: 72px; height: 25px; }
  .lisboa-pill { padding: 4px 8px; font-size: 0.875rem; }
}
@media (prefers-reduced-motion: reduce) {
  .lisboa-ui *, .lisboa-ui *::before, .lisboa-ui *::after {
    transition-duration: 0.01ms !important;
    animation-duration: 0.01ms !important;
  }
}
`;
