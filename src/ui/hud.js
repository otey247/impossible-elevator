import './hud.css';
import { settings, setSetting, onSetting } from '../core/settings.js';

const $ = (sel) => document.querySelector(sel);

const isLobby = (f) => f.label === 'L';
/** The one way floors are named: "Lobby" and "Floor 7" as labels, "the lobby" and "floor 7" in a sentence. */
export const floorLabel = (f) => (isLobby(f) ? 'Lobby' : `Floor ${f.label}`);
export const floorInText = (f) => (isLobby(f) ? 'the lobby' : `floor ${f.label}`);

/** Replace the page with a message and a way out. Usable before the HUD or WebGL exist. */
export function showFailure({ title, text, detail }) {
  $('#start')?.remove();
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  $('#hud').classList.remove('on');
  $('#fail-title').textContent = title;
  $('#fail-text').textContent = text;
  $('#fail-detail').textContent = detail || '';
  $('#fail-more').hidden = !detail;
  $('#fail-btn').onclick = () => location.reload();
  $('#fail').hidden = false;
  $('#fail-title').focus();
}

export class HUD {
  constructor() {
    this.root = $('#hud');
    this.prompt = $('#prompt');
    this.cardEl = $('#floorcard');
    this.captionEl = $('#caption');
    this.toastEl = $('#toast');
    this.coachEl = $('#coach');
    this.floorsEl = $('#floors');
    this.menuEl = $('#menu');
    this.curtain = $('#curtain');
    this.touch = matchMedia('(pointer: coarse)').matches;
    this.started = false;
    this.actions = {}; // goTo, recall, skip, reset: set by main
    this._state = {};
    this._step = settings.coached ? 'done' : 'choose'; // choose, walk, explore, done
    document.body.classList.toggle('touch', this.touch);
    // laptops with touch screens: follow whichever input was used last
    window.addEventListener('pointerdown', (e) => {
      const touch = e.pointerType === 'touch';
      if (touch === this.touch) return;
      this.touch = touch;
      document.body.classList.toggle('touch', touch);
      this._coach();
    }, true);

    this._bindDialogs();
    this._bindSettings();
    this._bindKeys();
    $('#btn-floors').addEventListener('click', () => this.openFloors());
    $('#btn-return').addEventListener('click', () => { this.actions.recall?.(); this._releaseFocus(); });
    $('#btn-skip').addEventListener('click', () => { this.actions.skip?.(); this._releaseFocus(); });
  }

  /** True while a dialog is open; the world waits. */
  get paused() { return this.floorsEl.open || this.menuEl.open; }

  /* ---------------- dialogs, settings, keys ---------------- */
  _bindDialogs() {
    for (const d of [this.floorsEl, this.menuEl]) {
      d.querySelector('[data-close]').addEventListener('click', () => d.close());
      d.addEventListener('click', (e) => { if (e.target === d) d.close(); }); // the backdrop
      d.addEventListener('close', () => this._releaseFocus());
    }
    $('#btn-menu').addEventListener('click', () => this.openMenu());
    const full = $('#btn-full');
    if (!document.documentElement.requestFullscreen || !document.fullscreenEnabled) full.hidden = true;
    full.addEventListener('click', () => {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen().catch(() => this.toast('Full screen is blocked in this window.'));
    });
    document.addEventListener('fullscreenchange', () => { full.textContent = document.fullscreenElement ? 'Exit full screen' : 'Enter full screen'; });
    $('#btn-reset').addEventListener('click', () => {
      this.actions.reset?.();
      this.menuEl.close();
      this.toast('Visited floors cleared.');
    });
  }

  _bindSettings() {
    const inputs = document.querySelectorAll('[data-setting]');
    const show = () => {
      for (const i of inputs) {
        const v = settings[i.dataset.setting];
        if (i.type === 'range') { i.value = v; i.setAttribute('aria-valuetext', `${Math.round(v * 100)}%`); } else i.checked = v;
      }
      document.body.classList.toggle('muted', !settings.sound);
      document.body.classList.toggle('calm', settings.calm);
      this.captionEl.classList.toggle('sr-only', !settings.captions); // still read out by screen readers
      $('#btn-sound').setAttribute('aria-pressed', String(settings.sound));
    };
    for (const i of inputs) i.addEventListener('input', () => setSetting(i.dataset.setting, i.type === 'range' ? Number(i.value) : i.checked));
    $('#btn-sound').addEventListener('click', (e) => {
      setSetting('sound', !settings.sound);
      if (e.detail) this._releaseFocus(); // a mouse click must not leave Space bound to this button
    });
    onSetting(show);
    show();
  }

  _bindKeys() {
    window.addEventListener('keydown', (e) => {
      if (!this.started || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'KeyM') setSetting('sound', !settings.sound);
      if (e.code === 'KeyH') { if (this.menuEl.open) this.menuEl.close(); else if (!this.paused) this.openMenu(); }
      if (e.code === 'KeyF') { if (this.floorsEl.open) this.floorsEl.close(); else if (!this.paused && !this._state.cinema) this.openFloors(); }
      if (e.code === 'KeyR' && !this.paused && this._state.away) this.actions.recall?.();
    });
  }

  /** Give the keyboard back to the 3D view. */
  _releaseFocus() { $('#gl').focus({ preventScroll: true }); }

  openMenu() { this.menuEl.showModal(); }

  openFloors() {
    this._renderFloors();
    this.floorsEl.showModal();
    this.floorsEl.querySelector('.here button')?.focus();
  }

  /** Building order, top floor first, like the panel on the wall. */
  _renderFloors() {
    const { floors, current, seen } = this._state;
    $('#floors-progress').textContent = `${seen} of ${floors.length} visited`;
    $('#floor-list').replaceChildren(...[...floors].sort((a, b) => b.level - a.level).map((f) => {
      const here = f.id === current;
      const li = document.createElement('li');
      li.classList.toggle('here', here);
      const btn = document.createElement('button');
      if (here) btn.setAttribute('aria-current', 'location');
      const part = (cls, text) => { const s = document.createElement('span'); s.className = cls; s.textContent = text; return s; };
      const words = document.createElement('span');
      words.append(part('name', f.name), part('sub', f.subtitle || ''));
      btn.append(part('num', f.label), words, part('state', here ? 'You are here' : f.visited ? 'Visited' : f.isNew ? 'New' : ''));
      btn.addEventListener('click', () => { this.floorsEl.close(); this.actions.goTo?.(f.id); });
      li.append(btn);
      return li;
    }));
  }

  /* ---------------- start ---------------- */
  setProgress(p, label) {
    $('#load-bar').style.transform = `scaleX(${p})`;
    $('.load-track').setAttribute('aria-valuenow', String(Math.round(p * 100)));
    if (label) $('#load-label').textContent = label;
  }

  ready(onStart) {
    const btn = $('#start-btn');
    const start = $('#start');
    $('#load').classList.add('sr-only');
    $('#load-label').textContent = 'Ready';
    btn.hidden = false;
    start.classList.add('ready');
    btn.addEventListener('click', () => {
      start.classList.add('gone');
      start.inert = true;
      setTimeout(() => start.remove(), 900);
      this.begin();
      onStart();
    }, { once: true });
  }

  begin() {
    this.started = true;
    this.root.classList.add('on');
    this._releaseFocus();
    this._coach();
  }

  /* ---------------- where you are and what you can do ---------------- */
  /**
   * state: { floors: [{id,label,level,name,subtitle,visited,isNew}], current, seen, away, cinema, ridingTo }
   * Called every frame; the page is only touched when something changed.
   */
  setState(s) {
    const key = `${s.current}|${s.seen}|${s.floors.length}|${s.away}|${s.cinema}|${s.ridingTo?.id}`;
    if (key === this._stateKey) return;
    this._stateKey = key;
    this._state = s;
    const here = s.floors.find((f) => f.id === s.current);
    $('#loc .num').textContent = here.label;
    $('#loc .name').textContent = here.name;
    $('#loc .count').textContent = s.ridingTo ? `Riding to ${floorInText(s.ridingTo)}` : `${s.seen} of ${s.floors.length} floors visited`;
    $('#btn-return').hidden = !s.away || s.cinema;
    $('#btn-floors').hidden = s.cinema;
    $('#btn-skip').hidden = !s.cinema;
    document.body.classList.toggle('cinema', s.cinema);
    if (s.cinema) this.prompt.classList.remove('show');
  }

  setMode(mode) { document.body.dataset.move = mode; }

  /* First visit only. Each step stays until the visitor has done it. */
  coachDone(step) {
    const order = ['choose', 'walk', 'explore', 'done'];
    if (order.indexOf(step) < order.indexOf(this._step)) return; // already past this one
    this._step = order[order.indexOf(step) + 1];
    if (this._step === 'done') setSetting('coached', true);
    this._coach();
  }

  coachReady(ready) { if (this._coachReady !== ready) { this._coachReady = ready; this._coach(); } }

  _coach() {
    if (!this.started) return;
    const text = {
      choose: this.touch ? 'Tap a floor button on the wall, or Choose a floor.' : 'Click a floor button on the wall, or press F.',
      walk: this._coachReady ? (this.touch ? 'Tap through the doorway to walk out.' : 'Click through the doorway to walk out, or hold W.') : '',
      explore: this.touch ? 'Look around. Return to the elevator when you are ready for another floor.' : 'Look around. Press R to return to the elevator.',
    }[this._step] || '';
    if (this.coachEl.textContent !== text) this.coachEl.textContent = text;
  }

  /* ---------------- messages ---------------- */
  /** What pressing would do, beside the thing it applies to. (x, y) in CSS pixels, or null for the screen centre. */
  setPrompt(text, at) {
    const p = this.prompt;
    p.classList.toggle('show', !!text);
    document.body.classList.toggle('can-press', !!text && !!at);
    if (!text) return;
    if (p.textContent !== text) p.textContent = text;
    const x = at ? at.x : innerWidth / 2, y = at ? at.y : innerHeight / 2;
    const w = p.offsetWidth;
    p.style.transform = `translate(${Math.max(8, Math.min(innerWidth - w - 8, x - w / 2))}px, ${y + 24}px)`;
  }

  floorCard(f) {
    const c = this.cardEl;
    c.querySelector('.num').textContent = f.label;
    c.querySelector('.name').textContent = f.name;
    c.querySelector('.sub').textContent = f.subtitle || '';
    c.classList.remove('show');
    void c.offsetWidth;
    c.classList.add('show');
  }

  caption(text, dur) {
    this.captionEl.textContent = text;
    clearTimeout(this._capTimer);
    this._capTimer = setTimeout(() => { this.captionEl.textContent = ''; }, dur * 1000 + 1200);
  }

  /** Pass Infinity for something that stays true until it is dealt with, then toast('') to clear it. */
  toast(text, dur = 6000) {
    this.toastEl.textContent = text;
    clearTimeout(this._toastTimer);
    if (dur !== Infinity) this._toastTimer = setTimeout(() => { this.toastEl.textContent = ''; }, dur);
  }

  flash(kind) {
    const f = $('#flash');
    f.className = kind;
    void f.offsetWidth;
    f.classList.add('go');
  }

  /** Fade to black, run fn while nothing is visible, fade back. */
  cut(fn) {
    clearTimeout(this._cutTimer);
    this.curtain.classList.add('on');
    this._cutTimer = setTimeout(() => { fn(); this.curtain.classList.remove('on'); }, 380);
  }

  /* ---------------- touch joystick ---------------- */
  joyStart(x, y) { const j = $('#joy'); j.style.left = x + 'px'; j.style.top = y + 'px'; j.classList.add('on'); }
  joyMove(x, y) { $('#joy .knob').style.transform = `translate(${x * 38}px, ${y * 38}px)`; }
  joyEnd() { $('#joy').classList.remove('on'); $('#joy .knob').style.transform = ''; }
}
