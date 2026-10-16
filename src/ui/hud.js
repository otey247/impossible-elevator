import './hud.css';

const pad2 = (s) => (/^-?\d$/.test(s) ? (s.startsWith('-') ? '-0' + s.slice(1) : '0' + s) : s);

export class HUD {
  constructor() {
    this.root = document.getElementById('hud');
    this.el = (sel) => document.querySelector(sel);
    this.prompt = this.el('#prompt');
    this.cardEl = this.el('#floorcard');
    this.captionEl = this.el('#caption');
    this.toastEl = this.el('#toast');
    this.locEl = this.el('#loc');
    this.flashEl = this.el('#flash');
    this.helpEl = this.el('#help');
    this._capTimer = 0;
    this._toastTimer = 0;
    this._cardTimer = 0;
    this.touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    document.body.classList.toggle('touch', this.touch);
    this.el('#btn-help').addEventListener('click', () => this.toggleHelp());
    this.el('#help-close').addEventListener('click', () => this.toggleHelp(false));
    this.el('#btn-full').addEventListener('click', () => {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
      else document.exitFullscreen?.();
    });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyH' || e.code === 'Slash') this.toggleHelp();
      if (e.code === 'Escape') this.toggleHelp(false);
    });
  }

  setProgress(p, label) {
    const bar = this.el('#load-bar');
    if (bar) bar.style.transform = `scaleX(${p})`;
    const l = this.el('#load-label');
    if (l && label) l.textContent = label;
  }

  ready(onStart) {
    const btn = this.el('#start-btn');
    btn.disabled = false;
    btn.textContent = 'Step inside';
    this.el('#start').classList.add('ready');
    const go = () => {
      this.el('#start').classList.add('gone');
      this.root.classList.add('on');
      setTimeout(() => { const s = this.el('#start'); if (s) s.remove(); }, 1400);
      onStart();
      setTimeout(() => this.hint(), 1600);
    };
    btn.addEventListener('click', go, { once: true });
  }

  hint() {
    const h = this.el('#hint');
    h.classList.add('show');
    setTimeout(() => h.classList.remove('show'), 9000);
  }

  setPrompt(text) {
    if (text) { this.prompt.textContent = text; this.prompt.classList.add('show'); }
    else this.prompt.classList.remove('show');
    document.body.classList.toggle('can-press', !!text);
  }

  setLocation(f) {
    if (!f) return;
    this.locEl.querySelector('.num').textContent = f.label === 'L' ? 'L' : pad2(f.label);
    this.locEl.querySelector('.name').textContent = f.name;
  }

  floorCard(f) {
    const c = this.cardEl;
    c.querySelector('.num').textContent = f.label === 'L' ? 'L' : pad2(f.label);
    c.querySelector('.kicker').textContent = f.label === 'L' ? 'Ground floor' : (f.anomaly ? 'Floor' : `Floor ${f.label}`);
    c.querySelector('.name').textContent = f.name;
    c.querySelector('.sub').textContent = f.subtitle || '';
    c.classList.remove('show');
    void c.offsetWidth;
    c.classList.add('show');
    clearTimeout(this._cardTimer);
    this._cardTimer = setTimeout(() => c.classList.remove('show'), 5200);
  }

  caption(text, dur) {
    const c = this.captionEl;
    c.textContent = text;
    c.classList.add('show');
    clearTimeout(this._capTimer);
    this._capTimer = setTimeout(() => c.classList.remove('show'), dur * 1000 + 900);
  }

  toast(text, dur = 4200) {
    const t = this.toastEl;
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => t.classList.remove('show'), dur);
  }

  flash(kind = 'white', dur = 0.4) {
    const f = this.flashEl;
    f.className = kind;
    void f.offsetWidth;
    f.classList.add('go');
    f.style.animationDuration = dur + 's';
  }

  toggleHelp(force) {
    const on = force ?? !this.helpEl.classList.contains('show');
    this.helpEl.classList.toggle('show', on);
  }

  setMode(mode) {
    document.body.dataset.move = mode;
  }

  /* touch joystick visuals */
  joyStart(x, y) { const j = this.el('#joy'); j.style.left = x + 'px'; j.style.top = y + 'px'; j.classList.add('on'); }
  joyMove(x, y) { this.el('#joy .knob').style.transform = `translate(${x * 38}px, ${y * 38}px)`; }
  joyEnd() { const j = this.el('#joy'); j.classList.remove('on'); this.el('#joy .knob').style.transform = ''; }

  hide(on) { document.body.classList.toggle('cinema', on); }
}
