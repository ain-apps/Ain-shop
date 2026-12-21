// AIN Shop — a whole-app sandbox for Node tests (build 129, Dec 21, 2026).
// Loads EVERY script pages/index.html loads, in the same order, into one
// vm context with a small fake page (DOM elements by id from index.html,
// localStorage, a fake clock + timers, a fake network that records every
// request and answers nothing, and an optional fake iPhone wrapper bridge).
// No browser here: this runs the real app logic, not a render.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..');
export const WRAP = path.resolve(ROOT, '..', 'ain-shop-ios-wrapper-test127');
export const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
export const html = read('pages/index.html');
export const scriptList = () => [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);

// ids that exist in index.html, with the tag and the hidden attribute
function htmlIds() {
  const out = {};
  for (const m of html.matchAll(/<([a-z0-9]+)\b([^>]*?)\sid="([^"]+)"([^>]*)>/gi)) {
    const attrs = m[2] + ' ' + m[4];
    out[m[3]] = { tag: m[1].toLowerCase(), hidden: /\shidden(\s|$|=)/.test(' ' + attrs) };
  }
  return out;
}

export function makeApp(opts = {}) {
  const clock = { t: opts.now || 1_800_000_000_000 };
  class FDate extends Date { constructor(...a) { if (a.length) super(...a); else super(clock.t); } static now() { return clock.t; } }
  let seq = 0; const timers = new Map();
  const advance = (ms) => {
    const end = clock.t + ms;
    for (let guard = 0; guard < 5000; guard++) {
      let nid = null, nx = null;
      for (const [id, x] of timers) if (x.at <= end && (!nx || x.at < nx.at)) { nx = x; nid = id; }
      if (!nx) break;
      if (nx.every) nx.at += nx.every; else timers.delete(nid);
      clock.t = Math.max(clock.t, nx.at - (nx.every || 0));
      try { nx.fn(); } catch (e) { /* a timer error must not stop the clock */ }
    }
    clock.t = end;
  };
  const store = Object.assign({}, opts.store || {});
  const log = { focus: [], scroll: [], fetches: [], native: [], opened: [], spoken: [], clicks: [] };
  const ids = htmlIds();
  const els = {};
  function mkEl(id, tag, hidden) {
    const listeners = {}, attrs = {};
    const e = {
      id, tagName: String(tag || 'div').toUpperCase(), hidden: !!hidden, value: '', dataset: {}, style: { setProperty() {}, removeProperty() {} }, children: [], childNodes: [],
      _text: '', get textContent() { return this._text; }, set textContent(v) { this._text = String(v == null ? '' : v); },
      get innerHTML() { return this._text; }, set innerHTML(v) { this._text = String(v == null ? '' : v); },
      get innerText() { return this._text; }, set innerText(v) { this._text = String(v == null ? '' : v); },
      classList: { _s: new Set(), add(...c) { c.forEach((x) => this._s.add(x)); }, remove(...c) { c.forEach((x) => this._s.delete(x)); }, toggle(c, f) { const on = f === undefined ? !this._s.has(c) : !!f; if (on) this._s.add(c); else this._s.delete(c); return on; }, contains(c) { return this._s.has(c); } },
      setAttribute(k, v) { attrs[k] = String(v); }, getAttribute(k) { return k in attrs ? attrs[k] : null; }, removeAttribute(k) { delete attrs[k]; }, hasAttribute(k) { return k in attrs; },
      addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); }, removeEventListener(t, fn) { listeners[t] = (listeners[t] || []).filter((f) => f !== fn); },
      dispatchEvent(ev) { (listeners[ev && ev.type] || []).slice().forEach((fn) => { try { fn(ev); } catch (err) {} }); return true; },
      click() { log.clicks.push(id); (listeners.click || []).slice().forEach((fn) => { try { fn({ type: 'click', target: e, currentTarget: e, stopPropagation() {}, preventDefault() {} }); } catch (err) {} }); },
      appendChild(x) { this.children.push(x); return x; }, insertBefore(x) { this.children.push(x); return x; }, removeChild(x) { return x; }, replaceChildren() { this.children = []; }, remove() {}, prepend() {}, append() {},
      querySelector() { return null; }, querySelectorAll() { return []; }, closest() { return null; }, matches() { return false; },
      focus() { log.focus.push(id); }, blur() {}, scrollIntoView() { log.scroll.push(id); }, scrollTo() {}, contains() { return false; },
      getBoundingClientRect() { return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }; },
      showModal() { this.open = true; }, show() { this.open = true; }, close() { this.open = false; }, play() { return Promise.resolve(); }, pause() {}, load() {},
      cloneNode() { return mkEl('', tag); }, parentNode: null, parentElement: null, offsetHeight: 0, offsetWidth: 0, scrollHeight: 0, clientHeight: 0
    };
    return e;
  }
  for (const [id, info] of Object.entries(ids)) els[id] = mkEl(id, info.tag, info.hidden);
  const docListeners = {};
  const documentElement = mkEl('html', 'html'); documentElement.setAttribute('lang', 'en');
  const document = {
    readyState: 'complete', hidden: false, visibilityState: 'visible', body: mkEl('body', 'body'), documentElement, head: mkEl('head', 'head'), activeElement: null, title: 'AIN Shop',
    getElementById: (id) => els[id] || null, createElement: (t) => mkEl('', t), createTextNode: (t) => ({ textContent: t }), createDocumentFragment: () => mkEl('', 'fragment'),
    addEventListener(t, fn) { (docListeners[t] = docListeners[t] || []).push(fn); }, removeEventListener() {},
    querySelector: () => null, querySelectorAll: () => [], execCommand() { return false; }, hasFocus: () => true
  };
  function bridge(name) { return { postMessage: (m) => log.native.push(Object.assign({ _h: name }, JSON.parse(JSON.stringify(m)))) }; }
  const ctx = {
    console: opts.quiet === false ? console : { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    Math, JSON, Promise, URL, URLSearchParams, Date: FDate, Intl, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, Map, Set, WeakMap, Symbol, parseInt, parseFloat, isNaN, isFinite,
    encodeURIComponent, decodeURIComponent, encodeURI, escape, unescape, TextEncoder, TextDecoder, Uint8Array, ArrayBuffer, structuredClone,
    setTimeout: (fn, ms) => { const id = ++seq; if (typeof fn === 'function') timers.set(id, { fn, at: clock.t + (Number(ms) || 0) }); return id; },
    clearTimeout: (id) => timers.delete(id),
    setInterval: (fn, ms) => { const id = ++seq; if (typeof fn === 'function') timers.set(id, { fn, at: clock.t + Math.max(1, Number(ms) || 1), every: Math.max(1, Number(ms) || 1) }); return id; },
    clearInterval: (id) => timers.delete(id),
    requestAnimationFrame: (fn) => { const id = ++seq; timers.set(id, { fn: () => fn(clock.t), at: clock.t + 16 }); return id; }, cancelAnimationFrame: (id) => timers.delete(id),
    queueMicrotask: (fn) => Promise.resolve().then(fn),
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }, clear: () => { for (const k of Object.keys(store)) delete store[k]; }, key: (i) => Object.keys(store)[i] || null, get length() { return Object.keys(store).length; } },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {}, clear() {} },
    fetch: (url, o) => { let body = null; try { body = o && o.body ? JSON.parse(o.body) : null; } catch (e) { body = o && o.body; } log.fetches.push({ url: String(url), body }); return new Promise(() => {}); },
    AbortController: class { constructor() { this.signal = { aborted: false, addEventListener() {} }; } abort() { this.signal.aborted = true; } },
    navigator: { userAgent: opts.inApp ? 'Mozilla/5.0 (iPhone) AppleWebKit AINShopiOS/1.0' : 'node', language: 'en-US', languages: ['en-US'], onLine: true, maxTouchPoints: 5, mediaDevices: {}, serviceWorker: { register: (u) => { log.native.push({ _h: 'sw', url: String(u) }); return Promise.resolve({}); }, getRegistrations: () => Promise.resolve([]) }, clipboard: { writeText: () => Promise.resolve() } },
    location: { protocol: 'https:', host: 'test-ain-shop.natimedwed.workers.dev', hostname: 'test-ain-shop.natimedwed.workers.dev', origin: 'https://test-ain-shop.natimedwed.workers.dev', pathname: '/', search: '', hash: '', href: 'https://test-ain-shop.natimedwed.workers.dev/', reload() {}, assign(u) { log.opened.push(String(u)); }, replace(u) { log.opened.push(String(u)); } },
    history: { replaceState() {}, pushState() {}, back() {} },
    open: (u) => { log.opened.push(String(u)); return null; },
    __AIN_TEST_NAV: (u) => { log.opened.push(String(u)); },
    addEventListener() {}, removeEventListener() {}, dispatchEvent(ev) { (docListeners[ev && ev.type] || []).forEach((fn) => { try { fn(ev); } catch (e) {} }); return true; },
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } }, Event: class { constructor(t) { this.type = t; } },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    MutationObserver: class { observe() {} disconnect() {} }, IntersectionObserver: class { observe() {} disconnect() {} unobserve() {} }, ResizeObserver: class { observe() {} disconnect() {} },
    Image: class {}, Audio: class { play() { return Promise.resolve(); } pause() {} }, Blob: class {}, FormData: class { append() {} },
    speechSynthesis: { speak: (u) => log.spoken.push(String(u && u.text)), cancel() {}, pause() {}, resume() {}, getVoices: () => [], speaking: false, pending: false, addEventListener() {} },
    SpeechSynthesisUtterance: class { constructor(t) { this.text = t; } },
    screen: { width: 390, height: 844 }, innerWidth: 390, innerHeight: 844, devicePixelRatio: 3,
    scrollTo() {}, alert() {}, confirm: () => false, prompt: () => null,
    document
  };
  if (opts.inApp) {
    ctx.webkit = { messageHandlers: { ainNativeListen: bridge('ainNativeListen'), ainActive: bridge('ainActive'), ainPrefs: bridge('ainPrefs') } };
    ctx.AIN_NATIVE_CAPS = Object.assign({ haptic: true, clips: true, prefs: true }, opts.caps || {});
  }
  if (opts.webrtc) {
    // Just enough WebRTC for ai.js to reach its /api/ai/session request
    // (where the live voice would start); that request never answers.
    ctx.navigator.mediaDevices = { getUserMedia: () => Promise.resolve({ getTracks: () => [], getAudioTracks: () => [] }) };
    ctx.RTCPeerConnection = class { addTrack() {} createDataChannel() { return { send() {}, close() {} }; } createOffer() { return Promise.resolve({ type: 'offer', sdp: 'v=0' }); } setLocalDescription() { return Promise.resolve(); } setRemoteDescription() { return Promise.resolve(); } close() {} getSenders() { return []; } };
    ctx.MediaStream = class { getTracks() { return []; } };
  }
  if (opts.webSpeech) ctx.webkitSpeechRecognition = class { start() { this._on = true; } stop() { this._on = false; } abort() {} };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx; ctx.top = ctx; ctx.parent = ctx;
  vm.createContext(ctx);
  if (opts.before) opts.before(ctx, store);
  const loaded = [], failed = [];
  const files = opts.files || scriptList();
  for (const f of files) {
    try { vm.runInContext(read(f), ctx, { filename: f }); loaded.push(f); }
    catch (e) { failed.push({ f, err: String(e && e.message || e).slice(0, 200) }); }
  }
  advance(10);
  // let pending promise chains run (the fake network never answers, so
  // this only moves code up to its next request)
  const flush = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
  return { ctx, els, store, log, document, advance, flush, clock, loaded, failed, timers,
    turns: () => log.fetches.filter((x) => x.url.indexOf('/api/ai/turn') >= 0),
    searches: () => log.fetches.filter((x) => /\/api\/(shop\/search|ai\/turn)/.test(x.url)) };
}
