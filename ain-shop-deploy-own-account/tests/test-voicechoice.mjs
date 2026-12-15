// Build 120 chunk B: voice choices men/women/accents by voice.
// voicechoice.js + conversation.js delegation + _worker.js allowlist +
// ai.js wiring (source checks) + WebView.swift bridge (source checks).
// No network, no live call. Run: node test-voicechoice.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const WEB = new URL('../../ain-shop-shared/web/', import.meta.url).pathname;
const SWIFT = new URL('../../ain-shop-ios-wrapper/AINShop/WebView.swift', import.meta.url).pathname;
const src = (f) => readFileSync(WEB + f, 'utf8');
let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; } else { fail++; console.log('FAIL', name, extra || ''); }
}

function makePage(opts = {}) {
  const store = opts.store || {};
  const spoken = [], nativePosts = [], utterances = [];
  let inCall = !!opts.inCall;
  const voices = opts.voices || [
    { name: 'Alex', lang: 'en-US', default: false },
    { name: 'Samantha', lang: 'en-US', default: true },
    { name: 'Daniel', lang: 'en-GB', default: false },
    { name: 'Fiona', lang: 'en-GB', default: false },
    { name: 'Karen', lang: 'en-AU', default: false },
  ];
  class FakeUtterance { constructor(t) { this.text = t; this.lang = ''; this.voice = null; } }
  const sb = { console, setTimeout, clearTimeout, SpeechSynthesisUtterance: FakeUtterance,
    localStorage: { getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    speechSynthesis: { speaking: false, pending: false, getVoices: () => voices.slice(),
      speak: (u) => utterances.push({ text: u.text, voice: u.voice && u.voice.name, lang: u.lang }), cancel() {}, resume() {} },
    webkit: { messageHandlers: { ainNativeListen: { postMessage: (m) => nativePosts.push(m) } } } };
  sb.window = sb; sb.globalThis = sb;
  sb.BAIN_APP = { S: { lang: 'en' }, status() {}, announce() {}, sayNative: (t) => spoken.push(t) };
  sb.BAIN_I18N = { speech: () => 'en-US', lang: 'en' };
  sb.BAIN_AI = { active: () => inCall, sayLine: (t) => spoken.push('[call] ' + t) };
  vm.createContext(sb);
  vm.runInContext(src('voicechoice.js'), sb);
  vm.runInContext(src('conversation.js'), sb);
  return { sb, V: sb.BAIN_VOICECHOICE, C: sb.BAIN_CONVO, store, spoken, nativePosts, utterances,
    setCall: (v) => { inCall = v; } };
}

// ---- default: marin, woman, no accent (unchanged behaviour) ----
{
  const { V, C, utterances } = makePage();
  check('default realtime marin', V.realtimeVoice() === 'marin');
  check('default current woman/isDefault', V.current().gender === 'woman' && V.current().isDefault && !V.current().accent);
  check('list has 10 voices, marin current', V.list().length === 10 && V.list()[0].id === 'marin' && V.list()[0].current);
  check('list has women and men', V.list().some(v => v.gender === 'man') && V.list().some(v => v.gender === 'woman'));
  C.speak('hello there');
  check('default phone voice female Samantha', utterances.at(-1).voice === 'Samantha', JSON.stringify(utterances.at(-1)));
  check('default utterance lang en-US', utterances.at(-1).lang === 'en-US');
}

// ---- command phrases: man / woman / named / next / previous / list ----
{
  const p = makePage(); const { V, spoken, store } = p;
  check('change to a man', V.command('change your voice to a man') === 'set' && V.realtimeVoice() === 'cedar');
  check('man persisted on phone', JSON.parse(store['ain.voiceChoice']).voice === 'cedar');
  check('confirm spoken as sample in new voice', p.utterances.some(u => /this is my new voice/i.test(u.text) && /Cedar/.test(u.text) && u.voice === 'Alex'), JSON.stringify(p.utterances));
  check('native bridge told man', p.nativePosts.some(m => m.action === 'setVoice' && m.gender === 'man'));
  p.C.speak('reading results');
  check('phone voice now male Alex', p.utterances.at(-1).voice === 'Alex', JSON.stringify(p.utterances.at(-1)));

  check("use a woman's voice", V.command("use a woman's voice") === 'set' && V.current().gender === 'woman');
  check('named voice coral', V.command('use the coral voice') === 'set' && V.realtimeVoice() === 'coral');
  check('woman again keeps coral (already a woman)', V.command('change your voice to a woman') === 'set' && V.realtimeVoice() === 'coral');
  check('next voice', V.command('next voice') === 'next' && V.realtimeVoice() === 'sage');
  check('previous voice', V.command('previous voice') === 'prev' && V.realtimeVoice() === 'coral');
  check('deeper voice -> echo', V.command('use a deeper voice') === 'set' && V.realtimeVoice() === 'echo');
  check('list voices', V.command('what voices do you have') === 'list' && p.utterances.some(u => /ten voices/i.test(u.text) && /Cedar/.test(u.text)));
  check('list voices phrase 2', V.command('list voices') === 'list');
  check('which voice ask', V.command('which voice is this') === 'ask');
  check('change your voice alone lists', V.command('change your voice') === 'list');
  check('original voice resets', V.command('back to your original voice') === 'set' && V.realtimeVoice() === 'marin' && !V.current().accent);
  check('hebrew man voice', V.command('קול של גבר') === 'set' && V.current().gender === 'man');
  check('hebrew woman voice', V.command('קול של אישה') === 'set' && V.current().gender === 'woman');
}

// ---- searches are never stolen ----
{
  const { V } = makePage();
  for (const q of ["men's shoes", "women's dress", 'voice recorder', 'coral dress', 'next', 'british shoes',
                   'speak english', 'find me a man jacket', 'show me the coral one', 'american flag shirt']) {
    check('falls through: ' + q, V.command(q) === null, q);
  }
  check('still default after searches', V.realtimeVoice() === 'marin');
}

// ---- accents: honest handling ----
{
  const p = makePage(); const { V, spoken } = p;
  check('british accent', V.command('British accent') === 'accent' && V.current().accent === 'en-GB');
  check('accent honest about live call', p.utterances.some(u => /live-call voices have no accent/i.test(u.text)), JSON.stringify(p.utterances));
  check('realtime voice unchanged by accent', V.realtimeVoice() === 'marin');
  p.C.speak('hello');
  check('phone voice british female Fiona', p.utterances.at(-1).voice === 'Fiona' && p.utterances.at(-1).lang === 'en-GB', JSON.stringify(p.utterances.at(-1)));
  check('british man combined', V.command("use a British man's voice") === 'set' && V.current().gender === 'man' && V.current().accent === 'en-GB');
  p.C.speak('hello again');
  check('phone voice british male Daniel', p.utterances.at(-1).voice === 'Daniel', JSON.stringify(p.utterances.at(-1)));
  check('no accent clears', V.command('no accent') === 'accent' && !V.current().accent);
  check('accent does not steer Hebrew', V.set('British') && V.effectiveLang('he-IL') === 'he-IL' && V.effectiveLang('en-US') === 'en-GB');
}

// ---- mid-call: saved, applies next call, said honestly ----
{
  const p = makePage({ inCall: true }); const { V, spoken } = p;
  check('mid-call change saved', V.command('change your voice to a man', (t) => spoken.push(t)) === 'set' && V.realtimeVoice() === 'cedar');
  check('mid-call honest next-call line', spoken.some(s => /cannot change my voice in the middle of this call/i.test(s) && /next call/i.test(s)), spoken.join(' | '));
  check('mid-call accent honest', V.command('British accent', (t) => spoken.push(t)) === 'accent' &&
    spoken.some(s => /live-call voices have no accent/i.test(s)));
}

// ---- persistence across page loads + bad stored value ----
{
  const store = {};
  const a = makePage({ store }); a.V.set('ash'); a.V.set('Australian');
  const b = makePage({ store });
  check('choice survives reload', b.V.realtimeVoice() === 'ash' && b.V.current().accent === 'en-AU');
  check('native bridge synced on load', b.nativePosts.some(m => m.action === 'setVoice' && m.gender === 'man' && m.accent === 'en-AU'));
  const bad = makePage({ store: { 'ain.voiceChoice': '{"voice":"bogus","accent":"xx-YY"}' } });
  check('bogus stored choice falls back marin', bad.V.realtimeVoice() === 'marin' && !bad.V.current().accent);
  check('set unknown returns null', bad.V.set('bogus') === null && bad.V.realtimeVoice() === 'marin');
  check('set by Settings API', bad.V.set('shimmer').voice === 'shimmer' && bad.V.list().find(v => v.id === 'shimmer').current);
}

// ---- worker allowlist (real import) ----
{
  const worker = await import(new URL('../../ain-shop-shared/web/_worker.js', import.meta.url).href);
  check('worker allowlist 10', worker.REALTIME_VOICES.length === 10);
  check('worker keeps cedar', worker.realtimeVoice('cedar') === 'cedar');
  check('worker case-insensitive', worker.realtimeVoice('CEDAR') === 'cedar');
  check('worker bogus -> marin', worker.realtimeVoice('bogus') === 'marin');
  check('worker empty -> marin', worker.realtimeVoice('') === 'marin' && worker.realtimeVoice(null) === 'marin');
  const w = src('_worker.js');
  check('worker session uses allowlisted voice', /output: \{ voice: realtimeVoice\(url\.searchParams\.get\('voice'\)\) \}/.test(w));
}

// ---- ai.js wiring (source) ----
{
  const ai = src('ai.js');
  check('ai sends voice at session start', ai.includes("&voice=' + encodeURIComponent((window.BAIN_VOICECHOICE"));
  check('ai set_voice tool exists', ai.includes("name: 'set_voice'") && ai.includes("name === 'set_voice'"));
  check('ai instructions carry voice rule', ai.includes('voiceRule(),'));
  check('forAI honest mid-call', makePage().V.forAI().includes('cannot change in the middle of this call'));
}

// ---- Swift bridge (source; no swiftc here — Codemagic compiles) ----
{
  const swift = readFileSync(SWIFT, 'utf8');
  check('swift setVoice case', swift.includes('case "setVoice":'));
  check('swift pickNativeVoice gender/accent', swift.includes('pickNativeVoice(lang: lang, gender: voiceGender, accent: voiceAccent)'));
  check('swift default woman', swift.includes('private var voiceGender = "woman"'));
  check('swift iOS17 gender API guarded', !/voice\.gender/.test(swift) || swift.includes('#available(iOS 17'));
}

console.log(`\nvoicechoice: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
