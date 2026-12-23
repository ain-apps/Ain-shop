#!/usr/bin/env python3
"""The AIN Shop search scoreboard: ~300 real spoken requests, each with the
expected kind of answer. Written BEFORE the labels (Dec 23, 2026), so the
labels can be measured, not assumed.

Each case:
  q       what the shopper says
  kind    item | nothing | broad | recipe
  type    expected product type (plain words)          (item)
  dept    expected department                          (item)
  ok      regex: a result title (+category) that IS the right kind
  bad     regex: a result title that is the WRONG kind even if ok matched
  gender  men | women | kids | None  (wrong-gender words in title = wrong)
  brand   brand that must appear in title/brand        (optional)
  set     True = a set is wanted; False/None = a single piece (a set is wrong)
The judge regexes are hand-written per case and independent of the label
dictionary, so the scoreboard does not grade the labels with themselves.
Output: tests/search-300.json
"""
import json, os, sys

C = []
def item(q, type_, dept, ok, bad=None, gender=None, brand=None, set_=None, group='item', note=None):
    C.append(dict(q=q, kind='item', type=type_, dept=dept, ok=ok, bad=bad, gender=gender, brand=brand, set=set_, group=group, note=note))
def nothing(q, group='nonsense', note=None):
    C.append(dict(q=q, kind='nothing', group=group, note=note))
def broad(q, dept, ok=None, group='broad'):
    C.append(dict(q=q, kind='broad', dept=dept, ok=ok, group=group))
def recipe(q, parts, group='recipe'):
    C.append(dict(q=q, kind='recipe', parts=parts, group=group))

SETW = r"\b(set|sets|kit|bundle|combo|pack of|\d+[- ]?(pc|pcs|piece|pieces)|gift set|collection box)\b"
TIE_OK = r"\b(neck ?ties?|ties|tie|bow ?ties?|bowtie)\b"
TIE_BAD = r"\bsuits?\b|tie[- ]?dye|tie[- ]?(front|waist|back|up|side|strap|neck|shoulder)|self[- ]tie|\bties? (back|front)\b|\bzip ?ties?\b|cable ties?|tie[- ]?down|hair ties?|tie clip|tie bar|tie pin|tie rack|\bdress\b|\bblouse\b|\btop\b|\bshoe|\bsneaker|\boxford|\bboot|\bheel|\bsandal|\bbag\b|\bbikini\b|\bskirt\b|\bpants\b|\bshorts\b|\bshirt\b|\bsweater\b|\bcardigan\b|\bjacket\b|\bcoat\b|\bromper\b|\bjumpsuit\b|\bbra\b|\bscarf\b|\bblazer\b"
MEN_BAD = r"\b(women|womens|women's|woman|ladies|lady|girls?|girl's|maternity|bra|bikini)\b"
WOMEN_BAD = r"\b(men|mens|men's|man's|boys?|boy's|gentlemen)\b"
KIDS_BAD = r"\b(women|womens|women's|ladies|men|mens|men's|maternity|adult)\b"
SOCK_OK = r"\bsocks?\b"
SOCK_BAD = r"\bsock (monkey|bun|yarn)|\bsneaker|\bshoes?\b|\bboots?\b|\bslippers?\b|\byarn\b|\bpattern\b|\bkit\b"
SHOE_OK = r"\b(shoes?|sneakers?|boots?|booties|heels?|pumps|sandals?|loafers?|oxfords?|flats|mules?|slippers?|clogs|wedges|slides|trainers|cleats|moccasins?|espadrilles?|derby|brogues?|slip[- ]ons?)\b"
SHOE_BAD = r"\b(shoe (bag|rack|horn|cleaner|tree|charm|lace|insert)s?|laces?|insoles?|socks?|polish)\b"
SOFA_OK = r"\b(sofas?|couch(es)?|loveseats?|sectionals?|settees?|chesterfield|futon)\b"
SOFA_BAD = r"\b(sofa (table|cover|slipcover|leg|pillow|bed sheet)|console|end table|side table|cushion cover|throw pillow|pillow|lamp|light|sconce|chandelier|pendant|cover|slipcover|sofa table)\b"

# ---- A. the must-haves Nati named ----
item("man's tie", 'tie', 'clothing', TIE_OK, TIE_BAD, 'men', group='musthave')
item("men's tie", 'tie', 'clothing', TIE_OK, TIE_BAD, 'men', group='musthave')
item('a tie', 'tie', 'clothing', TIE_OK, TIE_BAD, group='musthave')
item('necktie', 'tie', 'clothing', TIE_OK, TIE_BAD, group='musthave')
item('silk tie', 'tie', 'clothing', TIE_OK, TIE_BAD, group='musthave')
item('tie for my husband', 'tie', 'clothing', TIE_OK, TIE_BAD, 'men', group='musthave')
item('bow tie', 'bow tie', 'clothing', r"\bbow ?ties?\b|\bbowtie", TIE_BAD.replace(r'|\bsuits?\b', r'|\bsuits?\b'), group='musthave')
item("men's suit", 'suit', 'clothing', r"\bsuits?\b|\btuxedos?\b", r"\bswim ?suits?\b|\bjump ?suits?\b|bodysuit|sweat ?suit|track ?suit|costume|\btie\b(?! ?dye)|suitcase|\bsnow ?suit|wet ?suit|\bplay ?suit|\bzoot\b|onesie|pajama", 'men', group='musthave')
item('Sam Edelman shoes size 10', 'shoes', 'shoes', SHOE_OK, SHOE_BAD, 'women', brand='sam edelman', group='musthave')
item('Sam Edelman shoes', 'shoes', 'shoes', SHOE_OK, SHOE_BAD, brand='sam edelman', group='musthave')
item('sam edleman sandals', 'sandals', 'shoes', r"\bsandals?\b|\bslides?\b", SHOE_BAD, brand='sam edelman', group='musthave')
item('couch', 'sofa', 'furniture', SOFA_OK, SOFA_BAD, group='musthave')
item('sofa', 'sofa', 'furniture', SOFA_OK, SOFA_BAD, group='musthave')
item('a loveseat', 'sofa', 'furniture', r"\bloveseats?\b|\blove seat|\bsettee|\bsofa|\bcouch", SOFA_BAD, group='musthave')
item('sectional sofa', 'sofa', 'furniture', r"\bsectional|\bsofa|\bcouch", SOFA_BAD, group='musthave')
item("men's socks size 12", 'socks', 'clothing', SOCK_OK, SOCK_BAD, 'men', group='musthave')
item("men's socks", 'socks', 'clothing', SOCK_OK, SOCK_BAD, 'men', group='musthave')
item('soks', 'socks', 'clothing', SOCK_OK, SOCK_BAD, group='musthave', note='typo')
item('socks', 'socks', 'clothing', SOCK_OK, SOCK_BAD, group='musthave')
item("women's socks", 'socks', 'clothing', SOCK_OK, SOCK_BAD, 'women', group='musthave')
item('kids socks', 'socks', 'clothing', SOCK_OK, SOCK_BAD, 'kids', group='musthave')
item('baby socks', 'socks', 'baby', SOCK_OK, SOCK_BAD, 'kids', group='musthave')
recipe('banana cake', ['banana', 'flour', 'sugar', 'eggs', 'butter', 'baking soda'], group='musthave')
recipe('make a banana cake', ['banana', 'flour', 'sugar', 'eggs', 'butter', 'baking soda'], group='musthave')

# ---- B. nonsense / honest nothing ----
for q in ['blorf zingle', 'flibbertigibbet wand of snorkels', 'asdf qwerty', 'zxcv mnbv lkjh', 'glimmer sprocket banana telephone', 'quantum toaster sandwich engine',
          'purple elephant thoughts', 'the the the', 'mumble mumble', 'snorgle', 'invisible water hat for fish', 'square circle triangle juice', 'wibble wobble jelly dome',
          'grumpus plinth', 'a b c d e f g', 'klaatu barada nikto', 'frobnicator', 'blue sky dreams of yesterday', 'xylophone tax refund', 'shmoop', 'gloop gloop',
          'dragon egg incubator', 'time machine', 'unicorn milk', 'hoverboard that flies']:
    nothing(q)
nothing('what is the weather tomorrow', group='offtopic')
nothing('tell me a joke', group='offtopic')
nothing('who won the game last night', group='offtopic')

# ---- C. clothing ----
DRESS_BAD = r"\bdress (shoes?|shirts?|pants|socks|boots?|form)|\bheels?\b|\bpumps\b|\bbelt\b|\bnecklace|\bearrings?|\bdresser|\bhanger|\bdoll\b|costume"
item("women's dress", 'dress', 'clothing', r"\bdress(es)?\b|\bgown\b", DRESS_BAD, 'women')
item('maxi dress', 'dress', 'clothing', r"\bmaxi\b.*\bdress|\bdress\b.*\bmaxi\b|\bmaxi dress", DRESS_BAD)
item('red dress', 'dress', 'clothing', r"\bdress(es)?\b", DRESS_BAD)
item('black dress', 'dress', 'clothing', r"\bdress(es)?\b", DRESS_BAD)
item('girls dress', 'dress', 'clothing', r"\bdress(es)?\b", DRESS_BAD, 'kids')
item('plus size jeans', 'jeans', 'clothing', r"\bjeans?\b|\bdenim (pants|jeggings|skinny)", r"\bjacket|\bshorts?\b|\bskirt|\bvest|\bshirt|\btop\b|\bdress\b")
item('blue jeans', 'jeans', 'clothing', r"\bjeans?\b", r"\bjacket|\bshorts?\b|\bskirt|\bvest|\bshirt|\btop\b|\bdress\b")
item("women's leggings", 'leggings', 'clothing', r"\bleggings?\b|\bjeggings?\b", r"\bset\b|\bsocks?\b", 'women')
item('crop top', 'top', 'clothing', r"\bcrop(ped)? (top|tee|tank|cami|sweater|hoodie|shirt)|\bcrop top", SETW + r"|\bset\b")
item('plus size tops', 'top', 'clothing', r"\b(tops?|tee|t-shirt|tank|cami|blouse|shirt|tunic|bodysuit|sweater)\b", r"\bset\b|\bskirt\b|\bpants\b|\bdress\b")
item("women's t-shirt", 't-shirt', 'clothing', r"\b(t-shirts?|tees?|t shirts?|tshirts?)\b", r"\bdress\b|\bset\b", 'women')
item('graphic tee', 't-shirt', 'clothing', r"\b(t-shirts?|tees?|t shirts?|tshirts?)\b", r"\bdress\b|\bset\b")
item("women's hoodie", 'hoodie', 'clothing', r"\bhood(ie|ies|ed)\b|\bsweatshirt", r"\bset\b|\bdress\b", 'women')
item('hoodie size medium', 'hoodie', 'clothing', r"\bhood(ie|ies|ed)\b|\bsweatshirt", r"\bset\b|\bdress\b")
item('cashmere sweater', 'sweater', 'clothing', r"\b(sweaters?|pullovers?|cardigans?|jumpers?|turtlenecks?|crewneck|v-neck|polo)\b", r"\bscarf|\bwrap\b|\bbeanie|\bhat\b|\bgloves?|\bsocks?")
item("men's cashmere sweater", 'sweater', 'clothing', r"\b(sweaters?|pullovers?|cardigans?|jumpers?|turtlenecks?|crewneck|v-neck|quarter zip|polo)\b", r"\bscarf|\bwrap\b|\bbeanie|\bhat\b|\bgloves?", 'men')
item('cardigan', 'cardigan', 'clothing', r"\bcardigans?\b", r"\bset\b")
item("women's jacket", 'jacket', 'clothing', r"\b(jackets?|coats?|blazers?|bombers?|parkas?|puffers?|shackets?)\b", r"\bset\b|\bdress\b|\bjacket (dress)", 'women')
item('winter coat', 'coat', 'clothing', r"\b(coats?|parkas?|puffers?|jackets?)\b", r"\bset\b|\bpet\b|\bdog\b|\bpaint|\btop ?coat|\bbase ?coat|\bnail")
item('rain jacket', 'jacket', 'clothing', r"\b(jackets?|rain ?coats?|anorak|windbreaker|shell)\b", r"\bpants\b|\bset\b|\bdog\b")
item('swimsuit', 'swimsuit', 'clothing', r"\bswim ?suits?\b|\bone[- ]piece\b|\bbathing suits?|\bswimwear|\bbikinis?\b|\btankini|\bmonokini|\brash guard", r"\bcover[- ]?up\b|\bshorts?\b")
item('bikini top', 'bikini top', 'clothing', r"\bbikini top|\bswim top|\btop\b.*\bbikini|\bbikini\b.*\btop\b", r"\bbottoms? only|\bbikini set|\b2 ?pc|\btwo[- ]piece|\bcover[- ]?up")
item('bra', 'bra', 'clothing', r"\bbras?\b|\bbralette|\bbandeau", r"\bset\b|\bpanty|\bpanties|\bdress\b|\btop\b(?! bra)")
item("women's pajamas", 'pajamas', 'clothing', r"\bpajamas?\b|\bpyjamas?\b|\bpj'?s?\b|\bsleepwear|\bnightgown|\bsleep (set|shirt|pants|shorts)|\blounge", None, 'women')
item('kids pajamas', 'pajamas', 'clothing', r"\bpajamas?\b|\bpyjamas?\b|\bpj'?s?\b|\bsleepwear|\bsleep|\bzippy|\bfootie|\btwo[- ]piece|\bbamboo", None, 'kids')
item('baby onesie', 'bodysuit', 'baby', r"\bonesies?\b|\bbodysuits?\b|\bromper|\bsleeper|\bfootie|\bcoverall|\bone[- ]piece", None, 'kids')
item('romper', 'romper', 'clothing', r"\brompers?\b|\bjumpsuits?\b|\bplaysuits?\b|\bcoverall")
item('skirt', 'skirt', 'clothing', r"\bskirts?\b|\bskort", r"\bset\b|\bskirt steak|\btable skirt|\bbed skirt|\bdress\b")
item("women's shorts", 'shorts', 'clothing', r"\bshorts\b", r"\bset\b|\bboxer", 'women')
item("men's polo shirt", 'polo shirt', 'clothing', r"\bpolos?\b", r"\bpolo (boots?|shoes?)|\bdress\b|\bsweater", 'men')
item('golf shirt', 'polo shirt', 'clothing', r"\bpolos?\b|\bgolf shirt|\bshirt\b|\btee\b|\btop\b", r"\bdress\b|\bshoes?|\bglove|\bball|\bclub|\bbag\b")
item('baseball cap', 'hat', 'accessories', r"\b(caps?|hats?|snapbacks?|trucker)\b", r"\b(cap|caps) (toe|sleeve)|\btoe ?cap|\bswim cap|\bknee|\bsleeve|\bbottle|\blens cap|\bshoe|\bsneaker|\bvalve|\bcap(s)? for\b|\bend ?cap")
item('beanie', 'hat', 'accessories', r"\bbeanies?\b|\bknit (hat|cap)|\bskull ?cap|\bwinter hat", r"\bset\b|\bscarf")
item('golf hat', 'hat', 'accessories', r"\b(caps?|hats?|visors?|bucket)\b", r"\bbag\b|\bball|\bclub|\bshoe|\bglove|\bhead ?cover")
item('winter gloves', 'gloves', 'accessories', r"\bgloves?\b|\bmittens?\b", r"\bgolf\b|\bgoalkeeper|\bkeeper|\bboxing|\bdish|\bnitrile|\bgardening|\bwork\b")
item('scarf', 'scarf', 'accessories', r"\bscar(f|ves)\b|\bshawl|\bwrap\b|\bstole\b|\bpashmina|\bbandana|\btwilly", r"\bset\b|\bhat\b|\bbeanie|\bring\b")
item("men's belt", 'belt', 'accessories', r"\bbelts?\b", r"\bbelt bag|\bseat ?belt|\bbelted\b|\bdress\b|\bsander|\bconveyor|\btiming belt|\bdrive belt", 'men')
item('leather belt', 'belt', 'accessories', r"\bbelts?\b", r"\bbelt bag|\bseat ?belt|\bbelted\b|\bdress\b|\bsander|\bwatch")
item("men's wallet", 'wallet', 'accessories', r"\bwallets?\b|\bcard ?holders?\b|\bbillfold|\bmoney clip|\bcard case", r"\bphone case\b|\bwallet case|\bbag\b|\bon chain\b|\bwoc\b", 'men')
item("women's pajama top", 'pajama top', 'clothing', r"\b(top|shirt|tee|cami|tank|button[- ]?(down|up))\b", r"\bset\b|\b2[- ]?(pc|piece)|\btwo[- ]piece|\bpants\b|\bshorts\b|\bjogger", 'women', group='setpiece')
item('pajama set', 'pajama set', 'clothing', r"\bset\b|\b2[- ]?(pc|piece)|\btwo[- ]piece|\bpajamas\b|\bpj set|\bsleep set|\blounge set", None, set_=True, group='setpiece')

# ---- D. shoes ----
item("men's sneakers", 'sneakers', 'shoes', r"\b(sneakers?|trainers|running shoes?|tennis shoes?|athletic shoes?|walking shoes?|court shoes?|basketball shoes?|skate shoes?|slip[- ]on)\b", SHOE_BAD, 'men')
item("women's sneakers", 'sneakers', 'shoes', r"\b(sneakers?|trainers|running shoes?|tennis shoes?|athletic shoes?|walking shoes?|slip[- ]on)\b", SHOE_BAD, 'women')
item('white sneakers size 10', 'sneakers', 'shoes', r"\b(sneakers?|trainers|tennis shoes?|athletic shoes?|walking shoes?|court shoes?)\b", SHOE_BAD)
item('running shoes', 'running shoes', 'shoes', r"\b(running|runner|run|jogging|trail|road)\b.*\b(shoes?|sneakers?|trainers)\b|\brunning shoes?\b|\bsneakers?\b", SHOE_BAD)
item('boots', 'boots', 'shoes', r"\bboots?\b|\bbooties\b|\bchelsea\b", SHOE_BAD + r"|\bboot ?(cuffs?|socks?|tray|jack|shaper|cut)\b|\bbootcut|\bboot ?leg")
item("women's boots size 8", 'boots', 'shoes', r"\bboots?\b|\bbooties\b", SHOE_BAD + r"|\bboot ?(cuffs?|socks?|tray|cut)\b|\bbootcut", 'women')
item('black boots', 'boots', 'shoes', r"\bboots?\b|\bbooties\b", SHOE_BAD + r"|\bboot ?(cuffs?|socks?|tray|cut)\b|\bbootcut")
item('cowboy boots', 'western boots', 'shoes', r"\b(cowboy|western|cowgirl|roper)\b.*\bboots?\b|\bboots?\b.*\b(cowboy|western)\b|\bdurango\b.*\bboots?", SHOE_BAD)
item('Durango boots', 'boots', 'shoes', r"\bboots?\b", SHOE_BAD, brand='durango')
item("women's western boots", 'western boots', 'shoes', r"\b(western|cowgirl|cowboy)\b.*\bboots?\b|\bboots?\b.*\bwestern", SHOE_BAD, 'women')
item('rain boots', 'rain boots', 'shoes', r"\b(rain|rubber|wellington|wellies|waterproof)\b.*\bboots?\b|\brain ?boots?", SHOE_BAD)
item('high heels', 'heels', 'shoes', r"\bheels?\b|\bpumps?\b|\bstilettos?\b|\bslingbacks?\b", SHOE_BAD + r"|\bheel (grips?|protectors?|cushions?)")
item("women's sandals", 'sandals', 'shoes', r"\bsandals?\b|\bslides?\b|\bflip[- ]?flops?\b|\bthongs?\b", SHOE_BAD, 'women')
item('slippers', 'slippers', 'shoes', r"\bslippers?\b|\bhouse shoes?\b|\bscuffs?\b|\bmoccasins?\b|\bslides?\b", SHOE_BAD + r"|\bsocks?\b")
item("men's loafers", 'loafers', 'shoes', r"\bloafers?\b|\bslip[- ]ons?\b|\bmoccasins?\b|\bdrivers?\b|\bpenny", SHOE_BAD, 'men')
item("men's dress shoes", 'dress shoes', 'shoes', r"\b(oxfords?|derby|derbies|brogues?|loafers?|dress shoes?|monk|wingtips?|cap toe)\b", SHOE_BAD, 'men')
item('Bruno Marc dress shoes', 'dress shoes', 'shoes', SHOE_OK, SHOE_BAD, brand='bruno marc')
item('soccer cleats', 'cleats', 'shoes', r"\b(cleats?|boots?|firm ground|\bfg\b|\bsg\b|\bag\b|turf|indoor shoes?|football boots?)\b", SHOE_BAD + r"|\bshin|\bsocks?|\bball\b|\bbag\b|\bjersey")
item('Adidas soccer cleats', 'cleats', 'shoes', r"\b(cleats?|boots?|firm ground|fg|sg|turf|indoor)\b", SHOE_BAD + r"|\bshin|\bsocks?|\bball\b|\bjersey|\bshorts?\b|\bbag\b", brand='adidas')
item('Nike soccer cleats', 'cleats', 'shoes', r"\b(cleats?|boots?|firm ground|fg|sg|turf|indoor|mercurial|phantom|tiempo)\b", SHOE_BAD + r"|\bshin|\bsocks?|\bball\b|\bjersey|\bshorts?\b|\bbag\b", brand='nike')
item('indoor soccer shoes', 'cleats', 'shoes', r"\b(indoor|futsal|court|\bic\b|\bin\b|turf|\btf\b)\b|\bshoes?\b", SHOE_BAD + r"|\bshin|\bball\b|\bjersey")
item('golf shoes', 'golf shoes', 'shoes', r"\bgolf shoes?|\bshoes?\b|\bspikeless|\bsneakers?", SHOE_BAD + r"|\bshoe bag|\bball|\bclub|\bglove")
item('Puma golf shoes', 'golf shoes', 'shoes', r"\bshoes?\b|\bspikeless|\bsneakers?", SHOE_BAD + r"|\bshoe bag", brand='puma')
item('kids shoes', 'shoes', 'shoes', SHOE_OK, SHOE_BAD, 'kids')
item('toddler boots', 'boots', 'shoes', r"\bboots?\b|\bbooties\b", SHOE_BAD, 'kids')
item('Dream Pairs heels', 'heels', 'shoes', r"\bheels?\b|\bpumps?\b|\bstilettos?\b|\bsandals?\b", SHOE_BAD, brand='dream pairs')
item('Nortiv 8 hiking boots', 'hiking boots', 'shoes', r"\bboots?\b|\bhiking\b", SHOE_BAD, brand='nortiv')
item('wedding shoes', 'shoes', 'shoes', SHOE_OK, SHOE_BAD)
item('sneekers', 'sneakers', 'shoes', r"\b(sneakers?|trainers|running shoes?|tennis shoes?|athletic shoes?)\b", SHOE_BAD, note='typo')

# ---- E. beauty / fragrance / health / costumes / hair ----
item('lipstick', 'lipstick', 'beauty', r"\blip ?sticks?\b|\blip (color|colour|crayon)|\blip lacquer", r"\bset\b|\bkit\b|\blip liner|\bholder|\bcase\b|\bgloss\b|\bbalm\b")
item('red lipstick', 'lipstick', 'beauty', r"\blip ?sticks?\b|\blip (color|colour|crayon)|\blip lacquer|\bmatte lip", r"\bset\b|\bkit\b|\bholder|\bcase\b")
item('mascara', 'mascara', 'beauty', r"\bmascaras?\b", r"\bset\b|\bkit\b|\bremover|\bwand only|\bduo\b")
item('foundation', 'foundation', 'beauty', r"\bfoundations?\b|\bbb cream|\bcc cream|\bskin tint", r"\bbrush|\bsponge|\bprimer|\bset\b|\bkit\b|\bconcealer\b(?!.*foundation)|\bfoundation (brush|sponge)|\bshoe")
item('nail polish', 'nail polish', 'beauty', r"\bnail (polish|lacquer|color|colour|enamel)|\bgel polish|\bnail paint|\blacquer\b", r"\bremover|\bset\b|\bkit\b|\btop coat|\bbase coat|\bdryer|\bfile\b|\bstickers?\b")
item('perfume for women', 'perfume', 'fragrance', r"\b(perfume|parfum|eau de|edp|edt|fragrance|cologne|body mist|spray)\b", SETW + r"|\blotion|\bshower gel|\bdeodorant|\bcandle|\bdiffuser|\bsample", 'women')
item("men's cologne", 'cologne', 'fragrance', r"\b(cologne|eau de|edt|edp|parfum|fragrance|spray|aftershave|after shave)\b", SETW + r"|\blotion|\bshower gel|\bdeodorant|\bcandle|\bdiffuser|\bbalm", 'men')
item('Chanel perfume', 'perfume', 'fragrance', r"\b(perfume|parfum|eau de|edp|edt|fragrance|cologne|spray|chance|no 5|n°5|coco)\b", SETW + r"|\bbag\b|\bwallet|\bshoes?|\blotion|\bshower|\bdeodorant|\bearrings?|\bsunglasses|\bbracelet|\bnecklace|\bbelt|\bsandals?|\bflats", brand='chanel')
item('Dior Sauvage', 'cologne', 'fragrance', r"\bsauvage\b", SETW + r"|\bdeodorant|\bshower|\bbalm|\bsoap|\blotion|\bshaving|\bbag\b", brand='dior')
item('shampoo', 'shampoo', 'beauty', r"\bshampoos?\b", SETW + r"|\bconditioner\b(?!.*shampoo)|\bdog\b|\bpet\b|\bcarpet|\bcar\b|\bduo\b|\b&\s*conditioner|\band conditioner")
item('conditioner', 'conditioner', 'beauty', r"\bconditioners?\b", SETW + r"|\bshampoo|\bair conditioner|\bdog\b|\bpet\b|\bleather")
item('face moisturizer', 'moisturizer', 'beauty', r"\bmoisturi[sz](er|ing)\b|\bface cream|\bfacial cream|\bday cream|\bnight cream|\bhydrating cream|\bgel cream|\blotion\b", SETW + r"|\bbody\b|\bhand\b|\bfoot\b|\blip\b|\bcleanser|\bwash\b|\bserum")
item('sunscreen', 'sunscreen', 'beauty', r"\bsun ?screen|\bspf\b|\bsunblock|\bsun (cream|lotion|stick)", SETW + r"|\bafter ?sun|\bself[- ]tan|\bumbrella|\bshade|\bhat\b")
item('eyeliner', 'eyeliner', 'beauty', r"\beye ?liners?\b|\bkohl\b|\bkajal", SETW + r"|\bremover|\bsharpener|\blip liner")
item('makeup brush', 'makeup brush', 'beauty', r"\bbrush(es)?\b", SETW + r"|\bhair ?brush|\btooth ?brush|\bcleaner|\bholder|\bpaint|\bnail", group='setpiece')
item('makeup brush set', 'makeup brush set', 'beauty', r"\bbrush\b.*\b(set|kit|collection)\b|\bbrush(es)?\b", r"\bhair ?brush|\btooth ?brush|\bcleaner", set_=True, group='setpiece')
item('vitamin c serum', 'serum', 'beauty', r"\bserums?\b|\bampoule|\bessence|\bbooster|\bdrops\b", SETW + r"|\bgummies|\bcapsules?|\btablets?|\bpowder\b|\bchewable")
item('vitamin d', 'vitamin supplement', 'health', r"\bvitamin d|\bd3\b|\bd-3\b|\bcholecalciferol", r"\bcream\b|\blotion|\bserum|\bshampoo|\bmask\b")
item('probiotics', 'probiotic supplement', 'health', r"\bprobiotics?\b|\bacidophilus|\blactobacillus|\bbifido", r"\bdog\b|\bcat\b|\bpet\b|\bcream|\bserum|\bdeodorant")
item('protein powder', 'protein powder', 'health', r"\bprotein (powder|shake|isolate|blend)s?\b|\bwhey\b|\bprotein\b", r"\bbar\b|\bbars\b|\bshampoo|\bconditioner|\bhair\b|\bmask\b|\bcream|\bserum|\bcookie|\bchips?\b|\bpasta")
item('body lotion', 'body lotion', 'beauty', r"\bbody (lotion|cream|butter|milk|moisturizer)|\blotion\b", SETW + r"|\bface\b|\bfacial\b|\bhand cream\b|\bsunscreen|\bspf\b|\btan")
item('lip balm', 'lip balm', 'beauty', r"\blip (balm|butter|treatment|care|oil|conditioner|salve)|\bchapstick|\blip mask", SETW)
item('deodorant', 'deodorant', 'beauty', r"\bdeodorants?\b|\bantiperspirant|\banti-perspirant", SETW + r"|\bshoe\b|\bcar\b|\bpet\b")
item('toothpaste', 'toothpaste', 'health', r"\btooth ?paste|\bdental (cream|gel)|\btooth powder", SETW + r"|\btoothbrush|\bdog\b|\bpet\b")
item('wig', 'wig', 'beauty', r"\bwigs?\b|\bunits?\b|\bfrontal\b|\bclosure\b", r"\bcap\b(?! wig)|\bstand\b|\bglue\b|\bhead\b|\bcomb\b|\bbrush\b|\bcostume\b|\bshampoo")
item('lace front wig', 'wig', 'beauty', r"\blace\b.*\bwigs?\b|\bwigs?\b.*\blace\b|\bfrontal wig|\bunit\b", r"\bglue\b|\bstand\b|\bcap\b(?! wig)|\btape\b|\bcostume")
item('hair extensions', 'hair extensions', 'beauty', r"\bextensions?\b|\bbundles?\b|\bclip[- ]ins?\b|\bweaves?\b|\btape[- ]ins?\b|\bponytail\b|\bhair pieces?\b", r"\bwig\b|\bcomb|\bbrush|\bglue|\bremover")
item('halloween costume', 'costume', 'costumes', r"\bcostumes?\b|\boutfit\b|\bjumpsuit|\bmask\b|\bdress\b|\bonesie", r"\bwig\b(?!.*costume)|\bmakeup\b|\bface paint|\bcandy")
item('witch costume', 'costume', 'costumes', r"\bwitch\b", r"\bwitch hazel|\bhat only\b|\bbroom\b(?!.*costume)|\bnail")
item('kids costume', 'costume', 'costumes', r"\bcostumes?\b|\boutfit\b|\bjumpsuit|\bdress up", r"\bwig\b(?!.*costume)|\bmakeup\b|\bface paint|\badult\b|\bwomen|\bmen'?s\b", 'kids')
item('face paint', 'face paint', 'beauty', r"\bface ?paint|\bbody paint|\bface (and|&) body|\bgrease ?paint|\bmakeup\b|\bpaint\b", r"\bwall paint|\bspray paint|\bcanvas|\bbrush only")
item('false eyelashes', 'false eyelashes', 'beauty', r"\blash(es)?\b|\beyelash(es)?\b|\bfalse lashes|\bstrip lash", r"\bserum\b|\bglue\b(?!.*lash)|\bcurler|\bmascara|\bgrowth|\bremover")
item('hair dryer', 'hair dryer', 'beauty', r"\bhair ?dryers?\b|\bblow ?dryers?\b|\bblow ?dry\b|\bdryer\b", r"\bnail dryer|\bclothes|\bwasher|\blaundry|\bdiffuser only|\battachment|\bbrush\b(?!.*dryer)")
item('acne cream', 'acne treatment', 'beauty', r"\bacne\b|\bblemish|\bspot (treatment|gel|cream)|\bbenzoyl|\bsalicylic|\bpimple", SETW)

# ---- F. home / lighting / furniture ----
LIGHT_ACC = r"\b(shade|bulbs?|canopy|chain|kit|mount(ing)? (plate|bracket)|downrod|down rod|replacement glass|glass (shade|globe)|crystal pack|finial|adapter|wall plate|switch|dimmer|remote|socket|cord kit|extension rod|harp)\b"
item('chandelier', 'chandelier', 'lighting', r"\bchandeliers?\b", LIGHT_ACC + r"|\bearrings?|\bnecklace")
item('crystal chandelier', 'chandelier', 'lighting', r"\bchandeliers?\b", LIGHT_ACC + r"|\bearrings?|\bnecklace")
item('ceiling fan', 'ceiling fan', 'lighting', r"\bceiling fans?\b|\bfans?\b", LIGHT_ACC + r"|\bblades? only|\bfan blade|\bfan light kit")
item('ceiling fan with light', 'ceiling fan', 'lighting', r"\bfans?\b", r"\bfan blade|\bdownrod|\bremote\b|\bshade\b|\bwall control|\blight kit\b(?!.*fan with)")
item('floor lamp', 'floor lamp', 'lighting', r"\bfloor lamps?\b|\btorchiere|\barc lamp|\bfloor light", LIGHT_ACC)
item('table lamp', 'table lamp', 'lighting', r"\btable lamps?\b|\bdesk lamps?\b|\bbedside lamp|\baccent lamp|\bbuffet lamp|\bportable lamp|\blamp\b", LIGHT_ACC + r"|\bfloor lamp|\bend table\b|\bside table\b(?!.*lamp)")
item('desk lamp', 'desk lamp', 'lighting', r"\bdesk lamps?\b|\btask lamp|\btable lamp|\bbankers? lamp|\bdesk light|\blamp\b", LIGHT_ACC + r"|\bfloor lamp|\bdesk\b(?!.*lamp)")
item('wall sconce', 'wall sconce', 'lighting', r"\bsconces?\b|\bwall (light|lamp|fixture|lantern)", LIGHT_ACC)
item('pendant light', 'pendant light', 'lighting', r"\bpendants?\b|\bmini pendant|\bhanging light|\bisland light", LIGHT_ACC + r"|\bnecklace|\bcharm|\bgold\b.*\bchain\b|\bjewel")
item('outdoor wall light', 'outdoor light', 'lighting', r"\boutdoor\b.*\b(wall|sconce|lantern|light|lamp|fixture)|\bexterior\b.*\blight|\bporch light|\bwall lantern", LIGHT_ACC + r"|\bpost\b(?! light)|\bpier mount")
item('LED light bulb', 'light bulb', 'lighting', r"\bbulbs?\b|\blamps?\b.*\bled\b|\ba19\b|\bbr30\b|\bpar\d+|\bmr16\b|\be26\b|\bgu10\b", r"\bfixture\b|\bchandelier|\bsconce|\bpendant|\bfan\b|\bvanity|\bkit\b|\bstrip\b")
item('bathroom vanity light', 'vanity light', 'lighting', r"\bvanity\b|\bbath (bar|light|fixture)|\bbathroom light|\bbath\b.*\blight", LIGHT_ACC + r"|\bvanity (cabinet|mirror|top|stool|bench|base|sink)\b|\bsink\b|\bfaucet")
item('kitchen faucet', 'faucet', 'plumbing', r"\bfaucets?\b|\bmixer tap|\bpull[- ]down\b|\bpull[- ]out\b", r"\bhandle (kit|only)|\bcartridge|\baerator|\bescutcheon|\bdeck plate|\bsupply line|\bvalve only|\brepair|\bsoap dispenser|\bsprayer only|\bdrain")
item('bathroom faucet', 'faucet', 'plumbing', r"\bfaucets?\b|\bwidespread|\bcenterset|\bsingle hole|\bbasin tap|\blavatory\b", r"\bhandle (kit|only)|\bcartridge|\baerator|\bescutcheon|\bdeck plate|\bsupply line|\bvalve only|\brepair|\bdrain|\bshower(head)?\b|\btub spout")
item('side table', 'side table', 'furniture', r"\b(side|end|accent|nesting|pedestal|c|drink|bedside) tables?\b|\bnightstands?\b|\bside table", r"\blamp\b|\bcoffee table|\bdining table|\bconsole|\bcover\b|\bcloth\b|\blight\b")
item('coffee table', 'coffee table', 'furniture', r"\bcoffee tables?\b|\bcocktail tables?\b|\bcenter table", r"\bbook\b|\blamp\b|\bcover\b|\bmug\b|\bend table|\bside table|\bconsole")
item('dining chair', 'chair', 'furniture', r"\b(dining|side|arm|parsons|kitchen)? ?chairs?\b", r"\bchair (cushion|pad|cover|mat|leg|glide|caster)s?|\bhigh ?chair|\bbar stool|\bcounter stool|\btable\b(?!.*chair)|\bset\b|\bwheelchair|\bchair rail")
item('bar stool', 'bar stool', 'furniture', r"\b(bar|counter|swivel|backless)? ?stools?\b", r"\bstep stool\b|\bfoot ?stool|\bset\b|\bcushion|\bcover\b|\bpiano|\bvanity stool")
item('bookshelf', 'bookcase', 'furniture', r"\bbook ?(shel(f|ves)|cases?)\b|\betagere|\bshelving unit|\bladder shel|\bdisplay shel|\bshel(f|ves)\b", r"\bbracket|\bbookends?\b|\bshelf liner|\blight\b|\bsconce|\bwall shelf bracket")
item('wall mirror', 'mirror', 'decor', r"\bmirrors?\b", r"\bmirror (ball|tiles?)|\bcar\b|\bmakeup mirror\b|\bcompact\b|\bmirrored (cabinet|chest|nightstand|dresser|table)|\bvanity light|\bsconce|\bsunglasses|\bmirror finish")
item('area rug', 'rug', 'decor', r"\brugs?\b|\bcarpets?\b|\brunner\b|\bmats?\b", r"\brug pad|\bgripper|\bcleaner|\bcarpet cleaner|\bbath mat|\byoga mat|\bmouse ?pad|\bmouse mat|\bplacemat")
item('dresser', 'dresser', 'furniture', r"\bdressers?\b|\bchest of drawers|\bdrawer chest|\bchests?\b|\bbureau|\bcommode|\btallboy", r"\bdresser (knob|pull|mirror|scarf)|\bhandle|\bknob|\bpull\b|\bmirror\b(?!.*dresser)|\btreasure chest|\btool chest|\bice chest|\bchest (rig|bag|strap|pack)")
item('nightstand', 'nightstand', 'furniture', r"\bnight ?stands?\b|\bbedside (table|cabinet|chest)|\bnight table|\bend table|\bside table", r"\blamp\b|\blight\b|\bcharger|\bclock")
item('ottoman', 'ottoman', 'furniture', r"\bottomans?\b|\bpoufs?\b|\bfoot ?stools?\b|\bfootrest|\bhassock", r"\bcover\b|\bslipcover")
item('recliner chair', 'recliner', 'furniture', r"\brecliners?\b|\breclining (chair|sofa|loveseat)|\bpower lift chair|\blift chair", r"\bcover\b|\bslipcover|\bremote\b|\bhandle\b|\bmechanism")
item('TV stand', 'tv stand', 'furniture', r"\btv (stand|console|cabinet|unit)|\bmedia (console|cabinet|stand|center)|\bentertainment (center|console|unit)|\bcredenza|\bmedia\b", r"\btv mount|\bwall mount|\bbracket|\btelevision\b(?! stand)|\bremote")
item('smoke detector', 'smoke detector', 'safety', r"\bsmoke (detector|alarm)|\bsmoke and carbon|\bsmoke & co|\bfire alarm|\bsmoke\b.*\balarm", r"\bbattery only|\bmount(ing)? plate|\bcover\b|\bguard\b")
item('carbon monoxide detector', 'co detector', 'safety', r"\bcarbon monoxide|\bco (detector|alarm)|\bco\b.*\balarm", r"\bbattery only|\bmount(ing)? plate")
item('robot vacuum', 'robot vacuum', 'appliances', r"\brobot(ic)? (vacuum|cleaner|mop)|\brobovac|\bvacuum\b.*\brobot|\bmop\b.*\brobot|\brobot\b", r"\bbrush(es)?\b(?!.*robot vacuum)|\bfilter|\bmop pads?|\bdust ?bags?|\breplacement|\baccessor|\bkit\b|\bbattery\b")
item('smart plug', 'smart plug', 'electronics', r"\bplugs?\b|\boutlets?\b", r"\bplug[- ]?in (light|fan|air)|\bhub\b(?!.*plug)|\bearplugs?|\bbutt plug|\bspark plug|\bdrain plug")
item('indoor garden', 'indoor garden', 'home', r"\bgardens?\b|\bplanters?\b|\bgrow(ing)? (kit|light|system)|\bsmart garden|\bpods?\b", r"\bplant pods?\b(?!.*garden)|\breplacement|\brefill|\bseed pods?\b|\bgarden (hose|light|stake|statue)")
item('outdoor string lights', 'string lights', 'lighting', r"\bstring lights?\b|\bstring\b.*\blights?\b|\bcafe lights|\bfestoon|\bbistro lights", r"\bguitar|\bcorded|\bchandelier|\bpendant")
item('lamp shade', 'lamp shade', 'lighting', r"\bshades?\b", r"\bwindow shade|\broller shade|\bsun ?shade|\beye shade|\beyeshadow|\bshade sail", group='accessory')
item('ceiling fan light kit', 'fan light kit', 'lighting', r"\blight kit|\bled kit|\bfan light|\blight fixture kit", r"\bceiling fan\b(?!.*kit)", group='accessory')

# ---- G. electronics / appliances ----
item('iPhone 15 case', 'phone case', 'electronics', r"\bcases?\b|\bcover\b|\bfolio|\bbumper|\bmagsafe", r"\bscreen protector\b(?!.*case)|\bcharger\b(?!.*case)|\bcable|\bglass\b(?!.*case)|\bwatch\b|\bairpods\b|\bipad\b|\bsamsung|\bgalaxy|\bpixel", group='accessory')
item('phone case', 'phone case', 'electronics', r"\bcases?\b|\bcover\b|\bfolio|\bbumper", r"\bscreen protector\b(?!.*case)|\bcable|\bwatch\b|\bairpods\b|\bipad\b|\btablet|\blaptop|\bpillow ?case|\bbriefcase|\bsuitcase|\bpencil case|\bshowcase|\bdisplay case|\bwatch case|\bjewelry", group='accessory')
item('iPhone charger', 'phone charger', 'electronics', r"\bchargers?\b|\bcharging (block|brick|adapter|cable|pad|stand|station)|\bpower adapter|\bwall adapter|\bmagsafe\b|\bwireless charg|\bpd\b.*\b\d+w|\bgan\b", r"\bcase\b(?!.*charg)|\bscreen protector|\bcar mount\b(?!.*charg)")
item('USB C cable', 'cable', 'electronics', r"\bcables?\b|\bcords?\b|\bwires?\b|\bleads?\b", r"\bhub\b(?!.*cable)|\badapter\b(?!.*cable)|\bcharger\b(?!.*cable)|\bdock|\borganizer|\bclips?\b|\bties?\b|\bmanagement|\bsleeve|\bprotector|\bcable box")
item('HDMI cable', 'cable', 'electronics', r"\bhdmi\b.*\b(cables?|cords?)\b|\b(cables?|cords?)\b.*\bhdmi\b", r"\bswitch\b|\bsplitter|\badapter\b(?!.*cable)|\bhub\b|\bextender|\bcapture")
item('wireless earbuds', 'earbuds', 'electronics', r"\bear ?buds?\b|\bearphones?\b|\bin[- ]ear\b|\btws\b|\bairpods?\b|\bbuds\b|\bopen[- ]ear|\bheadphones?\b", r"\bcase\b(?!.*earbuds with)|\bcover\b|\bear ?tips?|\breplacement|\bcharging case only|\bskin\b|\bhook\b|\bstrap\b|\bholder\b")
item('headphones', 'headphones', 'electronics', r"\bhead ?phones?\b|\bheadsets?\b|\bear ?buds?\b|\bearphones?\b|\bover[- ]ear\b|\bon[- ]ear\b", r"\bcase\b(?!.*headphones with)|\bear ?pads?|\bcushions?|\bstand\b|\bhanger|\bhook\b|\badapter|\bsplitter|\bcable\b(?!.*headphones)|\breplacement|\bamplifier")
item('laptop', 'laptop', 'electronics', r"\blaptops?\b|\bnotebook\b|\bchromebook|\bmacbook|\bthinkpad|\bultrabook|\b2[- ]in[- ]1\b", r"\bbag\b|\bcase\b|\bsleeve|\bstand\b|\bcharger|\badapter|\bdock|\bskin\b|\bkeyboard\b(?!.*laptop)|\bbackpack|\bcooling pad|\bscreen protector|\bbattery|\bmouse|\bdesk|\btable|\bmemory|\bram\b|\bssd\b|\bnotebook (paper|journal)|\bpower bank")
item('gaming laptop', 'laptop', 'electronics', r"\blaptops?\b|\bnotebook\b", r"\bbag\b|\bcase\b|\bsleeve|\bstand\b|\bcharger|\badapter|\bdock|\bskin\b|\bbackpack|\bcooling pad|\bmouse\b|\bheadset")
item('TV', 'tv', 'electronics', r"\b(tvs?|television|smart tv|oled|qled|led tv|4k uhd|uhd tv|roku tv|google tv|fire tv)\b", r"\btv (stand|mount|bracket|console|cabinet|antenna|remote|box|stick|tray|unit|lift|cover)\b|\bmount\b|\bbracket|\bremote\b|\bantenna|\bcable\b|\bstick\b|\bstreaming (device|player)|\bdongle|\bhdmi\b|\bcase\b|\bscreen protector|\bgame\b|\bdvd\b|\bseason\b|\bxbox|\bps5|\bswitch|\bsoundbar")
item('55 inch TV', 'tv', 'electronics', r"\b(tvs?|television|smart tv|oled|qled|led tv|4k uhd|uhd tv|roku tv|google tv|fire tv)\b", r"\btv (stand|mount|bracket|console|cabinet|antenna|remote|box|stick|cover|unit|lift)\b|\bmount\b|\bbracket|\bremote\b|\bstand\b|\bcover\b|\bscreen protector|\bsoundbar")
item('Samsung TV', 'tv', 'electronics', r"\b(tvs?|television|smart tv|oled|qled|led tv|4k|uhd|crystal uhd|neo qled|the frame)\b", r"\btv (stand|mount|bracket|remote|cover)\b|\bmount\b|\bbracket|\bremote\b|\bstand\b|\bsoundbar|\bmonitor\b|\bphone\b|\bgalaxy|\brefrigerator|\bwasher|\bdryer|\bmicrowave|\brange\b|\bdishwasher", brand='samsung')
item('refrigerator', 'refrigerator', 'appliances', r"\brefrigerators?\b|\bfridges?\b|\bfreezer\b|\bfrench door\b|\bside[- ]by[- ]side|\btop[- ]freezer|\bbottom[- ]freezer|\bmini fridge|\bbeverage center|\bwine cooler", r"\bfilter\b|\bwater filter|\bshel(f|ves)|\bdrawer|\bhandle|\bgasket|\bice maker kit|\bmagnet|\bthermometer|\borganizer|\bbin\b|\bkit\b|\bpanel\b|\btrim\b")
item('washing machine', 'washer', 'appliances', r"\bwash(er|ing machine)s?\b|\blaundry center|\bfront[- ]load|\btop[- ]load|\bwasher/dryer|\bwasher dryer", r"\bpedestal|\bhose|\bstacking kit|\bdryer\b(?!.*wash)|\bdish ?washer|\bpressure washer|\bpower washer|\bwasher fluid|\bwasher (pump|motor|belt|lid)|\bwasher\b.*\b(bolt|screw|nut)|\bflat washer|\block washer|\bsheet|\bpods")
item('microwave', 'microwave', 'appliances', r"\bmicrowaves?\b|\bover[- ]the[- ]range|\bspeed oven|\bcountertop microwave", r"\btrim kit|\bplate\b|\bturntable|\bcover\b|\bfilter|\bshelf|\bstand\b|\bcart\b|\bbag\b|\bdrawer microwave kit|\bmicrowavable|\bmicrowave[- ]safe|\bpopcorn")
item('air fryer', 'air fryer', 'appliances', r"\bair ?fryers?\b|\bair fry\b|\bfryer\b|\btoaster oven", r"\bliners?\b|\bpaper\b|\bparchment|\baccessor|\bbasket\b(?!.*fryer)|\brack\b|\bcover\b|\bcookbook|\bmat\b|\bkit\b")
item('tablet', 'tablet', 'electronics', r"\btablets?\b|\bipad\b|\bgalaxy tab|\bfire hd|\bsurface (pro|go)|\btab \w+|\bpad\b", r"\bcase\b|\bcover\b|\bstand\b|\bscreen protector|\bkeyboard\b(?!.*tablet with)|\bstylus|\bpen\b|\bcharger|\bholder|\bmount\b|\bsleeve|\bbag\b|\bvitamin|\bsupplement|\bcapsule|\bmg\b|\bdishwasher|\bwriting tablet|\btoilet")
item('computer monitor', 'monitor', 'electronics', r"\bmonitors?\b|\bdisplay\b|\bscreen\b", r"\bmonitor (arm|stand|mount|riser|light|cable)|\barm\b|\bmount\b|\briser|\bstand\b|\bbaby monitor|\bheart rate|\bblood pressure|\bglucose|\bsmoke|\bair quality|\bscreen protector|\bcleaner|\bprivacy screen|\bbaby\b|\bpet\b|\bcamera\b")
item('wireless mouse', 'mouse', 'electronics', r"\bmouse\b|\bmice\b|\btrackball", r"\bmouse ?(pad|mat|bungee|feet|skates)|\bkeyboard\b(?!.*mouse)|\bmouse trap|\bmickey|\bminnie|\bcostume|\btoy\b")
item('mechanical keyboard', 'keyboard', 'electronics', r"\bkeyboards?\b|\bkeypad", r"\bkeycaps?\b|\bkeyboard (cover|case|tray|stand|bag|cleaner|wrist rest|skin)|\bwrist rest|\bpiano\b|\bmusical|\bsynth|\bmidi|\bmouse\b(?!.*keyboard)|\bcase\b(?! keyboard)|\bswitch(es)? only")
item('power bank', 'power bank', 'electronics', r"\bpower ?banks?\b|\bportable charger|\bbattery pack|\bbattery bank|\bmagnetic battery|\bmagsafe battery|\bpower station|\bportable power", r"\bcase\b(?!.*power)|\bcable\b(?!.*power bank)")
item('projector', 'projector', 'electronics', r"\bprojectors?\b|\bpico\b|\bbeamer", r"\bscreen\b(?!.*projector)|\bmount\b|\bbracket|\bstand\b|\bbulb|\blamp\b|\bbag\b|\bcase\b|\bstar projector light")
item('3D printer', '3d printer', 'electronics', r"\b3d printers?\b|\bprinters?\b|\bender\b|\bk1\b|\bhalot\b|\bresin printer|\bfdm\b|\bcr-\d+", r"\bfilament\b|\bnozzle|\bhotend|\bhot end|\bextruder\b(?!.*printer)|\bbed\b(?!.*printer)|\bresin\b(?!.*printer)|\bpla\b|\bpetg\b|\babs\b|\btpu\b|\bspare|\bupgrade|\bkit\b|\bbelt\b|\bboard\b|\bfan\b|\bmotor|\benclosure\b(?!.*printer)|\bplate\b|\bsheet\b|\bfilm\b|\bscraper|\bcleaning")
item('3D printer filament', 'filament', 'electronics', r"\bfilaments?\b|\bpla\b|\bpetg\b|\babs\b|\btpu\b", r"\bprinter\b(?!.*filament)|\bdryer\b|\bholder|\bnozzle|\bhotend")
item('bluetooth speaker', 'speaker', 'electronics', r"\bspeakers?\b|\bsoundbar|\bboombox|\bsound bar|\bsubwoofer", r"\bspeaker (stand|mount|wire|cable|grill|cover|bracket)|\bmount\b|\bstand\b|\bcable\b|\bwire\b|\bcase\b|\bbag\b|\bspeakerphone|\bspeaker system\b(?!.*bluetooth)")
item('wifi router', 'router', 'electronics', r"\brouters?\b|\bmesh\b|\bwi[- ]?fi (system|6|7|extender)|\baccess point|\bgateway|\bmodem", r"\bwood ?router|\brouter (bit|table|lift|base|plate)|\bbits?\b|\bplunge|\btrim router|\bcompact router\b(?!.*wi)")
item('NAS storage', 'nas', 'electronics', r"\bnas\b|\bnetwork attached|\bnetwork storage|\bcloud storage|\bprivate cloud|\bdxp", r"\benclosure\b(?!.*nas)|\bcable|\bhub\b|\bdocking|\badapter")
item('dishwasher', 'dishwasher', 'appliances', r"\bdish ?washers?\b", r"\bpods?\b|\bdetergent|\brinse aid|\bcleaner|\btablets?\b|\binstallation kit|\bpanel\b|\brack\b|\bbasket\b|\bsalt\b|\bsafe\b")
item('electric kettle', 'kettle', 'appliances', r"\bkettles?\b|\bwater boiler|\btea ?pot\b(?!.*cover)", r"\bkettlebells?|\bdescaler|\bkettle corn|\bfilter\b|\bdrum\b|\bgrill\b")
item('LG refrigerator', 'refrigerator', 'appliances', r"\brefrigerators?\b|\bfridges?\b|\bfrench door\b|\bside[- ]by[- ]side|\bcounter[- ]depth|\bfreezer", r"\bfilter\b|\bwater filter|\bshel(f|ves)|\bdrawer|\bhandle|\bgasket|\bice maker kit|\bkit\b", brand='lg')

# ---- H. games / toys ----
item('PS5 game', 'video game', 'games', r"\bps5\b|\bplaystation 5\b|\bplaystation\b", r"\bcontroller\b(?!.*game)|\bconsole\b|\bheadset|\bcharger|\bstand\b|\bskin\b|\bcover\b|\bcase\b(?! of)|\bgift card|\bwallet|\bplus\b.*\bmonth|\bsubscription|\bmembership|\bpsn card|\bpoints|\bcredits?\b|\bcurrency|\bcoins")
item('Xbox gift card', 'gift card', 'games', r"\bgift ?cards?\b|\bcards?\b|\bcredit\b|\bwallet\b|\b\$\d+|\bvoucher|\bcode\b|\busd\b|\bgame pass", r"\bcontroller\b|\bheadset|\bconsole\b", brand='xbox')
item('Steam gift card', 'gift card', 'games', r"\bgift ?cards?\b|\bcards?\b|\bwallet\b|\bvoucher|\bcredit|\b\$\d+|\busd\b|\bcode\b", r"\bsteam (cleaner|mop|iron|deck)\b|\bsteamer|\bsteam deck", brand='steam')
item('Minecraft', 'video game', 'games', r"\bminecraft\b", r"\bplush\b|\btoy\b|\bfigure|\blego\b|\bshirt|\bhoodie|\bbackpack|\bbook\b|\bcostume|\bmug\b|\bcoins?\b|\bminecoins|\bcurrency|\bpoints\b|\bdlc\b|\bskin\b|\btexture pack|\bmash[- ]up")
item('Call of Duty', 'video game', 'games', r"\bcall of duty\b|\bcod\b|\bmodern warfare|\bblack ops|\bwarzone", r"\bpoints\b|\bcod points|\bbattle pass|\bbundle\b|\bpack\b|\bskin\b|\bdlc\b|\bcurrency|\btracer|\boperator|\bvault edition upgrade|\bupgrade\b")
item('Elden Ring', 'video game', 'games', r"\belden ring\b", r"\bdlc\b(?!.*edition)|\bshadow of the erdtree\b(?!.*edition)|\bguide\b|\bbook\b|\bart ?book|\bsoundtrack|\bfigure\b|\bstatue|\bposter")
item('Nintendo Switch game', 'video game', 'games', r"\bswitch\b|\bnintendo\b", r"\bconsole\b|\bcontroller\b|\bjoy[- ]?con|\bdock\b|\bcase\b|\bcharger|\bscreen protector|\bgrip\b|\bmemory card|\bsd card|\bonline\b.*\bmembership|\bnso\b|\bgift card|\beshop card|\bwall switch|\blight switch|\bnetwork switch|\bhdmi switch|\bkvm|\bswitchbot")
item('rent a video game', 'game rental', 'games', r"\b(ps5|ps4|xbox|switch|nintendo|playstation|game|wii|3ds)\b", r"\bgift card|\bcontroller\b|\bheadset|\bconsole\b|\bpoints\b|\bcurrency|\bdlc\b")
item('diecast car', 'model car', 'toys', r"\bdie[- ]?cast\b|\bmodel (car|truck|vehicle)|\b1[:/]\d{2}\b|\bscale\b|\bminichamps|\bautoart|\bmaisto|\bgreenlight|\bhot wheels", r"\bdisplay case\b(?!.*diecast)|\bcar seat|\bcar charger|\bcar mount|\bcar cover\b(?!.*scale)")
item('1:18 scale model car', 'model car', 'toys', r"\b1[:/]18\b", r"\bdisplay case\b|\bfigure\b(?!.*car)")
item('model truck', 'model truck', 'toys', r"\b(truck|lorry|semi|tractor|trailer|pickup|tanker|dump)\b", r"\btruck (bed|cap|cover|mat|tool ?box|rack)\b|\btow strap|\bmud flaps?|\bhitch\b|\btailgate|\bcar seat")
item('Barbie doll', 'doll', 'toys', r"\bbarbie\b", r"\bshirt\b|\bpajamas?\b|\bcostume|\bbackpack|\bbook\b|\bdress up costume|\bwig\b", brand=None)
item('doll for a girl', 'doll', 'toys', r"\bdolls?\b|\bbarbie\b|\bbaby doll|\bplaymate", r"\bdollhouse\b(?! doll)|\bdoll (clothes|stroller|bed|house|furniture)\b|\bshirt\b|\bdress\b(?!.*doll)|\bwig\b|\bcostume|\bcake|\bmakeup", 'kids')
item('toy for a 3 year old', 'toy', 'toys', r"\btoys?\b|\bdolls?\b|\bplaysets?\b|\bpuzzles?\b|\bblocks?\b|\bplush\b|\bfigures?\b|\bstacker|\bride[- ]on|\bmodel\b|\bdiecast|\bcars?\b|\bgames?\b", r"\badult\b|\bwomen|\bmen'?s\b|\bvibrat|\bsex\b|\bvape|\bdog toy|\bcat toy|\bpet\b|\bshirt|\bpajama|\bcostume")
item('board game', 'board game', 'toys', r"\bboard games?\b|\bgame\b.*\b(family|party|strategy|card|board)|\bchess\b|\bmonopoly|\bscrabble|\bcatan|\bcheckers|\bbackgammon|\bdominoes", r"\bpc\b|\bsteam\b|\bxbox|\bps[45]\b|\bswitch\b|\bkey\b|\bglobal\b|\bdigital|\bdlc\b|\bgift card|\btable\b(?!.*game)|\bcabinet")
item('puzzle', 'puzzle', 'toys', r"\bpuzzles?\b|\bjigsaw", r"\bpuzzle (mat|board|frame|glue|saver|sorting tray)|\bglue\b|\bmat\b|\bframe\b|\bpc\b|\bsteam\b|\bxbox\b|\bps[45]\b|\bswitch\b|\bkey\b|\bglobal\b|\bdlc\b|\bvr\b|\bring\b|\bnecklace|\bpuzzle ring|\bpuzzle piece (earrings|necklace|pendant)")

# ---- I. jewelry / watches / luxury ----
RING_BAD = r"\bearrings?\b|\bnecklace|\bpendant|\bbracelet|\bring (light|binder|holder|box|dish|sizer|guard|stand)|\bkey ?rings?\b|\bo-ring|\bdoor ring|\bteething ring|\bnapkin ring|\bring doorbell|\bshower ring|\bcurtain ring|\bboxing ring|\bonion rings?|\bpiston ring|\bbearing|\bspring\b|\bstring\b|\bset\b(?!.*ring)|\bbinder|\bring camera|\bring light|\bnose ring|\bbelly ring|\btoe ring|\bring sling|\bbaby ring"
item('engagement ring', 'ring', 'jewelry', r"\bengagement rings?\b|\brings?\b|\bsolitaire\b|\bhalo\b", RING_BAD + r"|\bwedding band\b(?!.*set)|\bband\b(?!.*engagement)")
item('diamond ring', 'ring', 'jewelry', r"\brings?\b|\bsolitaire\b|\bband\b", RING_BAD)
item('silver ring size 7', 'ring', 'jewelry', r"\brings?\b|\bband\b", RING_BAD)
item("men's wedding band", 'ring', 'jewelry', r"\bbands?\b|\brings?\b", RING_BAD + r"|\bwatch band|\bwatch strap|\bhair band|\bheadband|\brubber band|\bresistance band|\barm ?band|\bwrist ?band|\bsweat ?band", 'men')
item("women's necklace", 'necklace', 'jewelry', r"\bnecklaces?\b|\bpendants?\b|\bchokers?\b|\blockets?\b|\bchains?\b", r"\bearrings?\b|\bring\b(?!.*necklace)|\bbracelet\b(?!.*necklace)|\bset\b|\bkey ?chain|\bchain ?link\b(?!.*necklace)|\bwatch\b|\bpendant light|\blight\b|\blamp\b|\bchandelier|\bmen'?s\b", 'women')
item('gold necklace', 'necklace', 'jewelry', r"\bnecklaces?\b|\bpendants?\b|\bchokers?\b|\blockets?\b|\bchains?\b", r"\bearrings?\b|\bring\b(?!.*necklace)|\bbracelet\b(?!.*necklace)|\bset\b|\bkey ?chain|\bwatch\b|\bpendant light|\blight\b|\blamp\b|\bchandelier|\bsconce")
item('pearl necklace', 'necklace', 'jewelry', r"\bpearl\b", r"\bearrings?\b|\bring\b(?!.*necklace)|\bbracelet\b(?!.*necklace)|\bset\b|\blight\b|\blamp\b|\bpaint\b|\bbeads?\b(?!.*necklace)|\byarn|\bbag\b|\bclutch|\bhair|\bshoes?|\bsandals?|\bheels?|\bnail|\blipstick|\beyeshadow|\bpolish")
item('gold earrings', 'earrings', 'jewelry', r"\bearrings?\b|\bstuds?\b|\bhoops?\b|\bhuggies?\b|\bear cuffs?\b|\bdrops?\b", r"\bnecklace\b(?!.*earring)|\bring\b(?!.*earring)|\bset\b|\bbracelet\b(?!.*earring)|\bbacks only|\bearring (backs|holder|stand|organizer)")
item('bracelet', 'bracelet', 'jewelry', r"\bbracelets?\b|\bbangles?\b|\bcuffs?\b|\btennis bracelet|\bcharm\b", r"\bnecklace\b(?!.*bracelet)|\bearrings?\b(?!.*bracelet)|\bring\b(?!.*bracelet)|\bset\b|\bwatch\b|\bcuff ?links?\b|\bcuffed|\bblood pressure cuff|\bsleeve cuff|\bjeans|\bshirt\b|\bpants\b")
item('anklet', 'anklet', 'jewelry', r"\banklets?\b|\bankle (bracelet|chain)", r"\bset\b|\bsocks?\b|\bboots?\b")
item("men's watch", 'watch', 'watches', r"\bwatch(es)?\b|\bchronograph|\bautomatic\b|\bdiver\b|\bgmt\b|\bsubmariner|\bdatejust|\bseamaster|\bspeedmaster|\boyster", r"\bwatch (band|strap|box|case|winder|stand|roll|tool|link|bracelet|charger|protector|repair)|\bband\b(?!.*watch)|\bstrap\b(?!.*watch)|\bwinder|\bsmart ?watch\b(?!.*men)|\bwatch gang subscription|\bwatchgang box|\bsubscription|\bmembership|\bmonth|\bwomen|\bladies|\blady\b", 'men')
item("women's watch", 'watch', 'watches', r"\bwatch(es)?\b|\bchronograph|\bautomatic\b|\bdatejust|\blady[- ]?datejust|\bcartier\b|\btank\b", r"\bwatch (band|strap|box|case|winder|stand|roll|tool|charger|protector)|\bband\b(?!.*watch)|\bstrap\b(?!.*watch)|\bwinder|\bsubscription|\bmembership|\bmen'?s\b", 'women')
item('Rolex', 'watch', 'watches', r"\bwatch(es)?\b|\bsubmariner|\bdatejust|\bdaytona|\bgmt|\boyster|\bexplorer|\bday[- ]date|\byacht[- ]master|\bair[- ]king|\bmilgauss|\bsky[- ]dweller|\bsea[- ]dweller|\bcellini|\b\d{5,6}\b", r"\bwatch (band|strap|box|case|winder|stand|roll|tool)|\bstrap\b|\bband\b(?!.*rolex)|\bbox\b|\bpapers? only|\bbezel only|\bdial only|\bbracelet only|\bcufflinks", brand='rolex')
item('Seiko watch', 'watch', 'watches', r"\bwatch(es)?\b|\bautomatic\b|\bdiver\b|\bpresage|\bprospex|\b5 sports|\bsrp|\bsnk|\bsbdc|\bspb", r"\bwatch (band|strap|box|case|winder|stand|roll|tool)|\bstrap\b|\bband\b(?!.*seiko)", brand='seiko')
item('smart watch', 'smartwatch', 'electronics', r"\bsmart ?watch(es)?\b|\bapple watch\b|\bgalaxy watch|\bfitness tracker|\bfitbit\b|\bgarmin\b|\bwatch\b.*\b(gps|bluetooth|fitness)", r"\bband\b|\bstrap\b|\bcharger|\bcase\b|\bscreen protector|\bstand\b|\bdock\b|\bcover\b")
item('watch band', 'watch band', 'accessories', r"\bbands?\b|\bstraps?\b|\bbracelet\b|\bnato\b|\bloop\b", r"\bwatch\b(?!.*(band|strap|bracelet|loop))", group='accessory')
item('Louis Vuitton bag', 'handbag', 'bags', r"\bbags?\b|\btotes?\b|\bclutch|\bhandbag|\bpurse|\bspeedy|\bneverfull|\balma|\bkeepall|\bpochette|\bsatchel|\bbackpack|\bcrossbody|\bshoulder|\bmessenger|\bbucket|\bnoe\b|\bmonogram", r"\bwallet\b(?!.*bag)|\bkey (holder|pouch|ring)|\bbag charm|\bcard holder|\bbelt\b|\bshoes?\b|\bsneakers?|\bscarf|\bsunglasses|\bbracelet|\bnecklace|\bearrings?|\bring\b|\bstrap only|\bdust ?bag only|\binsert|\borganizer", brand='louis vuitton')
item('Chanel bag', 'handbag', 'bags', r"\bbags?\b|\bflap\b|\btotes?\b|\bclutch|\bhandbag|\bpurse|\bboy\b|\bwoc\b|\bbackpack|\bcrossbody|\bshoulder|\bvanity|\bcamera case", r"\bwallet\b(?!.*(bag|on chain))|\bcard holder|\bbelt\b|\bshoes?\b|\bsneakers?|\bscarf|\bsunglasses|\bbracelet|\bnecklace|\bearrings?|\bbrooch|\bring\b|\bperfume|\bparfum|\beau de|\blipstick|\bnail", brand='chanel')
item('Gucci belt', 'belt', 'accessories', r"\bbelts?\b", r"\bbelt bag\b|\bbelted\b|\bbag\b", brand='gucci')
item('Hermes scarf', 'scarf', 'accessories', r"\bscar(f|ves)\b|\bcarr[eé]\b|\btwilly|\bshawl|\bstole|\bcashmere\b.*\bsilk|\bsilk\b.*\b(90|70|140)|\bbandana|\bgavroche|\blosange|\bmaxi[- ]twilly", r"\bring\b|\bbag\b|\bbracelet|\bbelt\b|\bshoes?|\bsandals?|\btie\b", brand='hermes')
item('crossbody bag', 'handbag', 'bags', r"\bcross ?body\b|\bshoulder bag|\bsling\b|\bmessenger|\bcamera bag|\bsaddle bag|\bbags?\b|\bpouch\b", r"\bstrap only|\bbag strap\b(?! bag)|\bwallet\b(?!.*bag)|\bdiaper bag\b|\bsleeping bag|\bpunching bag|\bbean bag|\bgolf bag|\bshoe bag")
item('tote bag', 'tote', 'bags', r"\btotes?\b|\bshopper\b|\bbags?\b", r"\bdiaper bag\b|\bsleeping bag|\bpunching bag|\bbean bag|\bgolf bag|\bshoe bag|\bgarbage|\btrash")
item('backpack', 'backpack', 'bags', r"\bback ?packs?\b|\brucksack|\bdaypack|\bbook ?bag|\bknapsack", r"\bbackpack (cover|charm|strap|keychain|clip)|\bpin\b|\bpatch\b|\bkeychain|\bcharm\b")
item('sunglasses', 'sunglasses', 'accessories', r"\bsun ?glasses\b|\bshades\b|\baviators?\b|\bwayfarers?\b|\bsunnies", r"\bcase\b(?!.*sunglasses with)|\bcord\b|\bstrap\b|\bholder|\bchain\b|\bcleaner|\blens replacement")

# ---- J. sports / golf / soccer / outdoors ----
item('golf clubs', 'golf club', 'sports', r"\b(drivers?|irons?|iron set|wedges?|putters?|woods?|fairway|hybrids?|clubs?|package set|complete set)\b", r"\bheadcovers?\b|\bhead covers?\b|\bgrip\b|\bgrips\b|\bshafts? only|\bclub (cover|brush|cleaner)|\bbag\b|\bballs?\b|\bglove|\bshoes?|\bhat\b|\bpolo\b|\bshirt\b|\bpants\b|\bjacket|\bsweater|\bvest\b|\bskort|\bshorts?\b|\btowel|\bumbrella|\btee\b|\btees\b|\bwedge (sandals?|heels?|shoes?)|\bsoldering iron|\bflat iron|\bcurling iron|\bwaffle iron|\bsteam iron|\bclothes iron|\bdriver (bit|set)|\bscrewdriver|\bimpact driver|\bdriver's", group='item')
item('golf driver', 'golf driver', 'sports', r"\bdrivers?\b", r"\bheadcovers?\b|\bhead covers?\b|\bgrip\b|\bshaft only|\bscrewdriver|\bimpact driver|\bdriver (bit|set)|\bnut ?driver|\bdriver's|\bdriving|\bdriver (gloves?|shoes?|moccasins?)|\bloafer|\bdrivers? (cap|hat)|\bwrench|\bled driver|\bpower supply|\btransformer")
item('Cobra driver', 'golf driver', 'sports', r"\bdrivers?\b|\baerojet|\bltdx|\bdarkspeed|\bradspeed|\bspeedzone|\bking\b.*\bdriver", r"\bheadcovers?\b|\bhead covers?\b|\bgrip\b|\bshaft only|\bhat\b|\bcap\b|\bpolo\b|\bshirt\b|\bglove|\bshoes?\b|\bbag\b|\bballs?\b|\bwedge\b|\birons?\b|\bputter\b|\bhybrid\b|\bfairway\b|\bwoods?\b", brand='cobra')
item('golf balls', 'golf balls', 'sports', r"\bgolf balls?\b|\bballs?\b|\bdozen\b|\bpro v1\b|\bchrome soft", r"\bball (marker|retriever|holder|washer|cleaner)|\bmarker\b|\bretriever|\bball cap\b|\bdivot|\bhat\b|\bclip\b|\bsoccer|\bbasketball|\bfootball|\bvolleyball|\btennis|\bbaseball|\bbearing")
item('putter', 'putter', 'sports', r"\bputters?\b", r"\bheadcovers?\b|\bhead covers?\b|\bgrip\b|\bputting (mat|green|cup)|\bmat\b|\bshaft only|\bcover\b")
item('golf glove', 'golf glove', 'sports', r"\bgloves?\b", r"\bgoalkeeper|\bkeeper\b|\bwinter\b|\bboxing|\bwork gloves?|\bdriving gloves?|\bgardening|\bnitrile")
item('golf bag', 'golf bag', 'sports', r"\bgolf bag|\bstand bag|\bcart bag|\bcarry bag|\bstaff bag|\btour bag|\bbags?\b|\bsunday bag", r"\bbag tag\b|\btravel cover\b(?!.*bag)|\bshoe bag|\bball bag|\bvaluables pouch|\bbag (rain hood|strap|cooler|towel)|\brain hood|\bcooler\b|\bbag stand\b")
item('Puma golf polo', 'polo shirt', 'clothing', r"\bpolos?\b", r"\bpolo (boots?|shoes?)", brand='puma')
item('soccer ball', 'soccer ball', 'sports', r"\bballs?\b|\bfootballs?\b", r"\bball (pump|bag|net|holder|cleat|marker)|\bpump\b|\bbag\b|\bnet\b|\bcleats?\b|\bshoes?\b|\bsocks?\b|\bjersey|\bshin|\bgloves?|\bgolf balls?|\bbasketball|\bvolleyball|\btennis|\bbaseball|\bdodgeball")
item('soccer jersey', 'jersey', 'sports', r"\bjerseys?\b|\bshirts?\b|\bkits?\b|\btops?\b|\btees?\b|\bhome\b.*\b(shirt|jersey)|\baway\b.*\b(shirt|jersey)", r"\bshorts?\b(?!.*jersey)|\bsocks?\b|\bcleats?\b|\bshoes?\b|\bball\b|\bshin|\bgloves?|\bbag\b|\bjacket\b|\bpants\b|\bscarf|\bhat\b|\bcap\b|\bjersey (frame|display|case|hanger)|\bframe\b")
item('shin guards', 'shin guards', 'sports', r"\bshin ?guards?\b|\bshin ?pads?\b|\bshinguards?\b|\bguard (stays?|sleeves?)", r"\bsocks?\b(?!.*shin)|\bcleats?\b")
item('goalkeeper gloves', 'goalkeeper gloves', 'sports', r"\bgloves?\b", r"\bgolf\b|\bwinter\b|\bboxing|\bwork gloves?|\bdriving gloves?|\bgardening|\bnitrile|\bglove (wash|glue|spray|bag)")
item('yoga mat', 'yoga mat', 'sports', r"\byoga mats?\b|\bexercise mats?\b|\bfitness mats?\b|\bmats?\b", r"\bmat (strap|bag|cleaner|towel)|\bstrap\b|\bbag\b(?!.*mat)|\bbath mat|\bfloor mat\b(?!.*yoga)|\bcar mat|\bdoor ?mat|\bplace ?mat|\bmouse ?mat|\bputting mat|\bhitting mat|\bcutting mat|\bprinter\b|\bbuild plate|\bmagnetic\b")
item('rooftop tent', 'tent', 'outdoors', r"\btents?\b|\brooftop\b|\broof top\b|\bawning\b", r"\btent (stake|pole|peg|footprint|light)s?|\bstakes?\b|\bpoles?\b(?!.*tent)|\bfootprint|\btarp\b(?!.*tent)")
item('trail running shoes', 'running shoes', 'shoes', r"\b(shoes?|sneakers?|trainers)\b", SHOE_BAD)

# ---- K. baby ----
item('baby bottle', 'baby bottle', 'baby', r"\bbottles?\b", r"\bbottle (brush|warmer|dryer|drying rack|sterilizer|maker|washer|nipple|holder|bag|cooler|teat)s?|\bbrush\b|\bwarmer|\bsteriliz|\bdrying rack|\bnipples? only|\bformula\b(?! bottle)|\bdispenser|\bwater bottle|\bwine|\bperfume|\bspray bottle|\bshampoo|\blotion|\bkettle|\bmaker\b")
item('breast pump', 'breast pump', 'baby', r"\bbreast ?pumps?\b|\bwearable pump|\bpump\b", r"\bflange|\bvalves?\b|\bmembranes?\b|\btubing|\bparts?\b|\bbottles? only|\bbra\b(?!.*pump)|\bbag\b|\bshield\b|\breplacement|\bmilk storage bags?|\bduckbill|\bconnector|\bcushion|\binserts?\b|\bcharger|\bcable")
item('car seat', 'car seat', 'baby', r"\bcar ?seats?\b|\binfant seat|\bconvertible seat|\bbooster\b|\ball[- ]in[- ]one\b.*\bseat", r"\bcar seat (cover|canopy|mirror|protector|base|insert|strap|cushion|toy|organizer|bag)|\bcanopy|\bmirror\b|\bprotector|\bbase\b(?!.*seat with)|\bcover\b|\binsert\b|\bstrap\b|\btoy\b|\bseat belt|\bseat cushion|\bbike seat|\btoilet seat|\bpotty")
item('baby carrier', 'baby carrier', 'baby', r"\bcarriers?\b|\bwraps?\b|\bslings?\b|\bbaby ?wear|\bhip seat|\bfree[- ]to[- ]grow|\bexplore\b", r"\bdrool pads?|\bteething pads?|\bstrap covers?|\bhood\b|\bcover\b|\bstorage pouch|\binsert\b|\bwaist extender|\bextension belt|\bcarrier (bib|cover|pad|bag)|\bpet carrier|\bcat carrier|\bdog carrier|\bbike carrier|\bluggage")
item('formula maker', 'formula maker', 'baby', r"\bformula (pro|maker|machine|dispenser)|\bbaby brezza\b|\bbottle maker|\bformula\b.*\bmaker", r"\bfilter\b|\bfunnel|\bparts?\b|\bcleaning|\btablets?\b|\breplacement|\bcontainer\b(?!.*maker)")
item('nasal aspirator', 'nasal aspirator', 'baby', r"\bnasal\b|\bsnot ?sucker|\bnosefrida|\bnose ?frida|\baspirator|\bnose cleaner", r"\bfilters? only|\bhygiene filters?|\breplacement filters?|\bspray\b|\bsaline\b|\bwipes\b")
item('baby monitor', 'baby monitor', 'baby', r"\bbaby monitors?\b|\bmonitors?\b|\bvideo monitor|\bcamera\b", r"\bmonitor (mount|stand|shelf|holder)|\bmount\b|\bshelf\b|\bholder\b|\bstand\b|\bwall plate|\bcable\b|\bcord cover|\bcomputer monitor|\bheart rate|\bblood pressure")
item('crib sheet', 'crib sheet', 'baby', r"\bcrib sheets?\b|\bfitted (crib )?sheets?\b|\bsheets?\b|\bmattress cover", r"\bcrib\b(?!.*sheet)|\bmattress\b(?!.*(sheet|cover))|\bbumper|\bskirt\b|\bblanket|\bswaddle|\bbassinet\b(?!.*sheet)|\bchanging pad\b(?!.*cover)|\bpack n play\b(?!.*sheet)|\bbed sheets? set\b|\bking\b|\bqueen\b|\btwin\b(?!.*crib)|\bfull size")
item('sleep sack', 'sleep sack', 'baby', r"\bsleep ?sacks?\b|\bsleepsacks?\b|\bwearable blankets?\b|\bsleep (bag|suit|sack)|\bsleeping bag|\bswaddle", r"\bsock\b|\bshoes?|\bmattress|\bbassinet\b(?!.*sack)|\bpajama set|\bcrib\b(?!.*sack)")
item('swaddle', 'swaddle', 'baby', r"\bswaddles?\b|\bswaddling|\bswaddle blanket|\bwrap\b|\bmuslin\b", r"\bsock\b|\bshoes?|\bbib\b|\bhat\b(?!.*swaddle)|\bset\b(?!.*swaddle)")
item('baby blanket', 'blanket', 'baby', r"\bblankets?\b|\bthrows?\b|\bquilts?\b|\bswaddles?\b|\blovey|\bsecurity blanket", r"\bsleep ?sack\b|\bwearable blanket|\bblanket (clip|holder|ladder|basket)|\bmat\b|\bbib\b|\bbath\b")
item('burp cloth', 'burp cloth', 'baby', r"\bburp (cloths?|bibs?|rags?|pads?)|\bburpie|\bburp", r"\bbib set\b(?!.*burp)|\bswaddle\b(?!.*burp)|\bblanket\b(?!.*burp)")
item('diaper bag', 'diaper bag', 'baby', r"\bdiaper (bags?|backpacks?|totes?)|\bchanging bag|\bnappy bag|\bdiaper\b.*\bbag", r"\bdiaper (pail|cream|rash|genie|caddy)|\bpail\b|\brefill\b|\bcream\b|\bwipes?\b|\bchanging pad\b(?!.*bag)|\bstroller (hook|clip)|\binsert\b|\borganizer\b(?!.*bag)")
item('toddler pajamas', 'pajamas', 'clothing', r"\bpajamas?\b|\bpyjamas?\b|\bpj'?s?\b|\bsleep|\bzippy|\bfootie|\btwo[- ]piece|\bbamboo|\bsleeper|\bjammies", r"\bwomen|\bmen'?s\b|\badult\b|\bmaternity|\bmama\b|\bdad\b", 'kids')
item('baby girl dress', 'dress', 'baby', r"\bdress(es)?\b|\bromper\b|\bbubble\b|\bjumper\b", DRESS_BAD + r"|\bwomen|\bladies|\bmaternity|\bmama\b", 'kids')
item('stroller', 'stroller', 'baby', r"\bstrollers?\b|\bpushchairs?\b|\bprams?\b|\btravel system|\bbuggy\b", r"\bstroller (fan|organizer|hook|clip|cover|blanket|bag|caddy|cup holder|toy|insert|liner|light|mirror|board|footmuff|rain cover|net|bumper|handle)|\bfan\b|\borganizer|\bhook\b|\bclip\b|\bcover\b|\bblanket|\bbag\b|\bcaddy|\bcup holder|\btoy\b|\binsert\b|\bliner\b|\bfootmuff|\bnet\b|\bdoll stroller|\bpet stroller|\bdog stroller")

# ---- L. yarn / crafts ----
item('yarn', 'yarn', 'crafts', r"\byarns?\b|\bskeins?\b|\bballs? of yarn|\bcotton\b|\bwool\b|\bacrylic\b|\bchunky\b|\bworsted\b|\bdk\b|\bbulky\b|\bbernat\b|\bcaron\b|\bred heart\b|\blily sugar\b|\bpatons\b", r"\bpattern\b|\bkit\b|\bneedles?\b|\bhooks?\b|\bbook\b|\bswift\b|\bwinder\b|\bbowl\b|\bholder\b|\bshirt|\bsweater\b|\bsocks?\b|\bpants\b|\bdress\b|\bsheets?\b|\btowels?\b|\bswab")
item('knitting needles', 'knitting needles', 'crafts', r"\bneedles?\b|\bknitting needles?|\bcircular needles?|\bdpns?\b|\bdouble pointed", r"\bsewing needles?|\bembroidery|\bfelting|\bneedle ?(point|work|felt)|\byarn\b(?!.*needle)|\bpattern\b|\bthreader|\bsyringe|\btattoo|\bacupuncture|\bgauge\b(?!.*needle)|\bcase\b(?!.*needle)|\bholder\b")
item('crochet hook', 'crochet hook', 'crafts', r"\bcrochet hooks?\b|\bhooks?\b", r"\byarn\b(?!.*hook)|\bpattern\b|\bwall hook|\bcoat hook|\bhanger|\bfishing|\bhook and loop|\bhook up|\bhooked rug")
item('crochet pattern', 'pattern', 'crafts', r"\bpatterns?\b", r"\byarn\b(?!.*pattern)|\bhook\b(?!.*pattern)|\bdress\b|\bshirt|\bpants|\bsocks?\b|\bwallpaper|\bfabric\b(?!.*pattern)")

# ---- M. groceries (catalog has almost no food: index should say nothing honestly; web leg may find live) ----
FOOD_BAD = r"\b(parfum|extrait|sponges?|powder|gel|fluid|rub|gummies|filler|shakers?|dye|tank|top|dryer|tree|formula|blotting|paper|setting|superfood|wrinkle|curl|hold|after sun|dog|cat|pet|breed|tube feeding|thistle|glass|bath|frother|capsules?|softgels?|tablets?|supplement|extract|\d+ ?mg|vitamins?|shampoo|conditioner|body|lotion|cream|serum|soap|wash|scrub|mask|lip|balm|perfume|fragrance|eau|spray|candle|mist|oil (for hair|serum)|hair|face|skin|nail|makeup|cosmetic|deodorant|costume|plush|toy|keychain|shirt|tee|socks?|pajamas?|print|poster|charm|necklace|earrings?|ring|pendant|light|lamp|game|dlc|global|steam|xbox|ps[45]|nintendo|switch)\b"
for q, ok in [('milk', r"\bmilk\b"), ('eggs', r"\beggs?\b"), ('bread', r"\bbread\b|\bloaf\b"), ('bananas', r"\bbananas?\b"), ('flour', r"\bflour\b"), ('sugar', r"\bsugar\b"),
              ('ground coffee', r"\bcoffee\b"), ('olive oil', r"\bolive oil\b"), ('rice', r"\brice\b"), ('peanut butter', r"\bpeanut butter\b"), ('dark chocolate', r"\bchocolate\b"),
              ('apples', r"\bapples?\b"), ('breakfast cereal', r"\bcereal\b|\bgranola\b|\boats\b|\bmuesli\b"), ('green tea', r"\bgreen tea\b|\btea\b"), ('honey', r"\bhoney\b")]:
    item(q, q, 'grocery', ok, FOOD_BAD + r"|\bapple (watch|iphone|ipad|airpods|macbook|pencil|tv)\b|\bmilk (frother|bottle|storage|bag)|\begg (cooker|timer|chair)|\bbread (maker|machine|box|knife)|\brice cooker|\bcoffee (maker|machine|grinder|table|mug|filter|pods? holder)|\btea (kettle|pot|cup|infuser|light|towel|set)|\btea ?light|\bhoney ?(dipper|comb jar|pot)|\bhoneycomb (shade|pattern)", group='grocery')

# ---- N. recipes / projects ----
recipe('make pancakes', ['flour', 'eggs', 'milk', 'baking powder', 'sugar', 'butter'])
recipe('chocolate chip cookies', ['flour', 'butter', 'sugar', 'eggs', 'chocolate chips', 'baking soda'])
recipe('lasagna', ['lasagna noodles', 'ricotta', 'mozzarella', 'tomato sauce', 'ground beef'])
recipe('guacamole', ['avocados', 'lime', 'onion', 'cilantro', 'salt'])
recipe('make a birthday cake', ['flour', 'sugar', 'eggs', 'butter', 'baking powder', 'frosting'])
recipe("i'm making chicken soup", ['chicken', 'carrots', 'celery', 'onion', 'broth', 'noodles'])

# ---- O. broad ----
broad('shoes', 'shoes', SHOE_OK)
broad('clothes', 'clothing', r"\b(shirt|top|tee|dress|pants|jeans|skirt|sweater|hoodie|jacket|coat|leggings|shorts|romper|jumpsuit|blouse|cardigan|bodysuit|pajamas?|sleeper)\b")
broad('furniture', 'furniture', r"\b(sofa|couch|chair|table|desk|bed|dresser|nightstand|cabinet|bookcase|shelf|stool|ottoman|bench|console|credenza|sideboard|loveseat|recliner)\b")
broad('makeup', 'beauty', r"\b(lipstick|mascara|foundation|eyeliner|eyeshadow|eye shadow|blush|bronzer|concealer|powder|primer|lip|brow|palette|highlighter|makeup|cosmetic)\b")
broad('jewelry', 'jewelry', r"\b(ring|necklace|earrings?|bracelet|pendant|anklet|bangle|chain|brooch|studs?)\b")
broad('toys', 'toys', r"\b(toy|doll|diecast|model|figure|plush|puzzle|game|blocks|playset|car|truck|1:\d+)\b")
broad('lights', 'lighting', r"\b(light|lamp|chandelier|sconce|pendant|fan|lantern|fixture|bulb|vanity)\b")
broad('a gift for my mom', 'gift', None)
broad('electronics', 'electronics', r"\b(tv|laptop|headphones?|earbuds|speaker|charger|cable|monitor|tablet|phone|camera|projector|router|keyboard|mouse|power bank|printer|hub|adapter)\b")
broad('perfume', 'fragrance', r"\b(perfume|parfum|eau de|edp|edt|fragrance|cologne|spray)\b")

# ---- P. sets vs pieces / Q. accessories (more) ----
item('knife', 'knife', 'kitchen', r"\bknife\b|\bknives\b|\bcleaver|\bsantoku|\bparing|\bchef'?s", SETW + r"|\bknife (block|sharpener|holder|guard|sheath|roll|bag)|\bsharpener|\bblock\b|\bstand\b|\bmagnetic strip|\bfork\b|\bspoon\b|\bcutlery set|\bflatware|\bpalette knife", group='setpiece')
item('knife set', 'knife set', 'kitchen', r"\bknife (set|block set)|\bknives\b.*\bset|\bset\b.*\bknives|\bcutlery set|\bknife block", r"\bsteak knife set\b(?=.*fork)|\bflatware", set_=True, group='setpiece')
item('golf club set', 'golf club set', 'sports', r"\bset\b|\bpackage\b|\bcomplete\b|\biron set|\b\d+[- ]?(pc|piece)", r"\bheadcover set|\bgrip set|\bball set|\btee set|\btowel set|\bheadcovers?\b", set_=True, group='setpiece')
item('skincare set', 'skincare set', 'beauty', r"\bset\b|\bkit\b|\bcollection\b|\bregimen|\bsystem\b|\btrio\b|\bduo\b|\bbundle\b|\bgift box", r"\bbrush set|\bmakeup brush|\bnail|\bsheet set|\bbed", set_=True, group='setpiece')
item('perfume gift set', 'perfume set', 'fragrance', r"\bset\b|\bgift\b|\bkit\b|\bcoffret|\bcollection|\b\d+[- ]?(pc|piece)|\bduo\b|\btrio\b", r"\bcandle\b(?!.*set)", set_=True, group='setpiece')
item('earrings set', 'earrings set', 'jewelry', r"\bset\b|\bpack\b|\bpairs\b|\b\d+[- ]?(pairs|pcs|pc)", r"\bnecklace\b(?!.*earring)", set_=True, group='setpiece')
item('shirt', 'shirt', 'clothing', r"\bshirts?\b|\btees?\b|\bt-shirts?\b|\bblouse|\btop\b|\bpolo\b|\bbutton[- ]?(down|up)|\btunic|\bjersey|\bhenley|\btank\b", SETW + r"|\bsuit\b|\bset\b|\bshirt dress\b|\bdress\b|\bshirt (stays|extender|collar stays)|\bt-shirt bra|\bundershirt bra", group='setpiece')
item('pillowcase', 'pillowcase', 'home', r"\bpillow ?cases?\b|\bpillow ?covers?\b|\bpillow ?shams?\b|\bshams?\b|\bcushion covers?\b", r"\bpillow\b(?!.*(case|cover|sham))|\bsheet set\b|\bduvet\b|\bcomforter\b|\bset\b(?!.*pillow ?case)", group='setpiece')
item('queen sheet set', 'sheet set', 'home', r"\bsheets?\b|\bsheet set|\bbedding set|\bfitted sheet|\bflat sheet", r"\bcrib\b|\btwin\b(?! xl)|\bking\b(?!.*queen)|\bpillow ?case\b(?!.*sheet)|\bbaking sheet|\bcookie sheet|\bdryer sheet|\bsheet mask|\bsheet music|\bspreadsheet", set_=True, group='size')
item('king size comforter', 'comforter', 'home', r"\bcomforters?\b|\bduvets?\b|\bquilts?\b|\bcoverlet|\bbedspread|\bduvet insert", r"\bcomforter cover\b(?!.*set)|\bduvet cover\b(?!.*comforter)|\bclips?\b|\bqueen\b(?!.*king)|\btwin\b|\bcrib\b|\btoddler\b", group='size')
item('camera lens', 'camera lens', 'electronics', r"\blens(es)?\b|\bmm\b.*\bf/?\d|\bprime\b|\bzoom\b", r"\blens (cap|hood|cloth|cleaner|filter|pen|adapter|mount|case|pouch|bag)|\bcap\b|\bhood\b|\bcloth\b|\bcleaner|\bfilter\b|\badapter\b|\bcase\b|\bcontact lens|\bsunglasses|\bglasses|\breading|\bphone lens\b(?!.*camera)|\blens replacement for (glasses|sunglasses)", group='accessory')
item('TV wall mount', 'tv mount', 'electronics', r"\bmounts?\b|\bbrackets?\b|\bwall mount|\barticulating|\btilting|\bfull[- ]motion", r"\btv\b(?!.*(mount|bracket))|\bspeaker mount|\bphone mount|\bcar mount|\bcamera mount|\bbike mount|\bmonitor mount\b(?!.*tv)|\bprojector mount\b(?!.*tv)", group='accessory')
item('laptop bag', 'laptop bag', 'bags', r"\blaptop (bags?|backpacks?|sleeves?|cases?|briefcases?|totes?|messenger)|\bbags?\b|\bbackpacks?\b|\bsleeves?\b|\bbriefcases?\b|\bmessenger", r"\blaptop\b(?!.*(bag|backpack|sleeve|case|briefcase|tote|messenger))|\bstand\b|\bcooling pad|\bskin\b|\bcharger|\bdocking", group='accessory')
item('headphone case', 'headphone case', 'electronics', r"\bcases?\b|\bpouch\b|\bbags?\b|\bhard shell|\bcarrying case|\bstorage", r"\bhead ?phones?\b(?!.*(case|pouch|bag|shell|storage))|\bear ?buds?\b(?!.*(case|pouch|bag))", group='accessory')
item('phone', 'phone', 'electronics', r"\b(phones?|iphone|smartphone|galaxy s\d+|galaxy a\d+|pixel \d+|moto g|unlocked|cell ?phone)\b", r"\bcase\b|\bcover\b|\bscreen protector|\bcharger|\bcable\b|\bmount\b|\bholder\b|\bstand\b|\bgrip\b|\bring\b|\bstrap\b|\blanyard|\bwallet\b|\bpouch\b|\bsleeve\b|\bskin\b|\bglass\b|\bfilm\b|\blens\b|\bheadphones?\b|\bearbuds?\b|\bearphones?\b|\bspeakerphone|\bphone (case|holder|mount|stand|charger)|\bgimbal|\btripod|\bselfie|\bpower bank|\bbattery\b|\badapter|\bdock\b|\bstylus|\bwatch\b|\btablet|\bipad\b|\blaptop|\bmagsafe\b(?!.*phone)|\bcharging", group='accessory')

# ---- R. sizes / colors / S. gender & kids (extra) ----
item('navy blue polo shirt', 'polo shirt', 'clothing', r"\bpolos?\b", r"\bpolo (boots?|shoes?)|\bdress\b|\bsweater\b", group='size')
item('XL t-shirt', 't-shirt', 'clothing', r"\b(t-shirts?|tees?|t shirts?|tshirts?|tops?)\b", r"\bdress\b|\bset\b", group='size')
item('plus size 2x top', 'top', 'clothing', r"\b(tops?|tee|t-shirt|tank|cami|blouse|shirt|tunic|bodysuit|sweater)\b", r"\bset\b|\bskirt\b|\bpants\b|\bdress\b|\bshorts\b", group='size')
item('65 inch 4K TV', 'tv', 'electronics', r"\b(tvs?|television|smart tv|oled|qled|led tv|4k uhd|uhd tv|roku tv|google tv|fire tv)\b", r"\btv (stand|mount|bracket|console|cabinet|antenna|remote|box|stick|cover|unit|lift)\b|\bmount\b|\bbracket|\bremote\b|\bstand\b|\bcover\b|\bscreen protector|\bsoundbar", group='size')
item('size 7 girls sneakers', 'sneakers', 'shoes', r"\b(sneakers?|trainers|tennis shoes?|athletic shoes?|running shoes?|slip[- ]on|shoes)\b", SHOE_BAD, 'kids', group='size')
item("boys sneakers", 'sneakers', 'shoes', r"\b(sneakers?|trainers|tennis shoes?|athletic shoes?|running shoes?|shoes)\b", SHOE_BAD, 'kids', group='gender')
item("women's perfume", 'perfume', 'fragrance', r"\b(perfume|parfum|eau de|edp|edt|fragrance|body mist|spray)\b", SETW + r"|\blotion|\bshower gel|\bdeodorant|\bcandle|\bdiffuser", 'women', group='gender')
item("men's shoes size 11", 'shoes', 'shoes', SHOE_OK, SHOE_BAD, 'men', group='size')
item("women's black flats", 'flats', 'shoes', r"\bflats?\b|\bballet\b|\bballerina|\bloafers?\b|\bmary janes?|\bslip[- ]ons?\b|\bmules?\b", SHOE_BAD + r"|\bflat (iron|screen|sheet|brush|washer)|\bflatware|\bflat[- ]?pack", 'women', group='gender')
item('green dress size small', 'dress', 'clothing', r"\bdress(es)?\b", DRESS_BAD, group='size')
item("men's hoodie", 'hoodie', 'clothing', r"\bhood(ie|ies|ed)\b|\bsweatshirt", r"\bset\b|\bdress\b", 'men', group='gender')
item("men's jacket", 'jacket', 'clothing', r"\b(jackets?|coats?|blazers?|bombers?|parkas?|puffers?|vests?|windbreakers?|shackets?|anorak)\b", r"\bset\b|\bdress\b|\bsuit\b", 'men', group='gender')
item("men's pajamas", 'pajamas', 'clothing', r"\bpajamas?\b|\bpyjamas?\b|\bpj'?s?\b|\bsleepwear|\blounge|\bsleep (set|shirt|pants|shorts)|\brobe\b", None, 'men', group='gender')
item("women's robe", 'robe', 'clothing', r"\brobes?\b|\bbathrobe|\bkimono\b|\bdressing gown|\bhousecoat", r"\brobe hook\b|\bset\b(?!.*robe)", 'women', group='gender')
item('girls leggings', 'leggings', 'clothing', r"\bleggings?\b|\bjeggings?\b|\btights?\b", r"\bset\b|\bsocks?\b", 'kids', group='gender')
item("women's winter boots size 9", 'boots', 'shoes', r"\bboots?\b|\bbooties\b", SHOE_BAD + r"|\bboot ?(cuffs?|socks?|tray|cut)\b|\bbootcut", 'women', group='size')
item('gray sweatpants', 'sweatpants', 'clothing', r"\bsweat ?pants\b|\bjoggers?\b|\btrack ?pants|\blounge pants|\bpants\b", r"\bset\b|\bsweatshirt\b(?!.*pants)|\bhoodie\b(?!.*pants)", group='size')
item('silver hoop earrings', 'earrings', 'jewelry', r"\bhoops?\b|\bearrings?\b|\bhuggies?\b", r"\bnecklace\b(?!.*earring)|\bring\b(?!.*earring)|\bset\b|\bbracelet\b(?!.*earring)|\bhula hoop|\bbasketball hoop|\bembroidery hoop", group='size')
item('blue towels', 'towel', 'home', r"\btowels?\b", r"\btowel (bar|rack|ring|hook|warmer|holder|stand)|\bbar\b|\brack\b|\bring\b|\bhook\b|\bwarmer\b|\bholder\b|\bpaper towel|\bgolf towel|\bset\b(?!.*towel)", group='size')

if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', '..', 'tests', 'search-300.json')
    for i, c in enumerate(C):
        c['id'] = 'S%03d' % (i + 1)
    json.dump({'version': 1, 'made': '2026-12-23', 'note': 'AIN Shop search scoreboard. Hand-written judge regexes, independent of the label dictionary.', 'cases': C}, open(out, 'w'), indent=1)
    from collections import Counter
    print(len(C), 'cases', dict(Counter(c['kind'] for c in C)), dict(Counter(c['group'] for c in C)))
