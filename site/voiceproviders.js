/* AIN Shop — switched-off voice provider options (TEST COPY ONLY, Dec 2026).
   Research report section 2: other voice services that could one day
   replace or sit beside the current voice path (phone speech-to-text,
   OpenAI voice/search). This file does NOTHING on its own:
     - Every provider is OFF (enabled: false) and has NO key (apiKey: null).
     - No network calls, no sign-ups, no keys stored, no payments.
     - enable() always REFUSES: turning anything on needs the user's own
       account + API key AND his explicit yes in chat. This file never
       accepts a key, never stores one, and never turns anything on.
   The parent owns the voice picker and the live voice paths
   (site/conversation.js, site/app.js, site/ai.js, site/_worker.js) —
   this file is not wired into any of them. A provider is only usable
   after the user creates the account himself, gives the key himself,
   says yes himself, and the parent wires that provider in.
   Prices are VENDOR-CLAIM numbers from the Dec 2026 research report
   (secondary sources / vendor pages) — re-check the vendor pricing
   page before committing to any of them. */
(function () {
  'use strict';

  var PRICE_NOTE = 'Vendor-claim price from the Dec 2026 research report — re-check the vendor pricing page before use.';

  // The five other voice services in research report section 2.
  // "use" is what it WOULD be used for if ever turned on. "needsNote"
  // says exactly what the user must provide first (account + key).
  var PROVIDERS = [
    {
      name: 'Deepgram Nova-3',
      kind: 'STT',
      use: 'Default fast speech-to-text per turn: hear what the user said, faster than the current path (86 ms final transcript in the benchmark).',
      price: '$0.0077/min streaming; 5.2% WER; 86 ms final transcript (p95 137 ms)',
      priceNote: PRICE_NOTE,
      source: 'Research report 2.3 (Coval Nov 2026 benchmark)',
      enabled: false,
      apiKey: null,
      needsNote: 'To turn this on, the user must create his own Deepgram account, create an API key in that account, and give the key to Muse himself in chat with an explicit yes. No key is stored here and nothing is signed up by this file.'
    },
    {
      name: 'AssemblyAI Universal-3.6 Pro',
      kind: 'STT',
      use: 'Accuracy speech-to-text on retry: second try for noisy audio or accented speech when the fast path mishears (2.2% WER in the benchmark).',
      price: '$0.45/hr (about $0.0075/min); 2.2% WER; 111 ms',
      priceNote: PRICE_NOTE,
      source: 'Research report 2.3 (Coval Nov 2026 benchmark)',
      enabled: false,
      apiKey: null,
      needsNote: 'To turn this on, the user must create his own AssemblyAI account, create an API key in that account, and give the key to Muse himself in chat with an explicit yes. No key is stored here and nothing is signed up by this file.'
    },
    {
      name: 'Gemini Live 3.8/4',
      kind: 'speech-to-speech',
      use: 'Cheaper full voice conversation alternative to the current voice call: talk and search in one live voice session, 97-99 languages with mid-conversation switching.',
      price: 'Gemini 3.8 Live: $0.005/min audio in, $0.018/min out. Gemini 4 Live: about $0.023/min combined, 0.39 s time-to-first-audio',
      priceNote: PRICE_NOTE + ' Long sessions cost more than the per-minute headline because context is re-billed each turn.',
      source: 'Research report 2.4',
      enabled: false,
      apiKey: null,
      needsNote: 'To turn this on, the user must create his own Google Cloud account with Gemini API access, create an API key in that account, and give the key to Muse himself in chat with an explicit yes. No key is stored here and nothing is signed up by this file.'
    },
    {
      name: 'Cartesia Sonic Turbo/4',
      kind: 'TTS',
      use: 'Spoken results: read the top 3 results aloud faster and cheaper than the current voice (about 40 ms time-to-first-audio).',
      price: 'About $0.038/1K characters; about 40 ms time-to-first-audio; 40+ languages',
      priceNote: PRICE_NOTE,
      source: 'Research report 2.5',
      enabled: false,
      apiKey: null,
      needsNote: 'To turn this on, the user must create his own Cartesia account, create an API key in that account, and give the key to Muse himself in chat with an explicit yes. No key is stored here and nothing is signed up by this file.'
    },
    {
      name: 'PolyAI Dialog-RSN-1',
      kind: 'speech-to-speech',
      use: 'Drop-in test alternative to the current voice call: speaks the same OpenAI Realtime protocol, so it can be price-tested without rewriting the voice loop.',
      price: '2 cents per connected minute',
      priceNote: PRICE_NOTE,
      source: 'Research report 2.8',
      enabled: false,
      apiKey: null,
      needsNote: 'To turn this on, the user must create his own PolyAI account, create an API key in that account, and give the key to Muse himself in chat with an explicit yes. No key is stored here and nothing is signed up by this file.'
    }
  ];

  function copy(p) {
    // Deep copy, so a caller can never mutate the stored option.
    return JSON.parse(JSON.stringify(p));
  }

  function find(name) {
    var want = String(name == null ? '' : name).trim().toLowerCase();
    if (!want) return null;
    for (var i = 0; i < PROVIDERS.length; i++) {
      if (PROVIDERS[i].name.toLowerCase() === want) return PROVIDERS[i];
    }
    return null;
  }

  // List every provider option. Returns fresh copies: changing what you
  // get back never changes the stored options, and nothing here is on.
  function listProviders() {
    return PROVIDERS.map(copy);
  }

  // Try to turn a provider on. ALWAYS REFUSES: enabling needs the user's
  // own account + API key AND his explicit yes in chat, and this function
  // is not the place either happens. The key argument is ignored on
  // purpose — it is never stored, never logged, never returned — and
  // nothing is changed. Returns an error object, never ok: true.
  function enable(name, key) {
    var p = find(name);
    if (!p) {
      return {
        ok: false,
        error: 'unknown-provider',
        name: String(name == null ? '' : name),
        enabled: false,
        message: 'No voice provider with that name is listed. Nothing was changed and no key was stored.'
      };
    }
    return {
      ok: false,
      error: 'needs-user-key-and-yes',
      name: p.name,
      enabled: false,
      message: 'Refused: ' + p.name + ' stays OFF. Turning it on needs the user himself to say yes in chat and give his own key himself. ' + p.needsNote
    };
  }

  window.BAIN_VOICEPROVIDERS = { listProviders: listProviders, enable: enable };
})();
