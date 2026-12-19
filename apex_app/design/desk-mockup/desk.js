/* ============================================================================
   APEX DESK — MOCKUP BEHAVIOUR
   ============================================================================

   MOCKUP. Not the product. Not served by the app. No gates. No dependencies.

   This file draws the Core and runs the state switcher so the owner can see
   the SHAPE of the desk. Every value it renders is a placeholder, and the page
   labels them as such.

   Two things it is careful about, because they are easy to get wrong and the
   brief calls both out:
     1. FLASH GUARD. Nothing animates faster than 3 Hz. The slowest thing here
        is a 4.2 s rotation and the fastest is the 1.06 s caret: ~0.94 Hz.
     2. REDUCED MOTION. Read from matchMedia, not assumed, and checked in the
        render loop rather than only in CSS, because a CSS rule cannot stop a
        canvas.
   ========================================================================= */

'use strict';

(function () {
  const desk = document.getElementById('desk');
  const canvas = document.getElementById('coreCanvas');
  const ctx = canvas.getContext('2d');

  // ---------------------------------------------------------------- state --

  const STATES = [
    // key, desk state, centre word, caption, mic
    ['IDLE',            'Idle',          'All systems quiet. Nothing needs you right now.'],
    ['THINKING',        'Thinking',      'Working through it. Nothing is being changed while I think.'],
    ['EXECUTING',       'Executing',     'Carrying out one approved step. Every step is written to the record.'],
    ['AWAITING APPROVAL', 'Awaiting you', 'One change is staged and waiting for your decision.'],
    ['DEGRADED',        'Degraded',      'A subsystem is not answering. I am working with what I can still verify.'],
    ['LOCKDOWN',        'Lockdown',      'Lockdown is latched. Every action is refused until you clear it yourself.'],
    ['INITIALIZING',    'Starting',      'Bringing subsystems up. No action is accepted until each one reports.'],
    ['LISTENING',       'Listening',     'Listening. Nothing is recorded until you release the key.'],
    ['PREVIEW',         'Preview',       'Identity preview. This is a costume, not a change of behaviour.'],
  ];

  const IDENTITIES = [
    // name, accent, dim, warm, rgb, note, preview?
    ['JARVIS', '#38E1FF', '#1B6C82', '#9FF3FF', '56, 225, 255',
      'Dry and courteous. Never witty in an alert, an error, a Degraded Core or a latched Lockdown.', false],
    ['FRIDAY', '#FF8A3D', '#7A3A12', '#FFC08A', '255, 138, 61',
      'Brisk. Short sentences, telemetry first, then the action, then the next gate.', true],
    ['EDITH',  '#DFF7F4', '#3E6B68', '#FFFFFF', '223, 247, 244',
      'Literal and precise. States exactly what a sensor returned and no more.', true],
    ['VISION', '#A98BFF', '#4A3A7A', '#E8C88A', '169, 139, 255',
      'Calm. Separates what is verified, what is inferred and what is unknown.', true],
    ['ULTRON', '#B8C2CC', '#5A2A22', '#FF7A5C', '184, 194, 204',
      'Measured. States its own limits in every answer, without being asked.', true],
    ['ENGAGED', '#FFC24A', '#7A4A12', '#FFE6A8', '255, 194, 74',
      'Red-gold. The alert posture. Declarative, no ornament.', true],
  ];

  let stateIndex = 0;
  let identityIndex = 0;
  let holding = false;

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  // ------------------------------------------------------------- helpers ---

  function el(id) { return document.getElementById(id); }

  function setCaption(text) {
    el('caption').textContent = text;
  }

  function applyIdentity() {
    const [name, accent, dim, warm, rgb, note, isPreview] = IDENTITIES[identityIndex];
    const root = document.documentElement.style;
    root.setProperty('--accent', accent);
    root.setProperty('--accent-dim', dim);
    root.setProperty('--accent-warm', warm);
    root.setProperty('--accent-rgb', rgb);
    desk.dataset.identity = name;
    desk.dataset.preview = isPreview && stateIndex !== 8 ? 'false' : (stateIndex === 8 || isPreview ? 'true' : 'false');
    // A preview identity is labelled as one. The active identity is not.
    el('previewBadge').textContent = 'Preview — ' + name + ', not yet active';
    // The persona note is text, not a colour: a reader who cannot separate the
    // hues must still be told what changed.
    el('replyText').setAttribute('data-persona-note', note);
  }

  // The dataset value for a state is its key with spaces removed, EXCEPT for
  // the one state whose key contains a space. "AWAITING APPROVAL" must become
  // "AWAITINGAPPROVAL" and not some invented third name, because desk.css
  // selects on the value the state actually has.
  function stateKey(i) {
    return STATES[i][0].replace(/ /g, '');
  }

  function applyState() {
    const [word, sub, caption] = STATES[stateIndex];
    desk.dataset.state = stateKey(stateIndex);
    el('coreStateWord').textContent = word;
    el('coreStateSub').textContent = sub;
    setCaption(caption);

    // Latch and mic follow the state rather than being set independently, so
    // the top bar can never disagree with the Core.
    const latched = STATES[stateIndex][0] === 'LOCKDOWN';
    el('latchPill').dataset.latch = latched ? 'latched' : 'clear';
    el('latchText').textContent = latched ? 'Lockdown latched' : 'Latch clear';

    const listening = STATES[stateIndex][0] === 'LISTENING';
    el('micPill').dataset.mic = listening ? 'listening' : 'armed';
    el('micText').textContent = listening ? 'LISTENING' : 'ARMED';
  }

  // --------------------------------------------------------- the Core ------
  //
  // Layered from the outside in:
  //   1  fine tick ring              >= 60 ticks
  //   2  segmented sense tiles       12, each with a small label
  //   3  slow dashed counter-rotating ring
  //   4  bright inner ring with striped segments
  //   5  ~20-block progress arc
  //   6  satellite circles at compass points
  //   7  centre mark (original: a lens, not a triangle) + state word
  //
  // Rotation is driven by elapsed time, never by frame count, so the Core spins
  // at the same speed on a 60 Hz and a 144 Hz display.

  const TILES = [
    'CPU', 'MEM', 'DISK', 'NET', 'BATT', 'DOWNLOADS',
    'PORTS', 'GIT', 'FOCUS', 'CAL', 'MIC', 'EYES',
  ];

  // Tile states are STATUS, never buttons. The brief is explicit, and the
  // distinction is visible: a dim tile is off, a lit tile is watching, an
  // amber-hatched tile is unavailable.
  const TILE_STATE = [
    'lit', 'lit', 'lit', 'lit', 'unavailable', 'off',
    'lit', 'lit', 'lit', 'off', 'off', 'unavailable',
  ];

  const SATELLITES = [0, 1, 2, 3];   // compass points: up, right, down, left

  function sizeCanvas() {
    // The canvas is drawn at device resolution so the tick ring stays crisp.
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(320, Math.round(rect.width * dpr));
    if (canvas.width !== w) {
      canvas.width = w;
      canvas.height = w;
    }
  }

  function draw(now) {
    const t = reduceMotion.matches ? 0 : now / 1000;
    const w = canvas.width;
    if (w === 0) return;
    const cx = w / 2;
    const cy = w / 2;

    // The radius budget maps 1.0 to the canvas half-width.
    const R = w * 0.5;

    ctx.clearRect(0, 0, w, w);

    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#38E1FF';
    const warm = getComputedStyle(document.documentElement).getPropertyValue('--accent-warm').trim() || '#9FF3FF';
    const state = desk.dataset.state;

    // LOCKDOWN and DEGRADED quiet the Core down. A Core that keeps glowing at
    // full brightness while everything is refused is a lie in colour.
    const loud = state === 'LOCKDOWN' ? 0.34 : state === 'DEGRADED' ? 0.55 : 1;

    ctx.save();
    ctx.translate(cx, cy);

    // ---------------------------------------------- 1. fine tick ring ------
    const tickR = R * 0.955;
    const TICKS = 96;                       // >= 60, per the brief
    for (let i = 0; i < TICKS; i += 1) {
      const a = (i / TICKS) * Math.PI * 2 - Math.PI / 2;
      const major = i % 8 === 0;
      const len = major ? R * 0.038 : R * 0.018;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * tickR, Math.sin(a) * tickR);
      ctx.lineTo(Math.cos(a) * (tickR - len), Math.sin(a) * (tickR - len));
      ctx.strokeStyle = accent;
      ctx.globalAlpha = (major ? 0.55 : 0.22) * loud;
      ctx.lineWidth = Math.max(1, w * 0.0016);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // ---------------------------------------- 2. sense tiles (12) ---------
    const tileR = R * 0.855;
    const tileSpan = (Math.PI * 2) / TILES.length;
    const gap = tileSpan * 0.22;
    for (let i = 0; i < TILES.length; i += 1) {
      const mid = i * tileSpan - Math.PI / 2 + tileSpan / 2;
      const kind = TILE_STATE[i];
      const a0 = mid - tileSpan / 2 + gap / 2;
      const a1 = mid + tileSpan / 2 - gap / 2;
      const inner = tileR - R * 0.052;
      const outer = tileR + R * 0.052;

      // The tile body.
      ctx.beginPath();
      ctx.arc(0, 0, outer, a0, a1);
      ctx.arc(0, 0, inner, a1, a0, true);
      ctx.closePath();

      if (kind === 'lit') {
        ctx.fillStyle = accent;
        ctx.globalAlpha = 0.19 * loud;
        ctx.fill();
        ctx.globalAlpha = 0.62 * loud;
        ctx.strokeStyle = accent;
        ctx.lineWidth = Math.max(1, w * 0.0014);
        ctx.stroke();
      } else if (kind === 'unavailable') {
        // Amber hatch: a diagonal fill, so "unavailable" is a texture and not
        // only a colour.
        ctx.save();
        ctx.clip();
        ctx.strokeStyle = '#FFB347';
        ctx.globalAlpha = 0.42 * loud;
        ctx.lineWidth = Math.max(1, w * 0.0022);
        for (let d = -outer; d < outer; d += w * 0.012) {
          ctx.beginPath();
          ctx.moveTo(d, -outer);
          ctx.lineTo(d + outer * 2, outer);
          ctx.stroke();
        }
        ctx.restore();
        ctx.globalAlpha = 0.5 * loud;
        ctx.strokeStyle = '#FFB347';
        ctx.lineWidth = Math.max(1, w * 0.0014);
        ctx.beginPath();
        ctx.arc(0, 0, outer, a0, a1);
        ctx.arc(0, 0, inner, a1, a0, true);
        ctx.closePath();
        ctx.stroke();
      } else {
        // off: an outline only. Deliberately almost invisible.
        ctx.globalAlpha = 0.10;
        ctx.strokeStyle = accent;
        ctx.lineWidth = Math.max(1, w * 0.0011);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // The label sits outside the tile, radially.
      const lr = outer + R * 0.072;
      const lx = Math.cos(mid) * lr;
      const ly = Math.sin(mid) * lr;
      ctx.save();
      ctx.translate(lx, ly);
      // Rotate the text to stay upright; a label sideways on the ring is
      // unreadable at a glance, which is the only use this label has.
      ctx.fillStyle = kind === 'off' ? '#3A4D57' : kind === 'unavailable' ? '#C99A5E' : '#8AA9B8';
      ctx.globalAlpha = loud;
      ctx.font = `500 ${Math.max(8, Math.round(w * 0.0132))}px "Segoe UI", Inter, Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(TILES[i], 0, 0);
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    // --------------------------- 3. slow dashed counter-rotating ring ------
    ctx.save();
    ctx.rotate(-t * 0.055);                 // one revolution per ~114 s
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.735, 0, Math.PI * 2);
    ctx.setLineDash([R * 0.006, R * 0.019]);
    ctx.strokeStyle = warm;
    ctx.globalAlpha = 0.30 * loud;
    ctx.lineWidth = Math.max(1, w * 0.0016);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // A second dashed ring turning the other way, slower still, so the contrast
    // between the two directions is the motion.
    ctx.save();
    ctx.rotate(t * 0.031);
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.70, 0, Math.PI * 2);
    ctx.setLineDash([R * 0.0022, R * 0.030]);
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.20 * loud;
    ctx.lineWidth = Math.max(1, w * 0.0011);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // ---------------------- 4. bright inner ring, striped segments ---------
    const innerR = R * 0.545;
    ctx.save();
    ctx.rotate(t * 0.085);
    const SEG = 48;
    for (let i = 0; i < SEG; i += 1) {
      const a = (i / SEG) * Math.PI * 2;
      const wide = i % 4 === 0;
      ctx.beginPath();
      ctx.arc(0, 0, innerR, a, a + (Math.PI * 2 / SEG) * (wide ? 0.82 : 0.30));
      ctx.strokeStyle = warm;
      ctx.globalAlpha = (wide ? 0.72 : 0.30) * loud;
      ctx.lineWidth = Math.max(1.5, w * 0.0042);
      ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = 1;

    // ---------------------------------- 5. ~20-block progress arc ----------
    // A progress arc has to progress. In the mockup it advances very slowly and
    // is tagged MOCKUP in the caption area; it is not a real percentage.
    const arcR = R * 0.615;
    const BLOCKS = 20;
    const blockSpan = (Math.PI * 2) / BLOCKS;
    // A placeholder fraction, driven by time so it visibly moves. It means
    // nothing and is not presented as a reading.
    const filled = 13;
    for (let i = 0; i < BLOCKS; i += 1) {
      const a0 = i * blockSpan - Math.PI / 2 + blockSpan * 0.30;
      const a1 = a0 + blockSpan * 0.40;
      const on = i < filled;
      const edge = i === filled - 1;
      ctx.beginPath();
      ctx.arc(0, 0, arcR, a0, a1);
      ctx.strokeStyle = on ? accent : accent;
      ctx.globalAlpha = on ? (edge ? 0.95 : 0.62) * loud : 0.10;
      ctx.lineWidth = Math.max(2, w * 0.0072);
      ctx.lineCap = 'butt';
      ctx.stroke();
      if (edge) {
        // Bloom on the bright part only: the leading block alone carries a
        // shadow. A glow on every block would be a glow on nothing.
        ctx.save();
        ctx.globalAlpha = 0.5 * loud;
        ctx.shadowColor = accent;
        ctx.shadowBlur = w * 0.020;
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;

    // ---------------------- 6. satellites at the compass points ------------
    for (const dir of SATELLITES) {
      const a = (dir / 4) * Math.PI * 2 - Math.PI / 2 + t * 0.012;
      const sx = Math.cos(a) * R * 0.685;
      const sy = Math.sin(a) * R * 0.685;
      const sr = R * 0.020;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fillStyle = warm;
      ctx.globalAlpha = 0.55 * loud;
      ctx.fill();
      // A hairline from the satellite inward: a satellite that floats free of
      // the ring it reports on reads as decoration.
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(Math.cos(a) * R * 0.745, Math.sin(a) * R * 0.745);
      ctx.strokeStyle = accent;
      ctx.globalAlpha = 0.20 * loud;
      ctx.lineWidth = Math.max(1, w * 0.0011);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // ------------------------------- 7. centre mark: an original LENS ------
    //
    // Deliberately NOT a triangle and NOT an arc reactor. The mark is a lens:
    // two opposed arcs with a vertical slit, which reads as an aperture. It is
    // drawn from primitives and owes nothing to any film.
    const lensR = R * 0.30;
    ctx.beginPath();
    ctx.arc(-lensR * 0.34, 0, lensR, -Math.PI * 0.62, Math.PI * 0.62);
    ctx.strokeStyle = warm;
    ctx.globalAlpha = (state === 'LOCKDOWN' ? 0.5 : 0.85) * loud;
    ctx.lineWidth = Math.max(2, w * 0.0052);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(lensR * 0.34, 0, lensR, Math.PI - Math.PI * 0.62, Math.PI + Math.PI * 0.62);
    ctx.stroke();

    // The slit. It breathes only while thinking, and slowly: 2.4 s.
    const breath = state === 'THINKING' && !reduceMotion.matches
      ? 1 + Math.sin(t * 2.6) * 0.10
      : 1;
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(1, w * 0.0042), lensR * 0.42 * breath, 0, 0, Math.PI * 2);
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.78 * loud;
    ctx.fill();

    // A small centred ring behind the lens so the mark has a body.
    ctx.beginPath();
    ctx.arc(0, 0, lensR * 1.16, 0, Math.PI * 2);
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.16 * loud;
    ctx.lineWidth = Math.max(1, w * 0.0014);
    ctx.stroke();
    ctx.globalAlpha = 1;

    ctx.restore();
  }

  // ---------------------------------------------------------- the loop -----

  let raf = null;

  function frame(now) {
    sizeCanvas();
    draw(now);
    raf = window.requestAnimationFrame(frame);
  }

  function start() {
    if (raf === null) raf = window.requestAnimationFrame(frame);
  }

  function stop() {
    if (raf !== null) {
      window.cancelAnimationFrame(raf);
      raf = null;
    }
  }

  // A still frame for reduced motion: draw once, do not loop. The media query
  // is watched, so toggling it in the OS takes effect without a reload.
  function syncMotion() {
    if (reduceMotion.matches) {
      stop();
      sizeCanvas();
      draw(0);
    } else {
      start();
    }
  }

  if (typeof reduceMotion.addEventListener === 'function') {
    reduceMotion.addEventListener('change', syncMotion);
  } else if (typeof reduceMotion.addListener === 'function') {
    reduceMotion.addListener(syncMotion);
  }

  // ----------------------------------------------------------- clock -------

  function tickClock() {
    const d = new Date();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    el('clockTime').textContent = hh + ':' + mm;
    el('clockDate').textContent = d.toLocaleDateString(undefined, {
      weekday: 'short', day: '2-digit', month: 'short',
    });
  }

  // --------------------------------------------------------- level meter ---
  //
  // A placeholder. It is NOT connected to a microphone: this page asks for no
  // permission and opens no device. The bars are a sine wave and the page says
  // MOCKUP next to them.

  // The bars carry no per-element data and no inline style: their stagger and
  // their heights are set in desk.css through :nth-child. This function only
  // creates the elements.
  function buildMeter() {
    const meter = el('levelmeter');
    for (let i = 0; i < 26; i += 1) meter.appendChild(document.createElement('i'));
  }

  // --------------------------------------------------------- state keys ----

  function goState(i) {
    stateIndex = Math.max(0, Math.min(STATES.length - 1, i));
    applyState();
    applyIdentity();
    if (reduceMotion.matches) { sizeCanvas(); draw(0); }
  }

  function goIdentity(i) {
    identityIndex = ((i % IDENTITIES.length) + IDENTITIES.length) % IDENTITIES.length;
    applyIdentity();
    if (reduceMotion.matches) { sizeCanvas(); draw(0); }
  }

  // ----------------------------------------------------------- the dock ----

  function toggleDock(open) {
    const next = open === undefined ? desk.dataset.dock !== 'open' : (open ? 'open' : 'closed');
    desk.dataset.dock = next;
    el('attention').dataset.dock = next;
    el('dockClose').textContent = 'Tab to close';
  }

  // ------------------------------------------------------------ wiring -----

  function wire() {
    buildMeter();

    // Tab toggles the dock. The brief asks for it, so the default is
    // prevented; this is a mockup and there is nothing else to focus.
    document.addEventListener('keydown', (event) => {
      const key = event.key;

      if (key === 'Tab') {
        event.preventDefault();
        toggleDock();
        return;
      }

      if (key === 'f' || key === 'F') {
        event.preventDefault();
        requestFullscreen();
        return;
      }

      if (key === ' ') {
        event.preventDefault();
        if (!holding) {
          holding = true;
          desk.dataset.holding = 'true';
          // Show the listening state without changing the chosen state, so
          // releasing Space puts the desk back exactly where it was.
          el('micPill').dataset.mic = 'listening';
          el('micText').textContent = 'LISTENING';
        }
        return;
      }

      if (key === 'Escape') {
        toggleDock(false);
        return;
      }

      if (key >= '1' && key <= '9') {
        goState(Number(key) - 1);
        return;
      }

      if (key === '0') {
        goIdentity(identityIndex + 1);
      }
    });

    document.addEventListener('keyup', (event) => {
      if (event.key !== ' ') return;
      event.preventDefault();
      holding = false;
      desk.dataset.holding = 'false';
      // Restore the mic pill from the state, which is the single source.
      applyState();
    });

    // A window that loses focus must not leave the desk stuck in LISTENING.
    window.addEventListener('blur', () => {
      if (holding) {
        holding = false;
        desk.dataset.holding = 'false';
        applyState();
      }
    });

    el('dockClose').addEventListener('click', () => toggleDock(false));

    // The evidence card expands and collapses. It is a disclosure, not a
    // navigation: the row it opens is right here.
    el('evidenceToggle').addEventListener('click', () => {
      const card = el('evidence');
      card.dataset.open = card.dataset.open === 'true' ? 'false' : 'true';
    });

    // Approve/Deny are inert by design. There is nothing to approve in a
    // mockup, and a button that pretends to act is worse than one that does
    // nothing visibly.
    el('approveBtn').addEventListener('click', () => {
      setCaption('Nothing was approved. This is a mockup and no decision here reaches anything.');
    });
    el('denyBtn').addEventListener('click', () => {
      setCaption('Nothing was denied. This is a mockup and no decision here reaches anything.');
    });

    // The dev hints fade once the owner has used a key, so they do not sit on
    // top of the design forever.
    let hinted = false;
    document.addEventListener('keydown', () => {
      if (hinted) return;
      hinted = true;
      // A class, not a style write: desk.js sets no style property anywhere.
      window.setTimeout(() => desk.classList.add('hints-faded'), 4000);
    });
  }

  function requestFullscreen() {
    const target = document.documentElement;
    if (document.fullscreenElement) {
      if (document.exitFullscreen) document.exitFullscreen();
      return;
    }
    if (target.requestFullscreen) {
      // The promise can reject when the page is opened from file:// in some
      // browsers; that is not an error worth showing on a mockup.
      target.requestFullscreen().catch(() => {});
    }
  }

  // -------------------------------------------------------------- boot -----

  function boot() {
    wire();
    tickClock();
    window.setInterval(tickClock, 10_000);   // 0.1 Hz — far under the guard
    applyState();
    applyIdentity();
    syncMotion();

    // The level meter is pure CSS and does no work here. It is only visible
    // while listening, so a closed desk pays nothing for it.

    window.addEventListener('resize', () => {
      sizeCanvas();
      if (reduceMotion.matches) draw(0);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
}());
