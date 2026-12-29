// Multi-touch input: joystick, camera drag and on-screen buttons. Each pointer is tracked by id.
export const input = { jx: 0, jy: 0, lookX: 0, lookY: 0, lastLook: 0, held: {} };
let stickId = null, lookId = null, lx = 0, ly = 0;
const $ = id => document.getElementById(id);

export function releaseAll() {
  for (const k in input.held) input.held[k] = false;
  stickId = lookId = null;
  input.jx = input.jy = 0;
  $('knob').style.transform = '';
  document.querySelectorAll('button.on').forEach(b => b.classList.remove('on'));
}

export function initControls(onPress, onRelease) {
  const stick = $('stick'), knob = $('knob'), look = $('look');
  const capture = (el, id) => { try { el.setPointerCapture(id); } catch (e) { /* pointer already gone */ } };
  const move = e => {
    const b = stick.getBoundingClientRect(), max = b.width * 0.36;
    const x = e.clientX - b.left - b.width / 2, y = e.clientY - b.top - b.height / 2;
    const d = Math.hypot(x, y), n = Math.min(d, max) / (d || 1);
    input.jx = x * n / max; input.jy = y * n / max;
    knob.style.transform = `translate(${x * n}px,${y * n}px)`;
  };
  stick.addEventListener('pointerdown', e => { stickId = e.pointerId; capture(stick, e.pointerId); move(e); });
  stick.addEventListener('pointermove', e => { if (e.pointerId === stickId) move(e); });
  const endStick = e => { if (e.pointerId !== stickId) return; stickId = null; input.jx = input.jy = 0; knob.style.transform = ''; };
  stick.addEventListener('pointerup', endStick);
  stick.addEventListener('pointercancel', endStick);

  look.addEventListener('pointerdown', e => {
    if (lookId !== null || e.clientX < innerWidth * 0.35) return;
    lookId = e.pointerId; lx = e.clientX; ly = e.clientY; capture(look, e.pointerId);
  });
  look.addEventListener('pointermove', e => {
    if (e.pointerId !== lookId) return;
    input.lookX += e.clientX - lx; input.lookY += e.clientY - ly;
    lx = e.clientX; ly = e.clientY; input.lastLook = performance.now();
  });
  const endLook = e => { if (e.pointerId === lookId) lookId = null; };
  look.addEventListener('pointerup', endLook);
  look.addEventListener('pointercancel', endLook);

  document.querySelectorAll('button[data-k]').forEach(btn => {
    const k = btn.dataset.k;
    let id = null;
    btn.addEventListener('pointerdown', e => {
      e.preventDefault(); id = e.pointerId; capture(btn, id);
      input.held[k] = true; btn.classList.add('on'); onPress(k);
    });
    const up = e => {
      if (e.pointerId !== id) return;
      id = null; input.held[k] = false; btn.classList.remove('on'); onRelease(k);
    };
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => btn.addEventListener(t, up));
  });

  // stop page scroll, pinch zoom, pull-to-refresh and long-press menus
  const stop = e => e.preventDefault();
  document.addEventListener('touchmove', stop, { passive: false });
  document.addEventListener('gesturestart', stop);
  document.addEventListener('dblclick', stop);
  document.addEventListener('contextmenu', stop);
}
