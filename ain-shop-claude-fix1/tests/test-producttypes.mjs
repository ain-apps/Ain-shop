// Dec 23 catalog labels: unit checks for the shared type dictionary + free labelling rules.
// Run: node tests/test-producttypes.mjs
import * as P from '../producttypes.js';

let pass = 0, fail = 0;
function eq(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++; else { fail++; console.log('FAIL', name, 'got', JSON.stringify(got), 'want', JSON.stringify(want)); }
}

// spoken requests -> type / gender / set
const R = (q) => P.parseRequest(q);
eq('tie', R("man's tie").type, 'tie');
eq('tie gender', R("man's tie").gender, 'men');
eq('necktie', R('necktie').type, 'tie');
eq('suit', R('suit').type, 'suit');
eq('couch', R('couch').type, 'sofa');
eq('sofa', R('sofa').type, 'sofa');
eq('sam edelman', R('Sam Edelman shoes size 10').type, 'shoes');
eq('socks', R("men's socks size 12").type, 'socks');
eq('socks gender', R("men's socks size 12").gender, 'men');
eq('pajama set wants set', R('pajama set').wants_set, true);
eq('pajama top', R('pajama top').type, 'top');
eq('iphone case', R('iPhone 15 case').type, 'phone case');
eq('nonsense', R('blorf zaggle').type, null);

// product titles -> type
const T = (t) => (P.titleType(t) || {}).type;
eq('suit with tie', T('Slim Fit Suit with Tie'), 'suit');
eq('fan light kit', T('Light Kit for Ceiling Fan'), 'fan light kit');
eq('banana body butter', T('Banana Body Butter'), 'body lotion');
eq('chandelier in glass', T('Bell 5 Light Brushed Brass Chandelier Ceiling Light in Clear Glass'), 'chandelier');
eq('vanity light', T('Ballston 4 Light Bath Vanity Light Wall Light in Blue Glass'), 'vanity light');
eq('caps supplement', T('Maca Root 100 Caps by Natures Life'), 'supplement');
eq('baseball cap', T('Baseball Cap Navy'), 'hat');
eq('outdoor wall mount', T('Oscar LED 5 inch Graphite Grey Outdoor Wall Mount'), 'outdoor light');

// sets vs pieces
eq('set', P.isSetTitle('3 Piece Suit Set'), true);
eq('pack not set', P.isSetTitle('Crew Socks 6 Pack'), false);
eq('headset not set', P.isSetTitle('Wireless Gaming Headset'), false);
eq('pack count', P.packCount('Crew Socks 6 Pack'), 6);

// store default only when the title names nothing
eq('game store', P.labelProduct({ title: 'Battlefield 3' }, { store: 'YUPLAY', productType: 'Software' }).type, 'video game');
eq('unknown stays unknown', P.labelProduct({ title: 'Zx-114 B' }, { store: 'Some Store' }).src, 'unknown');

console.log(`producttypes: ${pass} passed, ${fail} failed (types in dictionary: ${P.TYPE_COUNT})`);
process.exit(fail ? 1 : 0);
