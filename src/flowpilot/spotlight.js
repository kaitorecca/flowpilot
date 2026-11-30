// Spotlight + large view (accessibility). Uses driver.js (MIT) for the highlight overlay.
import { driver } from 'driver.js';
import driverCss from 'driver.js/dist/driver.css?inline';
if (typeof document !== 'undefined' && !document.getElementById('flowpilot-driver-css')) { const st = document.createElement('style'); st.id = 'flowpilot-driver-css'; st.textContent = driverCss; document.head.appendChild(st); }

let active = null;

export function spotlight(el, { title = '', text = '', buttons = false, side = 'bottom', align = 'start' } = {}) {
  clear();
  active = driver({
    animate: true,
    overlayOpacity: 0.5,
    stagePadding: 6,
    stageRadius: 8,
    allowClose: true,
    popoverClass: 'fp-popover',
    showButtons: buttons ? ['close'] : [],
  });
  active.highlight({ element: el, popover: title || text ? { title, description: text, side, align } : undefined });
}

/** Step-by-step guided tour (guide-only mode): user fills each field themselves. */
export function tour(steps, onDone) {
  clear();
  active = driver({
    showProgress: true,
    popoverClass: 'fp-popover',
    overlayOpacity: 0.5,
    nextBtnText: 'Next →',
    prevBtnText: '← Back',
    doneBtnText: 'Done',
    steps: steps.map((s) => ({ element: s.el, popover: { title: s.title, description: s.text, side: 'bottom', align: 'start' } })),
    onDestroyed: () => { active = null; onDone?.(); },
  });
  active.drive();
}

export function clear() {
  if (active) { try { active.destroy(); } catch {} active = null; }
}

/** Large view: zooms the host app (not the assistant) and enlarges spotlight popovers. */
export function setLargeView(on, root) {
  document.documentElement.classList.toggle('fp-large', on);
  for (const el of document.body.children) {
    if (el === root || el.classList.contains('driver-popover') || el.id === 'driver-popover-content') continue;
    if (el.tagName === 'SCRIPT' || el.tagName === 'svg') continue;
    el.style.zoom = on ? '1.3' : '';
  }
}
