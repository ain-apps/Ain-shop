// Partner routing + affiliate tests (design C.1, B.5): a "bras" query
// routes partner legs before non-partner legs; affiliateUrl is set ONLY
// when the source supplied a tracking URL; no invented pid/clickId appears
// in any emitted URL; applyPreserveParams keeps ref/aref/athbdg and drops
// only the three utm analytics params. Plain Node, no network.
//
// Honesty notes (see also the build report):
// - PARTNER_TABLE holds ONLY the three CJ partners verified from the
//   merged feed files on disk. The "bras" ordering test therefore uses a
//   clearly-labelled FIXTURE partner table (a bras-carrying partner) to
//   prove the ordering rule, and separately asserts the real table claims
//   no unverified partner.
// - _worker.js canonUrl() now keeps ref/aref/athbdg and strips only the
//   three utm params (D.1 step-7 patch wired into the test copy
//   2026-12-09); §6 below asserts the new behaviour.
import { parseQueryAttrs } from '../site/attributes.js';
import { toCandidate } from '../site/searchcore.js';
import { partnerLegsFor, PARTNER_TABLE, PRESERVE_PARAMS, applyPreserveParams, isPartnerStore, resolveQueryNode } from '../site/plans.js';
import { canonUrl } from '../site/_worker.js';

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; }
  else { fail++; failures.push(`${name} — ${detail || ''}`); console.log(`FAIL: ${name} — ${detail || ''}`); }
}

// ---- 1. partner legs first (fixture table proves the rule) ----
{
  const fixture = [
    { domain: 'herroom.example', network: 'CJ', feedId: 'cj-herroom', country: 'US', categories: ['bras', 'underwear'] },
    { domain: 'thirdlove.example', network: 'CJ', feedId: 'cj-thirdlove', country: 'US', categories: ['bras'] },
    { domain: 'generic.example', network: 'CJ', feedId: 'cj-generic', country: 'US', categories: ['electronics'] },
  ];
  const qa = parseQueryAttrs('bras');
  qa.node = resolveQueryNode(qa);
  const legs = partnerLegsFor(qa, 'US', 5, fixture);
  check('bras query: partner legs returned', legs.length >= 2, `legs=${JSON.stringify(legs)}`);
  check('bras query: bras-carrying partners come before electronics', legs[0].domain !== 'generic.example' && legs.slice(0, 2).every((l) => /herroom|thirdlove/.test(l.domain)), JSON.stringify(legs));
  check('bras query: legs are feed legs first (free)', legs.every((l) => l.kind === 'feed'), JSON.stringify(legs));
  check('bras query: legs capped at the limit', partnerLegsFor(qa, 'US', 1, fixture).length === 1, '');
}

// ---- 2. the real PARTNER_TABLE claims only verified partners ----
{
  const domains = PARTNER_TABLE.map((p) => p.domain).sort();
  check('real partner table: only the 3 CJ feeds on disk', JSON.stringify(domains) === JSON.stringify(['electronicexpress.com', 'techforless.com', 'us.store.creality.com']), JSON.stringify(domains));
  check('real partner table: every entry names its network + feed', PARTNER_TABLE.every((p) => p.network === 'CJ' && p.feedId && p.country === 'US'), '');
  const qa = parseQueryAttrs('bras');
  qa.node = resolveQueryNode(qa);
  const legs = partnerLegsFor(qa, 'US', 5); // real table: no bras partner
  check('real table: bras query claims NO bras partner (no false claim)', legs.filter((l) => l.reason === 'category-overlap').length === 0, JSON.stringify(legs));
  check('isPartnerStore recognises the CJ stores', isPartnerStore('https://www.electronicexpress.com/catalog/1') && isPartnerStore('techforless.com') && !isPartnerStore('thirdlove.com'), '');
}

// ---- 3. affiliateUrl: only when the source supplied a tracking URL ----
{
  // A plain CJ feed row: link looks like it could be tracking (utm params)
  // but it is NOT verified — affiliateUrl stays null (B.5 / task rule).
  const row = {
    title: 'Dell 5GH0X Wireless Antenna', price: '5.01', currency: 'USD',
    link: 'https://techforless.com/products/x?variant=1&cmp=cj&utm_source=commision%2bjunction&utm_campaign=commision%2bjunction&utm_medium=affiliate',
    brand: '', category: 'Components>Chassis & Chassis Parts>Desktops', store: 'Tech For Less',
  };
  const c = toCandidate(row);
  check('unverified feed link: affiliateUrl stays null', c.affiliateUrl === null, `affiliateUrl=${c.affiliateUrl}`);
  check('unverified feed link: product URL is the plain store URL', c.url === row.link, `url=${c.url}`);
  check('unverified feed link: row IS a partner row (for untagged stats)', c.isPartner === true, `isPartner=${c.isPartner}`);
}
{
  // An explicitly supplied tracking URL (e.g. Walmart productTrackingUrl)
  // IS used, verbatim.
  const c = toCandidate(
    { title: 'Widget', price: '9.99', url: 'https://walmart.com/ip/123', store: 'walmart.com' },
    { trackingUrl: 'https://walmart.com/ip/123?aff=tracking-abc' },
  );
  check('explicit tracking URL is used', c.affiliateUrl === 'https://walmart.com/ip/123?aff=tracking-abc', `affiliateUrl=${c.affiliateUrl}`);
}
{
  // A feed whose link field IS the tracking link (caller-verified) is used.
  const c = toCandidate(
    { title: 'Widget', price: '9.99', link: 'https://partner.example/p/1?pid=verified-123', store: 'partner.example' },
    { trackingVerified: true },
  );
  check('caller-verified tracking link is used', c.affiliateUrl === 'https://partner.example/p/1?pid=verified-123', `affiliateUrl=${c.affiliateUrl}`);
}

// ---- 4. no invented pid/clickId in any emitted URL ----
{
  const rows = [
    { title: 'A', price: '1.00', link: 'https://techforless.com/p/1', store: 'Tech For Less' },
    { title: 'B', price: '2.00', link: 'https://www.electronicexpress.com/p/2?ref=abc', store: 'Electronic Express' },
    { title: 'C', price: '3.00', link: 'https://us.store.creality.com/p/3', store: 'Creality' },
  ];
  const cands = rows.map((r) => toCandidate(r));
  const emitted = cands.map((c) => c.url).join(' ');
  const invented = /(?:^|[?&])(pid|clickid|click_id|cjevent)=/i.test(emitted.replace(/ref=abc/g, ''));
  check('no invented pid/clickId in emitted URLs', !invented, `emitted=${emitted}`);
  check('emitted URLs equal the source links (pass-through)', cands.every((c, i) => c.url === rows[i].link), '');
}

// ---- 5. PRESERVE_PARAMS + applyPreserveParams ----
{
  check('PRESERVE_PARAMS includes ref/aref/athbdg', ['ref', 'aref', 'athbdg'].every((p) => PRESERVE_PARAMS.includes(p)), JSON.stringify(PRESERVE_PARAMS));
  const out = applyPreserveParams('https://example.com/p/1?ref=abc&aref=x&athbdg=y&pid=keep&utm_source=google&utm_medium=cpc&utm_campaign=sale&other=1');
  check('applyPreserveParams keeps ref/aref/athbdg/pid/other', /ref=abc/.test(out) && /aref=x/.test(out) && /athbdg=y/.test(out) && /pid=keep/.test(out) && /other=1/.test(out), out);
  check('applyPreserveParams drops only the three utm params', !/utm_source|utm_medium|utm_campaign/.test(out), out);
}

// ---- 6. canonUrl in _worker.js keeps ref/aref/athbdg (D.1 step 7 landed) ----
// Updated 2026-12-09: the D.1 step-7 patch landed (wired into the test
// copy), so the check below now asserts the NEW behaviour — canonUrl
// keeps ref/aref/athbdg and strips only the three utm params. The old
// assertion ("ref is stripped") was a tripwire written to flip when
// step 7 landed; it flipped, which is the patch working.
{
  const now = canonUrl('https://example.com/p/1?ref=abc&aref=x&athbdg=y&utm_source=google&utm_medium=cpc&utm_campaign=sale');
  console.log(`(info) _worker.js canonUrl() today: ${now} — ref ${/ref=abc/.test(now) ? 'kept' : 'STRIPPED (D.1 step 7 pending)'}`);
  check('D.1 step 7 landed: canonUrl keeps ref/aref/athbdg, strips only the three utm params', /ref=abc/.test(now) && /aref=x/.test(now) && /athbdg=y/.test(now) && !/utm_source|utm_medium|utm_campaign/.test(now), now);
}

console.log(`test-searchcore-partners: ${pass} passed, ${fail} failed`);
if (fail) { console.log('failures:'); for (const f of failures) console.log(' - ' + f); process.exit(1); }
