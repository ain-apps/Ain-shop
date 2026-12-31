// AIN Shop shared product-type dictionary + labeller (Dec 23, 2026).
// ONE list of product types, each with its department (searchrouter.js
// department ids), an optional parent type, and the customer words for it
// (tie = necktie, couch = sofa, trainers = sneakers ...). The same module
// labels a product title (offline labelling of the catalogue, and web
// titles at search time) and reads a spoken request, so the shopper's words
// and the stored labels always mean the same thing. Pure functions, no I/O.
//
// Line format:  type | dept | parent | flags | word, word, ...
//   flags: set (the type IS a set), acc (an accessory/part of another thing),
//          alt (test 142: a substitute / other FORM of its parent — plant milk, milk powder:
//          a bare request for the parent means the plain parent, never this),
//          men / women / kids (gender hint of the type itself)
//   words: phrases (plural forms are handled by the stemmer); '=word' means
//          that exact token only (no stemming); the type name is always a word.
// Lines with type '-' are BLOCKERS: phrases that contain a type word but are
// not that type ("tie dye", "short sleeve", "boot cut"); they are consumed
// and never become a type.

const TABLE = `
# ---------- blockers (not a type) ----------
-|||| tie dye, tie dyed, tie front, tie waist, tie back, tie up, tie side, tie strap, tie neck, tie shoulder, self tie, side tie, front tie, back tie, waist tie, bow tie front, tie belt detail
-|||| short sleeve, long sleeve, cap sleeve, boot cut, bootcut, boot leg, crew neck, v neck, mock neck, turtle neck collar, sock bun, dress code, dress up, shirt collar, knit cap toe, cap toe, toe cap
-|||| lamp post, light weight, lightweight, light blue, light pink, light gray, light grey, light green, light brown, light purple, light yellow, light beige, light wash
-|||| table top, tabletop, top coat, base coat, top handle, top zip, top grain, tank top style, sheet mask style, pant suit set style, golf ball marker style
-|||| gift card holder, game day, game room, ball gown sleeve, dog days, pet hair, hair tie, hair ties, zip tie, zip ties, cable tie, cable ties, tie down, tie downs, tie bar, tie clip, tie pin, tie tack, tie rack
# ---------- clothing ----------
tie|clothing||men| tie, necktie, neck tie, cravat, skinny tie, silk tie, knit tie, =ties
bow tie|clothing|tie|men| bow tie, bowtie, pre tied bow tie
tie clip|clothing||acc,men| tie clip, tie bar, tie pin, tie tack
cufflinks|jewelry||acc,men| cufflink, cuff link, cufflinks set
pocket square|clothing||acc,men| pocket square, handkerchief, hanky
suit|clothing||men| suit, tuxedo, tux, blazer and pants set, two piece suit, three piece suit, 2 piece suit, 3 piece suit, suit set, pant suit, pantsuit
blazer|clothing|jacket|| blazer, sport coat, sports coat, suit jacket, dinner jacket
dress|clothing||women| dress, gown, maxi dress, midi dress, mini dress, sundress, sun dress, slip dress, wrap dress, shirt dress, shirtdress, bodycon dress, cocktail dress, evening gown, ball gown, prom dress, party dress, sweater dress, tank dress, skater dress, babydoll dress, qipao, cheongsam, kaftan, caftan, abaya
wedding dress|clothing|dress|women| wedding dress, bridal gown, wedding gown
top|clothing||| top, tops, crop top, tank top, tank, cami, camisole, tube top, halter top, bustier, corset top, bodysuit, tunic, peplum top, blouse, shell top, crop tee
t-shirt|clothing|top|| t shirt, tshirt, tee, tee shirt, graphic tee, crew tee, v neck tee, ringer tee, baby tee
shirt|clothing|top|| shirt, button down, button up, button down shirt, dress shirt, oxford shirt, flannel shirt, flannel, henley, camp shirt, overshirt
polo shirt|clothing|top|| polo, polo shirt, golf shirt, polo tee
jersey|sports|top|| jersey, soccer jersey, football shirt, team jersey, replica jersey
sweater|clothing||| sweater, pullover, jumper, cardigan, turtleneck, crewneck sweater, v neck sweater, knit sweater, sweater vest, shrug, bolero, poncho
cardigan|clothing|sweater|| cardigan, cardi
sweatshirt|clothing||| sweatshirt, hoodie, hoody, hooded sweatshirt, zip hoodie, zip up hoodie, crewneck sweatshirt, half zip, quarter zip, 1:4 zip, 1:2 zip, fleece pullover
jacket|clothing||| jacket, bomber, bomber jacket, denim jacket, jean jacket, leather jacket, moto jacket, biker jacket, windbreaker, anorak, shacket, track jacket, puffer jacket, down jacket, rain jacket, softshell, fleece jacket, varsity jacket, quilted jacket, shell jacket, utility jacket, field jacket, trucker jacket
coat|clothing|jacket|| coat, overcoat, trench coat, trench, parka, peacoat, pea coat, puffer coat, winter coat, raincoat, rain coat, duster, topcoat, car coat, wool coat, fur coat, shearling coat, cape
vest|clothing||| vest, gilet, puffer vest, waistcoat, quilted vest, fleece vest
jeans|clothing|pants|| jeans, =jean, denim jeans, skinny jeans, mom jeans, boyfriend jeans, straight jeans, flare jeans, wide leg jeans, jeggings, jegging
pants|clothing||| pants, =pant, trousers, trouser, slacks, chinos, khakis, cargo pants, cargos, wide leg pants, palazzo pants, dress pants, flare pants, culottes, capris, capri pants
leggings|clothing|pants|| leggings, legging, yoga pants, tights, footless tights, biker leggings
sweatpants|clothing|pants|| sweatpants, sweat pants, joggers, jogger, track pants, lounge pants, jogger pants
shorts|clothing||| =shorts, short pants, bermuda shorts, denim shorts, bike shorts, biker shorts, cargo shorts, board shorts, boardshorts, running shorts, sweat shorts, athletic shorts, golf shorts
skirt|clothing||women| skirt, mini skirt, midi skirt, maxi skirt, pencil skirt, pleated skirt, skort, tennis skirt, golf skirt, tutu
jumpsuit|clothing||| jumpsuit, romper, playsuit, overalls, overall, dungarees, catsuit, unitard, coverall
swimsuit|clothing||| swimsuit, swim suit, bathing suit, one piece swimsuit, swimwear, monokini, tankini, swim dress, rash guard, rashguard, swim trunks, swim shorts, boardshort
bikini|clothing|swimsuit|women| bikini, bikini set, two piece swimsuit, 2 piece swimsuit
bikini top|clothing|swimsuit|women| bikini top, swim top, bandeau top
bikini bottom|clothing|swimsuit|women| bikini bottom, bikini bottoms, swim bottom, swim bottoms, swim brief
cover up|clothing||women| cover up, coverup, beach cover up, sarong, pareo
bra|clothing||women| bra, bralette, sports bra, push up bra, bandeau bra, strapless bra, nursing bra, maternity bra, t shirt bra, wireless bra, underwire bra
underwear|clothing||| underwear, panties, panty, briefs, brief, boxers, boxer, boxer briefs, thong, bikini brief, hipster, boyshort, trunks, undershirt, shapewear, slip, lingerie, teddy, garter, bodystocking, chemise
socks|clothing||| sock, socks, crew socks, ankle socks, no show socks, dress socks, athletic socks, compression socks, knee socks, knee high socks, thigh highs, over the knee socks, grip socks, slipper socks, sock pack
pajamas|clothing||| pajamas, pajama, pyjamas, pyjama, pj, pjs, sleepwear, nightgown, nightie, nightshirt, sleep shirt, sleep set, lounge set, loungewear, pajama set, pj set, pajama pants, sleep pants, footie pajamas, footed pajamas, zippy, zippies, sleeper, sleepers, onesie pajamas, jammies
robe|clothing||| robe, bathrobe, bath robe, kimono robe, dressing gown, housecoat, spa robe
bodysuit (baby)|baby||kids| onesie, onesies, baby bodysuit, infant bodysuit, creeper, romper baby, footie, footed romper, coverall baby, layette
costume|party||| costume, costumes, halloween costume, cosplay, fancy dress, dress up costume, mascot costume, costume kit, inflatable costume
hat|clothing||acc| hat, cap, baseball cap, snapback, trucker hat, trucker cap, dad hat, bucket hat, fedora, sun hat, straw hat, visor, beret, cowboy hat, panama hat, boater, cloche, newsboy cap, flat cap, golf hat, golf cap
beanie|clothing|hat|acc| beanie, knit hat, knit cap, winter hat, skull cap, toque, pom pom hat, balaclava, ski mask
gloves|clothing||acc| gloves, glove, mittens, mitten, winter gloves, leather gloves, driving gloves, touchscreen gloves, fingerless gloves, arm warmers
scarf|clothing||acc| scarf, scarves, shawl, wrap scarf, stole, pashmina, bandana, neckerchief, snood, infinity scarf, neck gaiter, twilly, carre
belt|clothing||acc| belt, belts, leather belt, dress belt, reversible belt, chain belt, waist belt, western belt, belt strap
suspenders|clothing||acc,men| suspenders, braces suspenders
wallet|clothing||acc| wallet, billfold, card holder, cardholder, card case, money clip, coin purse, coin pouch, passport holder, passport cover, key holder, key pouch, card wallet, zip wallet, long wallet
sunglasses|clothing||acc| sunglasses, sunglass, aviators, aviator sunglasses, wayfarer, sunnies, polarized sunglasses
eyeglasses|health||acc| eyeglasses, glasses frames, optical frames, eyeglass frames, reading glasses, readers, blue light glasses, spectacles, eyewear
umbrella|clothing||acc| umbrella, parasol, golf umbrella
hair accessory|beauty||acc| hair clip, claw clip, hair claw, scrunchie, scrunchies, headband, hair band, hair bow, barrette, hair pin, bobby pin, hair tie, hair ties, hair elastic, hair comb accessory, tiara, hair accessory, hair accessories
apron|kitchen||acc| apron, kitchen apron, bib apron
uniform|clothing||| scrubs, scrub top, scrub pants, uniform, lab coat, chef coat
# ---------- shoes (clothing dept, kept separate in label 'shoes') ----------
shoes|clothing||| shoe, shoes, footwear
sneakers|clothing|shoes|| sneaker, sneakers, trainer, trainers, tennis shoe, tennis shoes, athletic shoe, athletic shoes, gym shoes, running shoe, running shoes, walking shoes, walking shoe, basketball shoes, court shoes, skate shoes, high top sneakers, low top sneakers, slip on sneakers, kicks
running shoes|clothing|sneakers|| running shoe, running shoes, trail running shoes, road running shoes, runner shoes, jogging shoes
boots|clothing|shoes|| boot, boots, bootie, booties, ankle boots, chelsea boots, combat boots, knee high boots, over the knee boots, riding boots, lace up boots, winter boots, snow boots, work boots, hiking boots, duck boots, moto boots, platform boots, thigh high boots, rain boots, rubber boots, wellington boots, wellies
western boots|clothing|boots|| cowboy boots, cowboy boot, western boots, western boot, cowgirl boots, cowgirl boot, roper boots, roper
heels|clothing|shoes|women| heels, heel, high heels, pumps, pump shoes, stilettos, stiletto, kitten heels, block heels, slingbacks, slingback, platform heels, wedges, wedge heels, wedge sandals, mary janes heels, d orsay
sandals|clothing|shoes|| sandal, sandals, slides, slide sandals, flip flops, flip flop, thong sandals, gladiator sandals, espadrilles, espadrille, platform sandals, sport sandals, strappy sandals, jelly sandals, slingback sandals
flats|clothing|shoes|women| flats, ballet flats, ballerina flats, pointed flats, mary janes, mary jane, mules, mule, slip on flats
loafers|clothing|shoes|| loafer, loafers, penny loafers, driving moccasins, drivers moccasins, moccasins, moccasin, boat shoes, boat shoe, slip ons, slip on shoes, smoking slippers
dress shoes|clothing|shoes|men| dress shoes, dress shoe, oxfords, oxford shoes, oxford shoe, derby shoes, derby, derbies, brogues, brogue, wingtips, wingtip, monk strap, monk straps, cap toe oxfords, formal shoes
slippers|clothing|shoes|| slipper, slippers, house shoes, house slippers, scuffs, slipper boots
clogs|clothing|shoes|| clog, clogs, garden clogs, nursing clogs
cleats|sports|shoes|| cleats, cleat, soccer cleats, football boots, soccer boots, firm ground boots, turf shoes, indoor soccer shoes, futsal shoes, football cleats, baseball cleats, studs boots
golf shoes|sports|shoes|| golf shoes, golf shoe, spikeless golf shoes, golf spikes
water shoes|sports|shoes|| water shoes, aqua shoes, swim shoes, reef shoes
shoe accessory|clothing||acc| shoe laces, shoelaces, laces, insoles, insole, shoe inserts, shoe horn, shoe tree, shoe trees, shoe cleaner, shoe polish, shoe bag, shoe charms, heel grips, shoe stretcher, boot shaper, boot cuffs, shoe care kit
# ---------- bags ----------
handbag|clothing||| handbag, handbags, purse, shoulder bag, crossbody, crossbody bag, cross body bag, satchel, hobo bag, hobo, bucket bag, clutch, evening bag, top handle bag, flap bag, saddle bag, baguette bag, camera bag, sling bag, messenger bag, bowling bag, pouchette, pochette, wristlet, minaudiere, mini bag, woc, wallet on chain, belt bag, fanny pack, bum bag, waist bag
tote|clothing|handbag|| tote, tote bag, shopper bag, shopping tote, beach bag, canvas tote, market tote
backpack|clothing||| backpack, rucksack, daypack, bookbag, book bag, knapsack, school bag, hiking backpack, laptop backpack, mini backpack
duffel bag|clothing||| duffel, duffle, duffel bag, duffle bag, weekender, weekend bag, gym bag, travel bag, holdall, keepall, garment bag
luggage|clothing||| luggage, suitcase, carry on, carry on luggage, checked luggage, spinner luggage, hardside luggage, trolley case, luggage set
briefcase|clothing||| briefcase, laptop bag, laptop case, laptop sleeve, document bag, portfolio bag, attache
cosmetic bag|beauty||acc| cosmetic bag, makeup bag, toiletry bag, wash bag, dopp kit, vanity case, travel pouch, makeup pouch, cosmetic pouch, train case
diaper bag|baby||| diaper bag, diaper backpack, changing bag, nappy bag, diaper tote
bag accessory|clothing||acc| bag strap, purse strap, bag charm, bag organizer, purse organizer, bag insert, dust bag, luggage tag, luggage strap, bag hanger
# ---------- jewelry & watches ----------
ring|jewelry||| ring, rings, band ring, engagement ring, wedding ring, wedding band, eternity band, eternity ring, promise ring, cocktail ring, signet ring, solitaire ring, stackable ring, statement ring, midi ring, toe ring, men's ring, pinky ring, bridal set ring
necklace|jewelry||| necklace, necklaces, pendant necklace, pendant, chain necklace, choker, locket, lariat, collar necklace, statement necklace, pearl necklace, tennis necklace, name necklace, chain
earrings|jewelry||| earring, earrings, stud earrings, studs, hoop earrings, hoops, huggies, huggie earrings, drop earrings, dangle earrings, ear cuff, ear cuffs, ear climbers, ear jacket, chandelier earrings, threader earrings
bracelet|jewelry||| bracelet, bracelets, bangle, bangles, cuff bracelet, tennis bracelet, charm bracelet, chain bracelet, beaded bracelet, link bracelet, anklet, anklets, ankle bracelet
brooch|jewelry||| brooch, brooches, lapel pin, pin brooch
charm|jewelry||acc| charm, charms, bead charm, pendant charm
jewelry set|jewelry||set| jewelry set, jewellery set, bridal jewelry set, necklace and earring set, earring and necklace set
body jewelry|jewelry||| nose ring, nose stud, belly ring, belly button ring, navel ring, septum ring, tongue ring, lip ring, body jewelry, cartilage earring, helix earring
watch|jewelry||| watch, watches, wristwatch, wrist watch, chronograph, automatic watch, dive watch, diver watch, dress watch, quartz watch, mechanical watch, field watch, pilot watch, gmt watch, submariner, datejust, daytona, seamaster, speedmaster, royal oak, nautilus, santos, tank watch, pocket watch
smartwatch|electronics|watch|| smartwatch, smart watch, smartwatches, fitness tracker, activity tracker, apple watch, galaxy watch, fitbit, gps watch, kids smartwatch
watch band|jewelry||acc| watch band, watch strap, watchband, watch bracelet, apple watch band, nato strap, replacement band, watch link
watch accessory|jewelry||acc| watch box, watch winder, watch case, watch roll, watch stand, watch tool, watch repair kit, watch display case
watch subscription|jewelry||| watch subscription, watch gang box, mystery watch box
jewelry box|jewelry||acc| jewelry box, jewelry organizer, jewelry case, ring box, jewelry tray, jewelry stand, jewelry holder, ring holder
# ---------- beauty ----------
lipstick|beauty||| lipstick, lip stick, lip color, lip colour, matte lipstick, liquid lipstick, lip crayon, lip lacquer, lip tint, lip stain, lip potion, lip velvet, lip mousse
lip gloss|beauty|lipstick|| lip gloss, lipgloss, gloss, lip oil, lip plumper, lip shine
lip liner|beauty||| lip liner, lip pencil, lipliner
lip balm|beauty||| lip balm, chapstick, lip butter, lip mask, lip treatment, lip scrub, lip salve, lip conditioner
mascara|beauty||| mascara, lash mascara, waterproof mascara, lash primer, tubing mascara
eyeliner|beauty||| eyeliner, eye liner, kohl, kajal, liquid liner, gel liner, eye pencil, eyeliner pencil
eyeshadow|beauty||| eyeshadow, eye shadow, eyeshadow palette, eye shadow palette, eye palette, shadow stick, eye shadow stick, glitter eyeshadow
brow|beauty||| brow pencil, eyebrow pencil, brow gel, eyebrow gel, brow pomade, brow powder, brow kit, eyebrow, brow, brow wax, brow serum
foundation|beauty||| foundation, liquid foundation, powder foundation, stick foundation, cushion foundation, bb cream, cc cream, skin tint, tinted moisturizer, cushion compact
concealer|beauty||| concealer, color corrector, colour corrector, under eye concealer
face powder|beauty||| face powder, setting powder, pressed powder, loose powder, translucent powder, compact powder, finishing powder
blush|beauty||| blush, blusher, cheek tint, cheek color, rouge
bronzer|beauty||| bronzer, contour, contour stick, contour palette
highlighter|beauty||| highlighter, illuminator, strobe cream, shimmer powder, glow drops
primer|beauty||| primer, face primer, makeup primer, pore primer, eye primer
setting spray|beauty||| setting spray, makeup setting spray, fixing spray, finishing spray
makeup palette|beauty||set| makeup palette, face palette, makeup kit, makeup set, cosmetics set, cosmetic set
false eyelashes|beauty||| false eyelashes, false lashes, eyelashes, lashes, mink lashes, strip lashes, lash extensions, individual lashes, cluster lashes, magnetic lashes
lash serum|beauty||| lash serum, eyelash serum, lash growth serum, brow and lash serum
makeup brush|beauty||acc| makeup brush, makeup brushes, foundation brush, powder brush, blush brush, eyeshadow brush, kabuki brush, contour brush, brush set makeup, beauty blender, makeup sponge, sponge applicator, powder puff
makeup remover|beauty||| makeup remover, micellar water, cleansing balm, cleansing oil, remover wipes, eye makeup remover, makeup wipes
nail polish|beauty||| nail polish, nail lacquer, nail color, nail colour, nail enamel, gel polish, gel nail polish, nail paint, top coat, base coat, nail varnish
nail care|beauty||| nail file, nail clipper, nail clippers, cuticle oil, cuticle pusher, nail buffer, nail kit, manicure set, pedicure set, nail art, press on nails, press-on nails, fake nails, nail tips, nail stickers, nail glue, nail lamp, nail drill, nail dryer, acrylic powder
cleanser|beauty||| cleanser, face wash, facial cleanser, foaming cleanser, cleansing foam, cleansing gel, facial wash, face soap, cleansing milk, cleansing oil, cleansing balm, milk cleanser, toning milk, makeup remover milk
toner|beauty||| toner, facial toner, essence toner, face mist, facial mist, astringent, toning lotion
serum|beauty||| serum, face serum, facial serum, ampoule, booster, essence, vitamin c serum, retinol serum, hyaluronic serum, niacinamide serum, peptide serum, face oil, facial oil
moisturizer|beauty||| moisturizer, moisturiser, face cream, facial cream, day cream, night cream, gel cream, face moisturizer, facial moisturizer, hydrating cream, face lotion, facial lotion, sleeping mask, water cream
eye cream|beauty||| eye cream, eye gel, eye serum, under eye cream, eye patches, under eye patches, eye mask gel
face mask|beauty||| face mask, facial mask, sheet mask, clay mask, mud mask, peel off mask, overnight mask, peel, exfoliator, face scrub, facial scrub, exfoliant, peeling gel
sunscreen|beauty||| sunscreen, sun screen, sunblock, sun block, spf, sun cream, sun lotion, sunscreen stick, mineral sunscreen, sun spray
self tanner|beauty||| self tanner, self tan, tanning lotion, tanning mousse, bronzing lotion, tanning drops, tanning oil, after sun
acne treatment|beauty||| acne treatment, acne cream, acne gel, spot treatment, pimple patch, pimple patches, acne patch, blemish treatment, benzoyl peroxide, salicylic acid treatment
skincare set|beauty||set| skincare set, skin care set, skincare kit, skin care kit, regimen kit, facial kit, skincare gift set, skincare trio, skincare duo
body lotion|beauty||| body lotion, body cream, body butter, body milk, hand cream, hand lotion, foot cream, body moisturizer, body oil, lotion, cream body, massage oil, body balm
body wash|beauty||| body wash, shower gel, bath gel, shower cream, shower oil, bar soap, soap, hand soap, hand wash, liquid soap, soap bar, body bar
body scrub|beauty||| body scrub, sugar scrub, salt scrub, coffee scrub, body polish, exfoliating scrub
bath|beauty||| bath bomb, bath salts, bath soak, bubble bath, bath oil, bath milk, bath fizzer, epsom salt
deodorant|beauty||| deodorant, antiperspirant, deodorant stick, roll on deodorant, body spray deodorant
perfume|beauty||| perfume, parfum, eau de parfum, eau de toilette, eau de cologne, edp, edt, fragrance, cologne, perfume oil, attar, extrait de parfum, extrait, elixir, body mist, body spray, fragrance mist, hair mist, perfume spray, toilette, parfum spray
perfume set|beauty|perfume|set| perfume set, fragrance set, perfume gift set, fragrance gift set, cologne set, coffret, perfume sampler, discovery set, travel spray set, mini perfume set
aftershave|beauty||men| aftershave, after shave, after shave balm, after shave lotion, aftershave balm
shaving|beauty||| shaving cream, shave cream, shaving gel, shaving foam, razor, razors, razor blades, shaving brush, safety razor, electric shaver, shaver, beard trimmer, trimmer, beard oil, beard balm, beard wash, pre shave oil
shampoo|beauty||| shampoo, dry shampoo, clarifying shampoo, purple shampoo, anti dandruff shampoo, shampoo bar
conditioner|beauty||| conditioner, hair conditioner, leave in conditioner, leave-in conditioner, deep conditioner, co wash, cowash
shampoo set|beauty|shampoo|set| shampoo and conditioner, shampoo conditioner set, hair care set, shampoo and conditioner set, shampoo & conditioner, haircare set
hair treatment|beauty||| hair mask, hair treatment, hair oil, hair serum, scalp treatment, scalp serum, hair growth serum, hair repair, leave in treatment, keratin treatment, protein treatment hair, hair tonic, scalp scrub, hair ampoule
hair styling|beauty||| hair spray, hairspray, hair gel, hair wax, pomade, hair pomade, mousse, hair mousse, styling cream, curl cream, texturizing spray, sea salt spray, heat protectant, edge control, hair paste, hair clay
hair color|beauty||| hair color, hair colour, hair dye, permanent hair color, semi permanent color, root touch up, bleach, hair bleach, toner hair, color depositing, henna
hair tool|beauty||| hair dryer, blow dryer, hairdryer, flat iron, hair straightener, straightener, curling iron, curling wand, hot brush, hot air brush, hair curler, hot rollers, crimper, hair styler, airwrap, straightening brush, wand curler
hair brush|beauty||acc| hair brush, hairbrush, comb, detangling brush, paddle brush, round brush, wide tooth comb, boar bristle brush, detangler brush
wig|beauty||| wig, wigs, lace front wig, lace wig, full lace wig, frontal wig, closure wig, bob wig, human hair wig, synthetic wig, headband wig, glueless wig, u part wig, v part wig, wig unit, lace frontal wig, hd lace wig, costume wig
hair extensions|beauty||| hair extensions, hair extension, bundles, hair bundles, weave, hair weave, clip ins, clip in extensions, tape ins, tape in extensions, ponytail extension, hair piece, hairpiece, topper, lace closure, lace frontal, closure, frontal, braiding hair, crochet hair, wefts, bundle deal, bundles with closure, bundles with frontal
wig accessory|beauty||acc| wig cap, wig glue, wig stand, wig grip, lace glue, lace tint, wig head, mannequin head, wig adhesive, wig band, melt band, lace melting spray
face paint|beauty||| face paint, body paint, face and body paint, grease paint, costume makeup, special effects makeup, sfx makeup, fake blood, theatrical makeup, clown makeup
oral care|health||| toothpaste, tooth gel, tooth paste, toothbrush, electric toothbrush, mouthwash, mouth wash, dental floss, floss, water flosser, teeth whitening, whitening strips, tongue scraper, denture
beauty device|beauty||| facial cleansing brush, face roller, gua sha, jade roller, led face mask, microcurrent device, facial steamer, dermaplaner, epilator, ipl hair removal, hair removal device, facial massager, derma roller
# ---------- health ----------
vitamin|health||| vitamin, vitamins, multivitamin, multi vitamin, vitamin d, vitamin d3, vitamin c, vitamin b12, vitamin b, b complex, vitamin e, vitamin k, vitamin a, prenatal vitamin, prenatal, gummy vitamins, biotin, folic acid
supplement|health||| supplement, supplements, dietary supplement, capsules, softgels, tablets supplement, herbal supplement, extract capsules, magnesium, zinc, iron supplement, calcium, omega 3, fish oil, krill oil, collagen, collagen powder, turmeric, curcumin, ashwagandha, elderberry, melatonin, coq10, glucosamine, probiotic, probiotics, prebiotic, digestive enzymes, fiber supplement, apple cider vinegar gummies, electrolytes, creatine, bcaa, pre workout, preworkout, l-glutamine, ginseng, maca, spirulina, chlorella, moringa, mushroom extract, lions mane, reishi, nac, quercetin, berberine, ksm 66, saw palmetto, milk thistle, cranberry pills, lutein, resveratrol, dhea, amino acids, l-theanine, 5-htp, gaba, valerian, echinacea
protein powder|health|supplement|| protein powder, whey protein, whey, plant protein, vegan protein, casein, protein shake, mass gainer, protein isolate, pea protein
protein bar|food||| protein bar, protein bars, energy bar, granola bar, nutrition bar, meal replacement bar
first aid|health||| bandage, bandages, band aid, first aid kit, gauze, antiseptic, wound care, wound dressing, foam dressing, silicone dressing, gauze dressing, adhesive dressing, silicone foam dressing, thermometer, heating pad, ice pack, cold pack, pain relief cream, pain relief patch, knee brace, ankle brace, wrist brace, back brace, compression sleeve, posture corrector, pill organizer, pill box, blood pressure monitor, pulse oximeter, nebulizer
medicine|health||| pain reliever, ibuprofen, acetaminophen, allergy relief, antihistamine, cough syrup, cold medicine, antacid, laxative, eye drops, nasal spray, saline spray, sleep aid, motion sickness, hydrocortisone, antifungal cream
sexual wellness|health||| condoms, lubricant, lube, personal lubricant, pregnancy test, ovulation test, feminine wash, tampons, pads, menstrual cup, period underwear, panty liners
tea (herbal)|food||| herbal tea, tea bags, green tea, black tea, chamomile tea, peppermint tea, oolong tea, matcha, rooibos, loose leaf tea, tea, chai, detox tea
essential oil|health||| essential oil, essential oils, aromatherapy oil, diffuser oil, fragrance oil, carrier oil, roll on oil
# ---------- food ----------
food|food||| food, snack, snacks, grocery, groceries
milk|food||| milk, whole milk, lactose free milk
# test 140 (rule a): the same words, now as CHILD kinds of milk, so a bare "milk" means drinking milk first (like tie -> bow tie)
plant milk|food|milk|alt| oat milk, almond milk, soy milk, coconut milk
milk powder|food|milk|alt| powdered milk, evaporated milk, condensed milk, dry milk, milk powder
eggs|food||| eggs, egg, dozen eggs, free range eggs
bread|food||| bread, loaf, sourdough, baguette, bagels, bagel, buns, rolls bread, tortillas, pita, english muffins
fruit|food||| banana, bananas, apple, apples, orange, oranges, grapes, strawberries, blueberries, avocado, avocados, lemon, lemons, lime, limes, mango, pineapple, watermelon, peaches, pears, cherries, raspberries, fruit, fresh fruit, dried fruit, raisins, dates
vegetables|food||| vegetables, vegetable, carrots, carrot, onion, onions, potatoes, potato, tomatoes, tomato, lettuce, spinach, broccoli, celery, garlic, cucumber, peppers, bell pepper, cilantro, kale, mushrooms, zucchini, corn, peas, green beans
meat|food||| chicken, chicken breast, beef, ground beef, steak, pork, bacon, sausage, turkey, ham, lamb, salmon, tuna, shrimp, fish, deli meat, hot dogs
dairy|food||| cheese, butter, yogurt, yoghurt, cream cheese, sour cream, heavy cream, ricotta, mozzarella, cheddar, parmesan, cottage cheese, whipped cream
baking|food||| flour, sugar, brown sugar, powdered sugar, baking soda, baking powder, yeast, vanilla extract, cocoa powder, chocolate chips, cake mix, frosting, icing, sprinkles, cornstarch, baking chocolate, food coloring
pantry|food||| rice, pasta, noodles, spaghetti, lasagna noodles, cereal, oats, oatmeal, granola, peanut butter, jam, jelly, honey, syrup, maple syrup, olive oil, cooking oil, vegetable oil, vinegar, salt, pepper, spices, spice, sauce, tomato sauce, pasta sauce, ketchup, mustard, mayonnaise, soup, broth, stock cube, beans, canned beans, canned tomatoes, lentils, chickpeas, nuts, almonds, cashews, walnuts, peanuts, seeds, chia seeds, flaxseed, quinoa, couscous, crackers, chips, popcorn, pretzels, cookies, candy, chocolate, dark chocolate, gum, salsa, hummus, dressing, soy sauce
coffee|food||| coffee, ground coffee, coffee beans, whole bean coffee, instant coffee, espresso, coffee pods, k cups, cold brew, decaf
drinks|food||| water, sparkling water, juice, soda, soft drink, energy drink, sports drink, kombucha, lemonade, coconut water, drink mix
baby food|baby||kids| baby food, baby formula, infant formula, formula, baby cereal, baby snacks, puree pouches, toddler formula
pet food|pets||| dog food, cat food, pet food, dog treats, cat treats, puppy food, kitten food, bird seed, fish food
# ---------- home / furniture ----------
sofa|home||| sofa, sofas, couch, couches, sectional, sectional sofa, sleeper sofa, sofa bed, futon, chesterfield, settee, chaise sofa, modular sofa, reclining sofa
loveseat|home|sofa|| loveseat, love seat, loveseats, reclining loveseat
chair|home||| chair, chairs, accent chair, armchair, arm chair, side chair, dining chair, club chair, wingback chair, slipper chair, lounge chair, swivel chair, rocking chair, rocker, chaise, chaise lounge, barrel chair, parsons chair, kitchen chair, folding chair, papasan
recliner|home|chair|| recliner, recliners, reclining chair, lift chair, power lift chair, power recliner, rocker recliner, glider recliner
office chair|office|chair|| office chair, desk chair, gaming chair, task chair, executive chair, ergonomic chair, computer chair
stool|home||| stool, stools, bar stool, barstool, counter stool, counter height stool, backless stool, swivel stool, step stool, vanity stool, saddle stool
bench|home||| bench, benches, entryway bench, storage bench, dining bench, bed bench, piano bench, garden bench, outdoor bench
ottoman|home||| ottoman, ottomans, pouf, pouffe, footstool, foot stool, footrest, hassock, storage ottoman
table|home||| table, tables
coffee table|home|table|| coffee table, coffee tables, cocktail table, cocktail tables, center table, lift top coffee table
side table|home|table|| side table, end table, accent table, end tables, side tables, accent tables, nesting tables, nesting table, pedestal table, c table, drink table, chairside table, martini table, lamp table, end or side table
console table|home|table|| console table, console, sofa table, entryway table, hall table, foyer table, console tables
dining table|home|table|| dining table, dining tables, kitchen table, dinette, breakfast table, pub table, bistro table, counter height table, gathering table, dining room table, dining set table
desk|office||| desk, desks, writing desk, computer desk, standing desk, sit stand desk, office desk, executive desk, secretary desk, vanity desk, gaming desk, l shaped desk
nightstand|home|side table|| nightstand, nightstands, night stand, bedside table, night table, bedside cabinet, bedside chest
dresser|home||| dresser, dressers, chest of drawers, chest, drawer chest, bureau, tallboy, lingerie chest, highboy, lowboy, double dresser, media chest
cabinet|home||| cabinet, cabinets, accent cabinet, storage cabinet, curio cabinet, display cabinet, buffet, sideboard, credenza, hutch, china cabinet, bar cabinet, wine cabinet, armoire, wardrobe, bath cabinet, linen cabinet, medicine cabinet, filing cabinet, file cabinet
tv stand|home|cabinet|| tv stand, tv console, tv cabinet, media console, media cabinet, entertainment center, media stand, entertainment console, media center, tv unit
bookcase|home||| bookcase, bookcases, bookshelf, bookshelves, book shelf, etagere, shelving unit, ladder shelf, display shelf, cube organizer, cube storage
shelf|home||| shelf, shelves, wall shelf, floating shelf, floating shelves, wall shelves, corner shelf
bed|home||| bed, beds, bed frame, platform bed, panel bed, sleigh bed, canopy bed, poster bed, upholstered bed, storage bed, daybed, day bed, bunk bed, loft bed, trundle bed, murphy bed, headboard, footboard
mattress|home||| mattress, mattresses, memory foam mattress, hybrid mattress, mattress topper, crib mattress, mattress pad
mirror|home||| mirror, mirrors, wall mirror, floor mirror, vanity mirror, bathroom mirror, full length mirror, round mirror, decorative mirror, leaner mirror, mantel mirror, makeup mirror, lighted mirror
rug|home||| rug, rugs, area rug, runner rug, runner, carpet, doormat, door mat, bath mat, bath rug, outdoor rug, washable rug, shag rug
curtains|home||| curtain, curtains, drapes, drapery, curtain panel, window panel, sheer curtains, blackout curtains, valance, curtain rod, blinds, window blinds, roller shade, window shade, roman shade, shutters, roller shades, window shades, roman shades, zebra shades, zebra shade, cellular shades, cellular shade, blackout shades, cordless shades, light filtering shades, blinds and shades
bedding|home||| bedding, comforter, comforters, duvet, duvet cover, quilt, quilts, coverlet, bedspread, bed skirt, sheet set, sheets, bed sheets, fitted sheet, flat sheet, pillowcase, pillow case, pillowcases, pillow sham, sham, shams, bedding set, comforter set, duvet insert
pillow|home||| pillow, pillows, pillow kit, pillow kits, throw pillow, decorative pillow, bed pillow, body pillow, lumbar pillow, cushion, cushions, floor cushion, seat cushion, pillow insert, accent pillow, outdoor pillow
blanket|home||| blanket, blankets, throw, throw blanket, fleece blanket, weighted blanket, electric blanket, heated blanket, knit throw, afghan
towel|home||| towel, towels, bath towel, hand towel, washcloth, beach towel, bath sheet, towel set, kitchen towel, tea towel, dish towel
wall art|home||| wall art, canvas art, framed art, art print, painting, poster, wall decor, wall sculpture, metal wall art, tapestry, wall hanging, photo frame, picture frame, frame
decor|home||| vase, vases, decorative bowl, sculpture, figurine, statue, decorative object, bookends, candle holder, candlestick, lantern decor, decorative tray, planter, planters, pot plant, artificial plant, faux plant, artificial flowers, faux flowers, wreath, centerpiece, terrarium, decorative box, globe decor
candle|home||| candle, candles, scented candle, pillar candle, taper candle, tealight, tea light, votive, candle set, wax melts, reed diffuser, diffuser, room spray, air freshener, incense
clock|home||| clock, clocks, wall clock, mantel clock, alarm clock, desk clock, grandfather clock, table clock
storage|home||| storage basket, basket, baskets, storage bin, bin, bins, storage box, storage boxes, organizer, closet organizer, drawer organizer, hamper, laundry basket, laundry hamper, shoe rack, coat rack, hat rack, hall tree, coat hooks, hooks rack, wall hook, hanger, hangers, umbrella stand, magazine rack
kitchen tool|kitchen||| spatula, whisk, ladle, tongs, peeler, grater, colander, strainer, cutting board, chopping board, rolling pin, measuring cups, measuring spoons, mixing bowl, can opener, kitchen utensils, utensil set, garlic press, salad spinner, kitchen scale, timer kitchen, thermometer kitchen, mandoline
knife|kitchen||| knife, knives, chef knife, chef's knife, paring knife, santoku, bread knife, carving knife, utility knife kitchen, steak knife, cleaver, boning knife, pocket knife
knife set|kitchen|knife|set| knife set, knife block set, cutlery set, knife block, steak knife set, knives set
cookware|kitchen||| pan, pans, frying pan, skillet, saucepan, sauce pan, pot, pots, stock pot, dutch oven, wok, griddle, grill pan, roasting pan, cookware, cookware set, pots and pans, casserole dish, baking dish, sheet pan, baking sheet, cake pan, muffin pan, loaf pan, bakeware, pie dish, ramekin
dinnerware|kitchen||| plate, plates, dinner plate, bowl, bowls, dinnerware, dinnerware set, dish set, mug, mugs, cup, cups, drinking glass, glass cup, glass cups, drinking glasses, wine glass, wine glasses, tumbler, tumblers, pitcher, carafe, teapot, tea pot, serving bowl, platter, serving tray, flatware, silverware, cutlery, fork, forks, spoon, spoons, chopsticks, napkin, napkins, placemat, placemats, table runner, tablecloth, coaster, coasters
water bottle|kitchen||| water bottle, water bottles, insulated bottle, tumbler cup, travel mug, thermos, shaker bottle, sports bottle, hydro flask
food storage|kitchen||| food storage container, food container, lunch box, bento box, meal prep containers, storage jar, canister, mason jar, zip bags, freezer bags, cling wrap, foil, aluminum foil, parchment paper
small appliance|appliances||| blender, mixer, stand mixer, hand mixer, food processor, juicer, toaster, toaster oven, slow cooker, crock pot, pressure cooker, instant pot, rice cooker, waffle maker, sandwich maker, electric grill, griddle electric, deep fryer, bread maker, ice cream maker, yogurt maker, popcorn maker, food dehydrator, sous vide, egg cooker, milk frother, soda maker, chopper
air fryer|appliances|small appliance|| air fryer, air fryers, air fryer oven
coffee maker|appliances|small appliance|| coffee maker, coffee machine, espresso machine, espresso maker, coffee brewer, drip coffee maker, single serve coffee maker, keurig, nespresso, french press, pour over, coffee grinder, moka pot, cold brew maker
kettle|appliances|small appliance|| kettle, electric kettle, tea kettle, water boiler, gooseneck kettle
microwave|appliances||| microwave, microwaves, microwave oven, over the range microwave, countertop microwave, built in microwave, microwave drawer
refrigerator|appliances||| refrigerator, refrigerators, fridge, fridges, french door refrigerator, side by side refrigerator, top freezer refrigerator, bottom freezer refrigerator, mini fridge, compact refrigerator, counter depth refrigerator, wine cooler, wine fridge, beverage cooler, beverage center, freezer, chest freezer, upright freezer, ice maker
washer|appliances||| washer, washers, washing machine, washing machines, front load washer, top load washer, washer dryer combo, laundry center, portable washer
dryer|appliances||| dryer, dryers, clothes dryer, electric dryer, gas dryer, front load dryer
dishwasher|appliances||| dishwasher, dishwashers, built in dishwasher, portable dishwasher, countertop dishwasher, dish washer
range|appliances||| range, ranges, stove, stoves, oven, ovens, wall oven, cooktop, cooktops, gas range, electric range, induction range, induction cooktop, range hood, hood vent, vent hood, double oven, slide in range, freestanding range
vacuum|appliances||| vacuum, vacuums, vacuum cleaner, stick vacuum, cordless vacuum, upright vacuum, canister vacuum, handheld vacuum, wet dry vacuum, shop vac, carpet cleaner, steam mop, floor cleaner, wet dry vac
robot vacuum|appliances|vacuum|| robot vacuum, robotic vacuum, robot vacuum cleaner, robot mop, robovac, robot vacuum and mop, robotic mop
air purifier|appliances||| air purifier, air purifiers, humidifier, humidifiers, dehumidifier, dehumidifiers, air cleaner, hepa purifier, diffuser humidifier
fan|appliances||| fan, fans, tower fan, desk fan, pedestal fan, box fan, floor fan, table fan, bladeless fan, wall fan, exhaust fan, bathroom fan, window fan, misting fan, neck fan, handheld fan
heater|appliances||| heater, space heater, heaters, electric heater, oil heater, radiator heater, ceramic heater, fireplace heater, electric fireplace, patio heater, infrared heater
air conditioner|appliances||| air conditioner, air conditioners, portable air conditioner, window air conditioner, ac unit, mini split, evaporative cooler, swamp cooler
iron|appliances||| clothes iron, steam iron, iron, garment steamer, clothes steamer, steamer
sewing machine|appliances||| sewing machine, serger, embroidery machine, overlock machine
appliance part|appliances||acc| water filter, refrigerator filter, filter, filters, replacement filter, hepa filter, vacuum bags, vacuum filter, dryer vent, washer hose, stacking kit, pedestal washer, ice maker kit, range hood filter, microwave trim kit, trim kit, refrigerator shelf, door gasket, burner grate, drip pans, replacement part
cleaning|cleaning||| cleaner, all purpose cleaner, detergent, laundry detergent, dish soap, dishwasher pods, fabric softener, dryer sheets, bleach cleaner, disinfectant, wipes, cleaning wipes, paper towels, toilet paper, trash bags, garbage bags, sponge, sponges, scrub brush, mop, broom, dustpan, duster, glass cleaner, stain remover, odor eliminator, toilet cleaner, toilet brush, rubber gloves, cleaning cloth, microfiber cloth
trash can|home||| trash can, garbage can, waste basket, wastebasket, recycling bin, kitchen trash can, step can, diaper pail
# ---------- lighting (home dept) ----------
light fixture|home||| light, lights, lighting, light fixture, fixture, fixtures, lamp, lamps, ceiling light, ceiling lights, wall light, wall lights, ceiling fixture, wall fixture, linear ceiling light
chandelier|home|light fixture|| chandelier, chandeliers, crystal chandelier, candle chandelier, linear chandelier, mini chandelier, island chandelier, foyer chandelier, sputnik chandelier, drum chandelier, globe chandelier, tiered chandelier, wagon wheel chandelier
pendant light|home|light fixture|| pendant light, pendant, pendants, pendant ceiling light, pendant ceiling lights, linear pendant ceiling light, mini pendant, pendant lamp, hanging light, hanging lamp, island light, island pendant, multi light pendant, drum pendant, lantern pendant, globe pendant, linear pendant, kitchen island light, foyer pendant, cord pendant
flush mount|home|light fixture|| flush mount, flush mounts, flushmount, semi flush mount, semi flush, close to ceiling, ceiling lamp, flush mount light, semi flush mount light, ceiling mount
wall sconce|home|light fixture|| sconce, sconces, wall sconce, wall sconces, wall lamp, swing arm sconce, picture light, wall washer, bath sconce, plug in sconce, wall mount light
vanity light|home|light fixture|| vanity light, vanity lights, bath light, bath lights, bathroom light, bath bar, vanity bar, bath vanity light, vanity wall light, bath vanity wall light, vanity fixture, bath fixture, linear bath light, bathroom vanity light, vanity lighting
floor lamp|home|light fixture|| floor lamp, floor lamps, torchiere, arc lamp, arc floor lamp, tripod floor lamp, standing lamp, reading floor lamp, floor light
table lamp|home|light fixture|| table lamp, table lamps, desk lamp, desk lamps, bedside lamp, accent lamp, buffet lamp, task lamp, bankers lamp, portable lamp, cordless lamp, touch lamp, mini lamp, piano lamp, nightlight, night light, console lamp
outdoor light|home|light fixture|| outdoor wall light, outdoor wall mount, outdoor wall mounts, outdoor wall lantern, outdoor wall sconce, outdoor light, outdoor lights, outdoor lighting, outdoor lantern, outdoor pendant, outdoor hanging light, outdoor ceiling light, outdoor flush mount, post light, post lantern, post lights, outdoor post light, pier mount, pier mount light, landscape light, path light, pathway light, spot light outdoor, flood light, floodlight, deck light, step light, well light, bollard, bollard light, porch light, security light, motion sensor light, solar light, solar lights, barn light, gooseneck light, wall lantern, exterior wall light, column mount
recessed light|home|light fixture|| recessed light, recessed lighting, recessed trim, recessed housing, can light, downlight, downlights, recessed downlight, pot light, slim panel light, wafer light, recessed retrofit
track light|home|light fixture|| track light, track lighting, track head, track kit, rail light, monorail light, track fixture, linear suspension, track pendant
under cabinet light|home|light fixture|| under cabinet light, under cabinet lighting, puck light, puck lights, cabinet light, tape light, led tape, strip light, led strip, light bar, linear light, cove light, display light
string lights|home|light fixture|| string lights, string light, fairy lights, cafe lights, bistro lights, christmas lights, holiday lights, festoon lights, rope light, light string, twinkle lights, icicle lights, net lights
light bulb|home||acc| light bulb, light bulbs, bulb, bulbs, led bulb, led bulbs, lamp bulb, a19 bulb, edison bulb, filament bulb, halogen bulb, br30, par38, par30, par20, mr16, gu10, candelabra bulb, smart bulb, fluorescent tube, led tube, g9 bulb, g4 bulb, e26 bulb, e12 bulb, globe bulb
lamp shade|home||acc| lamp shade, pendant lamp shade, pendant shade, lampshade, lamp shades, shade, drum shade, glass shade, replacement shade, fan light shade, globe shade, light shade, replacement glass, glass globe, shade only
lighting part|home||acc| canopy kit, canopy, ceiling medallion, medallion, downrod, down rod, extension rod, chain, light chain, fixture chain, mounting kit, mounting plate, crossbar, sloped ceiling adapter, sloped ceiling kit, swag kit, cord kit, socket, lamp socket, lamp harp, harp, finial, crystal prism, crystals, crystal strand, bobeche, candle sleeve, candle cover, wire guard, cage, diffuser lens, lens, trim ring, wall plate, junction box, light kit adapter, adapter kit, conversion kit, back plate, backplate, ballast, driver led, transformer, photocell, timer switch
ceiling fan|home|fan|| ceiling fan, ceiling fans, fan with light, ceiling fan with light, outdoor ceiling fan, indoor ceiling fan, hugger fan, flush mount fan, low profile fan, bladeless ceiling fan, fandelier, chandelier fan, damp rated fan, wet rated fan, smart ceiling fan, dc ceiling fan, ac ceiling fan, ceiling fan light, propeller fan
fan light kit|home||acc| fan light kit, light kit, ceiling fan light kit, led light kit, fan light, light kit fan, led kit
fan part|home||acc| fan blade, fan blades, blade set, fan downrod, fan remote, ceiling fan remote, fan control, wall control, fan switch, blade arms, fan canopy, receiver, fan accessory, fan pull chain, pull chain, blade arm, fan mounting kit
switch and dimmer|tools||acc| dimmer, dimmer switch, light switch, wall switch, smart switch, outlet, smart plug, smart outlet, plug in outlet, receptacle, gfci, usb outlet, outlet cover, switch plate, wallplate, timer, motion sensor switch, occupancy sensor, light controller, remote control dimmer
# ---------- plumbing / bath / tools ----------
faucet|tools||| faucet, faucets, tap, taps, kitchen faucet, bathroom faucet, lavatory faucet, sink faucet, pull down faucet, pull out faucet, bar faucet, prep faucet, widespread faucet, centerset faucet, single hole faucet, bridge faucet, wall mount faucet, vessel faucet, bidet faucet, pot filler, tub filler, roman tub faucet, tub faucet, mixer tap, basin tap
shower|tools||| shower head, showerhead, rain shower head, handheld shower, hand shower, shower system, shower set, shower kit, shower trim, shower valve, body spray, shower arm, shower panel, tub and shower trim, shower faucet
sink|tools||| sink, sinks, kitchen sink, bathroom sink, vessel sink, undermount sink, farmhouse sink, apron sink, bar sink, utility sink, pedestal sink, wall mount sink, console sink, drop in sink
toilet|tools||| toilet, toilets, one piece toilet, two piece toilet, toilet seat, bidet, bidet seat, urinal, wall hung toilet, smart toilet, toilet bowl, toilet tank
bathtub|tools||| bathtub, bath tub, tub, soaking tub, freestanding tub, clawfoot tub, alcove tub, whirlpool tub, walk in tub
vanity|home||| bathroom vanity, vanity, vanities, vanity cabinet, vanity set, double vanity, single vanity, floating vanity, vanity top, vanity base
bath accessory|tools||acc| towel bar, towel ring, towel rack, towel hook, robe hook, toilet paper holder, tissue holder, toilet roll holder, grab bar, shower caddy, soap dish, soap dispenser, toothbrush holder, shower curtain, shower rod, shower door, bath accessory set, bathroom accessories, paper holder, tumbler holder, shelf bath, glass shelf, shower shelf
plumbing part|tools||acc| faucet cartridge, cartridge, aerator, escutcheon, deck plate, supply line, drain, pop up drain, p trap, valve, rough in valve, shutoff valve, handle kit, handle, handles, spout, diverter, flange, overflow, strainer basket, faucet handle, repair kit, sprayer, side sprayer, air gap, soap dispenser sink, hot water dispenser, garbage disposal, disposer, water heater, tankless water heater
cabinet hardware|tools||acc| cabinet pull, drawer pull, cabinet knob, drawer knob, knob, knobs, pull, pulls, appliance pull, cup pull, bin pull, edge pull, cabinet handle, finger pull, hinge, hinges, door knob, door lever, door handle, deadbolt, entry set, privacy lever, passage lever, door stop, door hardware, house numbers, mailbox, barn door hardware, sliding door hardware
power tool|tools||| drill, cordless drill, impact driver, hammer drill, circular saw, miter saw, jigsaw, reciprocating saw, table saw, band saw, angle grinder, grinder, sander, orbital sander, router tool, wood router, nail gun, brad nailer, heat gun, oscillating tool, multi tool, rotary tool, dremel, power tool, tool kit, combo kit power tool
hand tool|tools||| hammer, screwdriver, screwdriver set, wrench, wrenches, socket set, pliers, tape measure, level, utility knife, box cutter, saw, hand saw, chisel, clamp, clamps, allen key, hex key, tool set, toolbox, tool box, tool bag, stud finder, flashlight, headlamp, work light, ladder, step ladder, wheelbarrow
hardware|tools||acc| screws, nails, bolts, nuts, washers hardware, anchors, wall anchors, hooks hardware, brackets, bracket, shelf bracket, hinge pin, zip ties, cable ties, duct tape, tape, glue, adhesive, epoxy, caulk, sealant, wd 40, lubricant spray, sandpaper, paint, paint brush, roller paint, primer paint, stain wood, spray paint
smoke detector|home||| smoke detector, smoke alarm, smoke detectors, smoke alarms, fire alarm, smoke and carbon monoxide detector, smoke and co detector, combination smoke co alarm, heat alarm, heat detector
co detector|home||| carbon monoxide detector, carbon monoxide alarm, co detector, co alarm, gas detector, natural gas detector, explosive gas detector
security camera|electronics||| security camera, security cameras, surveillance camera, ip camera, wifi camera, outdoor camera, indoor camera, doorbell camera, video doorbell, smart doorbell, dash cam, dashcam, nanny cam, baby camera, trail camera, cctv camera, ptz camera
smart home|electronics||| smart home hub, smart hub, smart lock, smart thermostat, thermostat, smart sensor, door sensor, motion sensor, water leak sensor, smart button, smart remote, curtain robot, smart curtain, blind motor, smart bot, switchbot, smart speaker, voice assistant, smart display, hub mini
# ---------- garden / outdoor ----------
patio furniture|garden||| patio furniture, patio set, outdoor furniture, patio chair, patio table, outdoor sofa, outdoor sectional, outdoor dining set, adirondack chair, porch swing, hammock, outdoor chaise, patio umbrella, umbrella base, fire pit, fire table, gazebo, pergola, outdoor rocking chair, deck box, outdoor storage
grill|garden||| grill, grills, gas grill, charcoal grill, pellet grill, smoker, bbq grill, barbecue, griddle outdoor, kamado, portable grill, grill cover, grill tools
garden|garden||| garden, indoor garden, smart garden, herb garden, grow kit, grow light, grow lights, seed starter, seeds, plant seeds, soil, potting soil, fertilizer, plant food, garden hose, hose, sprinkler, watering can, pruners, shears, garden tools, rake, shovel, lawn mower, mower, leaf blower, blower, string trimmer, trimmer garden, hedge trimmer, chainsaw, pressure washer, power washer, raised garden bed, planter box, plant pods, seed pods, garden statue, bird feeder, bird bath, bird house, weed killer
pool|garden||| pool, swimming pool, pool float, pool toy, inflatable pool, pool cleaner, pool filter, pool cover, hot tub, spa tub, pool ladder, pool chemicals, chlorine
# ---------- electronics ----------
tv|electronics||| tv, tvs, television, televisions, smart tv, oled tv, qled tv, led tv, 4k tv, uhd tv, 8k tv, roku tv, google tv, fire tv, android tv, crystal uhd, neo qled, the frame tv, outdoor tv, qned tv
tv mount|electronics||acc| tv mount, tv wall mount, tv bracket, wall mount tv, tv stand mount, ceiling tv mount, full motion mount, tilting mount, articulating mount, fixed mount, monitor mount, monitor arm, monitor stand, projector mount, speaker mount
streaming device|electronics||| streaming device, streaming stick, roku, fire tv stick, chromecast, apple tv, media player, android tv box, tv box
remote control|electronics||acc| remote control, remote, remotes, universal remote, replacement remote, tv remote, voice remote
soundbar|electronics||| soundbar, sound bar, soundbars, home theater system, home theater, surround sound system, av receiver, receiver audio, subwoofer, sub woofer, amplifier, amp, turntable, record player, stereo system, bookshelf speakers, tower speakers, floorstanding speaker, center channel speaker, in wall speaker, ceiling speaker, outdoor speaker, karaoke machine
speaker|electronics||| speaker, speakers, bluetooth speaker, portable speaker, wireless speaker, smart speaker, party speaker, boombox, shower speaker, computer speakers
headphones|electronics||| headphones, headphone, headset, headsets, over ear headphones, on ear headphones, noise cancelling headphones, gaming headset, wireless headphones, bluetooth headphones, studio headphones, dj headphones, kids headphones, bone conduction headphones
earbuds|electronics|headphones|| earbuds, earbud, ear buds, earphones, earphone, in ear headphones, wireless earbuds, true wireless earbuds, tws earbuds, airpods, open ear earbuds, sport earbuds, buds
audio accessory|electronics||acc| ear tips, ear pads, earpads, ear cushions, headphone stand, headphone case, earbuds case, airpods case, headphone adapter, audio adapter, headphone amplifier, dac, audio cable, aux cable, splitter
phone|electronics||| phone, phones, smartphone, smartphones, cell phone, cellphone, mobile phone, iphone, android phone, unlocked phone, galaxy phone, pixel phone, flip phone, rugged phone
phone case|electronics||acc| phone case, phone cases, iphone case, case for iphone, galaxy case, pixel case, phone cover, magsafe case, wallet case, folio case, flip case, bumper case, clear case, rugged case, silicone case, leather case phone, case iphone, cell phone case
screen protector|electronics||acc| screen protector, screen protectors, tempered glass, glass screen protector, privacy screen protector, lens protector, camera lens protector, screen film, hydrogel film, glass protector
phone accessory|electronics||acc| phone holder, phone mount, car phone mount, car mount, phone stand, phone grip, popsocket, phone ring holder, phone strap, phone lanyard, selfie stick, phone tripod, gimbal, phone lens, phone wallet, magsafe wallet, phone cooler
charger|electronics||acc| charger, chargers, phone charger, wall charger, usb charger, usb c charger, fast charger, gan charger, charging block, power adapter, wall adapter, car charger, wireless charger, wireless charging pad, charging pad, charging stand, charging station, magsafe charger, magnetic charger, 3 in 1 charger, travel charger, multi port charger, desktop charger, laptop charger, charging dock
cable|electronics||acc| cable, cables, cord, cords, usb cable, usb c cable, charging cable, lightning cable, hdmi cable, displayport cable, ethernet cable, network cable, extension cord, power cord, aux cord, audio cable, data cable, thunderbolt cable, usb c to usb c cable, usb a to usb c, micro usb cable, cat6 cable, cat7 cable, cat8 cable, patch cable, fiber cable, optical cable, coaxial cable, vga cable, dvi cable
adapter|electronics||acc| adapter, adapters, usb hub, usb c hub, hub, docking station, dock, usb adapter, usb c adapter, hdmi adapter, otg adapter, card reader, sd card reader, kvm switch, hdmi switch, hdmi splitter, displayport adapter, ethernet adapter, travel adapter, plug adapter, converter, dongle, multiport adapter, display adapter, usb switch
power bank|electronics||| power bank, power banks, portable charger, battery pack, battery bank, magnetic power bank, magsafe battery pack, external battery, portable power station, power station, solar generator, portable battery
battery|electronics||acc| battery, batteries, aa batteries, aaa batteries, rechargeable batteries, coin battery, 9v battery, lithium battery, replacement battery, laptop battery, battery charger
laptop|electronics||| laptop, laptops, notebook computer, notebook pc, chromebook, macbook, macbook air, macbook pro, ultrabook, gaming laptop, 2 in 1 laptop, thinkpad, laptop computer, business laptop
desktop computer|electronics||| desktop, desktop computer, desktop pc, gaming pc, all in one computer, all in one pc, mini pc, imac, mac mini, mac studio, workstation, tower pc, computer
tablet|electronics||| tablet, tablets, ipad, ipad air, ipad pro, ipad mini, galaxy tab, android tablet, fire tablet, kids tablet, drawing tablet, graphics tablet, e reader, ereader, kindle, surface pro
monitor|electronics||| monitor, monitors, computer monitor, gaming monitor, 4k monitor, curved monitor, portable monitor, ultrawide monitor, display monitor, led monitor, lcd monitor, usb c monitor
keyboard|electronics||| keyboard, keyboards, mechanical keyboard, wireless keyboard, gaming keyboard, bluetooth keyboard, keyboard and mouse, keyboard mouse combo, numeric keypad, keypad
mouse|electronics||| mouse, mice, wireless mouse, gaming mouse, bluetooth mouse, trackball, ergonomic mouse, vertical mouse, trackpad, touchpad
computer accessory|electronics||acc| mouse pad, mousepad, desk mat, keycaps, keycap set, wrist rest, laptop stand, laptop cooling pad, cooling pad, laptop sleeve, keyboard cover, webcam cover, monitor light bar, cable management, cable organizer, usb fan
drive enclosure|electronics|computer accessory|acc| hard drive enclosure, ssd enclosure, drive enclosure, docking station hard drive, hard drive dock, hard drive caddy, drive caddy, hard drive tray, drive tray
webcam|electronics||| webcam, web camera, conference camera, streaming camera, usb camera
printer|electronics||| printer, printers, inkjet printer, laser printer, all in one printer, photo printer, label printer, receipt printer, scanner, document scanner, portable printer, sticker printer, thermal printer
3d printer|electronics|printer|| 3d printer, 3d printers, fdm printer, resin printer, sla printer, 3d printing machine, ender, ender 3, k1, k1 max, k1c, halot, cr 10, cr10, sermoon, laser engraver, laser cutter, engraving machine, 3d scanner, cr scan, falcon laser engraver
3d printer filament|electronics||| filament, filaments, pla filament, petg filament, abs filament, tpu filament, 3d printer filament, pla, petg, tpu, 3d printing resin, 3d printer resin, uv resin, standard resin, abs like resin, silk pla, pla plus, pla+
3d printer part|electronics||acc| nozzle, nozzles, hotend, hot end, extruder, build plate, print bed, pei sheet, spring steel sheet, magnetic bed, glass bed, heat bed, mainboard, motherboard 3d, stepper motor, thermistor, heater cartridge, fep film, resin vat, upgrade kit, spare parts kit, belt kit, enclosure, filament dryer, spool holder, auto leveling sensor, bltouch, cr touch, display screen 3d, fan duct, hotend kit, nozzle kit
storage drive|electronics||| hard drive, external hard drive, hdd, ssd, solid state drive, external ssd, portable ssd, nvme, m.2 ssd, usb flash drive, flash drive, thumb drive, memory card, sd card, micro sd card, microsd, nas, network attached storage, nas storage, private cloud storage
networking|electronics||| router, routers, wifi router, wi fi router, mesh wifi, mesh system, wifi extender, range extender, access point, modem, cable modem, network switch, ethernet switch, powerline adapter, wifi adapter, bluetooth adapter, network card
camera|electronics||| camera, cameras, digital camera, mirrorless camera, dslr, dslr camera, point and shoot camera, instant camera, film camera, action camera, gopro, 360 camera, camcorder, video camera, vlogging camera, drone, drones, fpv drone, camera drone
camera lens|electronics|camera|acc| camera lens, lens camera, zoom lens, prime lens, telephoto lens, wide angle lens, macro lens, portrait lens, mm lens, f1.8 lens, f2.8 lens
camera accessory|electronics||acc| tripod, tripods, camera bag, camera strap, memory card camera, lens cap, lens hood, lens filter, uv filter, nd filter, camera battery, camera charger, ring light, softbox, light stand, studio light, microphone, microphones, lavalier mic, lav mic, wireless microphone, shotgun mic, mic stand, pop filter, gimbal stabilizer
projector|electronics||| projector, projectors, mini projector, portable projector, home theater projector, 4k projector, smart projector, outdoor projector, laser projector, short throw projector, pico projector, movie projector
projector screen|electronics||acc| projector screen, projection screen, pull down screen, motorized screen, portable screen
gaming console|video_games||| console, game console, gaming console, ps5, ps5 console, playstation 5, playstation 5 console, xbox series x, xbox series s, xbox console, nintendo switch console, switch oled, switch lite, steam deck, handheld console, retro console, ps4 console
gaming accessory|video_games||acc| controller, game controller, gamepad, joystick, joy con, dualsense, xbox controller, ps5 controller, switch controller, pro controller, charging dock controller, controller charger, gaming headset stand, racing wheel, steering wheel gaming, arcade stick, vr headset, quest 3, meta quest, controller skin, console skin, console stand, cooling fan console, carrying case switch, switch case, memory card switch, capture card
electronics accessory|||acc| case, cases, cover, covers, sleeve, skin, decal, stand, holder, mount, protector, strap, replacement, kit, accessories
# ---------- video games ----------
video game|video_games||| video game, video games, game, games, pc game, ps5 game, ps4 game, xbox game, switch game, nintendo game, steam key, cd key, game key, digital code, global key, steam global, edition, deluxe edition, gold edition, ultimate edition, complete edition, game of the year edition, goty, remastered, collection game
game rental|video_games||| game rental, rent a game, rental, game fly rental
dlc|video_games||| dlc, downloadable content, expansion pack, expansion, season pass, battle pass, add on, addon, soundtrack dlc, skin pack, costume pack, character pack, map pack, upgrade dlc, booster pack, starter pack, bundle pack dlc, cosmetic pack, weapon pack
game currency|video_games||| points, coins, credits, currency, v bucks, vbucks, robux, cod points, fifa points, fc points, apex coins, minecoins, gems, crystals, gold pack, platinum, top up, topup, in game currency, wallet code, riot points, valorant points, primogems, genesis crystals
gift card|video_games||| gift card, gift cards, giftcard, e gift card, egift, voucher, prepaid card, wallet card, psn card, playstation network card, playstation store gift card, xbox gift card, xbox card, nintendo eshop card, eshop card, steam gift card, steam wallet, steam card, google play gift card, apple gift card, itunes card, game pass, xbox game pass, playstation plus, ps plus, nintendo switch online, ea play, ubisoft plus, membership, subscription card
software|electronics||| software, antivirus, vpn, office 365, microsoft office, windows 11, windows 10, license key, operating system, photo editor, video editor, security software
# ---------- toys ----------
toy|toys||kids| toy, toys, kids toy, playset, play set, play kitchen, pretend play, toy kitchen, activity toy, sensory toy, fidget toy, fidget, squishy, slime, kids craft kit, stacking toy, educational toy, learning toy, musical toy, bath toy, ride on, ride on toy, push toy, pull toy, rocking horse, play tent, sandbox, water table, toy set
doll|toys|toy|kids| doll, dolls, baby doll, fashion doll, barbie, barbie doll, doll set, dollhouse, doll house, doll clothes, doll accessories, american girl, rag doll, reborn doll, dolls playset
action figure|toys|toy|| action figure, action figures, figure, figures, figurine toy, collectible figure, funko pop, funko, statue figure, model kit figure, mini figure, minifigure
plush|toys|toy|kids| plush, plushie, stuffed animal, stuffed animals, teddy bear, plush toy, soft toy, squishmallow, cuddly toy
building toy|toys|toy|| building blocks, blocks, lego, lego set, building set, building kit, magnetic tiles, magna tiles, construction set, bricks set, duplo, k'nex, marble run
model car|toys|toy|| diecast, die cast, diecast car, die cast car, model car, scale model car, diecast model, model truck, diecast truck, model vehicle, 1:18, 1:24, 1:43, 1:64, 1:12, 1:32, 1:50, 1:87, scale model, model airplane, diecast airplane, model plane, model train, model kit, hot wheels, matchbox car, toy car, toy cars, toy truck, rc car, remote control car, rc truck, rc helicopter, rc boat
puzzle|toys|toy|| puzzle, puzzles, jigsaw, jigsaw puzzle, 1000 piece puzzle, 500 piece puzzle, wooden puzzle, 3d puzzle, brain teaser, rubik's cube, rubiks cube, puzzle cube
board game|toys|toy|| board game, board games, card game, card games, party game, strategy game, family game, chess, chess set, checkers, backgammon, dominoes, monopoly, scrabble, uno, trivia game, dice game, tabletop game, playing cards, poker set, mahjong
outdoor toy|toys|toy|kids| swing set, trampoline, slide, playhouse, bubble machine, bubbles, water gun, squirt gun, kite, frisbee, sand toys, scooter, kids scooter, balance bike, tricycle, wagon, nerf, nerf gun, foam blaster
baby toy|baby|toy|kids| rattle, teether, teething toy, baby gym, play gym, activity gym, play mat, activity center, baby walker, jumper baby, bouncer, baby bouncer, baby swing, mobile crib, crib mobile, shape sorter, soft blocks, sensory ball
# ---------- baby ----------
baby bottle|baby||kids| baby bottle, baby bottles, feeding bottle, bottle, bottles, anti colic bottle, glass baby bottle, sippy cup, sippy cups, straw cup, transition cup, trainer cup
bottle accessory|baby||acc,kids| bottle nipple, nipples, bottle brush, bottle warmer, bottle sterilizer, sterilizer, bottle dryer, drying rack, bottle drying rack, formula dispenser, formula pitcher, bottle washer
formula maker|baby||kids| formula maker, formula pro, formula machine, baby brezza, bottle maker, formula pro advanced, formula mixing machine
breast pump|baby||| breast pump, breast pumps, wearable breast pump, electric breast pump, manual breast pump, hands free pump, wearable pump, pump bra, hands free breast pump
nursing|baby||| nursing pillow, nursing cover, breast pads, nursing pads, nipple cream, milk storage bags, breastmilk storage bags, breast milk bags, milk collector, haakaa, nipple shields, breast shell, pumping bra, nursing bra
pacifier|baby||kids| pacifier, pacifiers, soother, binky, dummy, pacifier clip, teether pacifier
car seat|baby||kids| car seat, car seats, infant car seat, convertible car seat, booster seat, booster, all in one car seat, rotating car seat, toddler car seat, car seat base
stroller|baby||kids| stroller, strollers, pram, pushchair, travel system, jogging stroller, double stroller, umbrella stroller, lightweight stroller, buggy, compact stroller
baby carrier|baby||kids| baby carrier, carrier, baby wrap, ring sling, sling carrier, hip seat carrier, baby wearing, soft structured carrier, toddler carrier, front carrier, babywearing
crib|baby||kids| crib, cribs, bassinet, bassinets, cradle, bedside sleeper, co sleeper, pack n play, playard, play yard, travel crib, mini crib, convertible crib, moses basket
crib bedding|baby||kids| crib sheet, crib sheets, fitted crib sheet, bassinet sheet, changing pad cover, crib bumper, crib skirt, crib mattress protector, pack n play sheet, playard sheet, crib bedding set
sleep sack|baby||kids| sleep sack, sleep sacks, sleepsack, wearable blanket, sleep bag baby, sleeping bag baby, transition swaddle, sleep suit, swaddle sack
swaddle|baby||kids| swaddle, swaddles, swaddle blanket, swaddling blanket, muslin swaddle, swaddle wrap, receiving blanket, swaddle me
baby blanket|baby|blanket|kids| baby blanket, baby blankets, lovey, security blanket, toddler blanket, receiving blankets, minky blanket, stroller blanket
burp cloth|baby||kids| burp cloth, burp cloths, burp rag, burp bib, burpie, burp pad
bib|baby||kids| bib, bibs, baby bib, silicone bib, bandana bib, drool bib, smock bib
diapers|baby||kids| diaper, diapers, nappy, nappies, cloth diaper, cloth diapers, swim diaper, training pants, pull ups, diaper cover
baby wipes|baby||kids| baby wipes, wipes baby, water wipes, wipe warmer
diaper care|baby||acc,kids| diaper cream, diaper rash cream, diaper pail, diaper caddy, changing pad, changing table, changing mat, diaper genie, diaper pail refill, wipes dispenser
baby monitor|baby||kids| baby monitor, baby monitors, video baby monitor, audio baby monitor, baby camera monitor, smart baby monitor, breathing monitor, owlet, nanit
baby health|baby||kids| nasal aspirator, snot sucker, nosefrida, nose frida, baby thermometer, baby nail clipper, baby nail file, gripe water, gas relief, windi, baby grooming kit, teething gel, baby medicine dispenser, baby humidifier
baby bath|baby||kids| baby bathtub, baby bath tub, infant tub, bath seat, baby shampoo, baby wash, baby lotion, baby oil, baby hooded towel, hooded towel, baby washcloths, bath kneeler
high chair|baby||kids| high chair, highchair, booster high chair, feeding chair, hook on chair, baby seat, floor seat, bumbo
baby safety|baby||kids| baby gate, safety gate, outlet covers, cabinet locks, corner guards, baby proofing, stair gate
baby clothing|baby||kids| baby clothes, newborn outfit, baby outfit, take home outfit, baby gown, baby hat, newborn hat, baby mittens, baby booties, crib shoes, toddler outfit, baby set, layette set, baby romper, baby dress, baby leggings, baby pants
maternity|clothing||women| maternity dress, maternity leggings, maternity jeans, maternity top, belly band, maternity pillow, pregnancy pillow, postpartum underwear, postpartum, belly wrap, maternity belt, peri bottle, sitz bath, padsicles, postpartum recovery kit
# ---------- sports / outdoors ----------
golf club|sports||| golf club, golf clubs, club, clubs, iron, irons, iron set, wedge, wedges, sand wedge, lob wedge, gap wedge, pitching wedge, hybrid, hybrids, rescue club, fairway wood, fairway woods, wood, woods, utility iron, driving iron, single iron
golf driver|sports|golf club|| driver, drivers, golf driver, driver head
putter|sports|golf club|| putter, putters, blade putter, mallet putter
golf club set|sports|golf club|set| golf club set, golf set, complete golf set, golf package set, package set, iron set golf, complete set, starter set golf, junior golf set
golf ball|sports||| golf ball, golf balls, dozen golf balls, practice golf balls, foam golf balls
golf bag|sports||| golf bag, golf bags, stand bag, cart bag, carry bag golf, staff bag, sunday bag, tour bag, travel cover golf, golf travel bag
golf glove|sports||| golf glove, golf gloves
golf accessory|sports||acc| headcover, headcovers, head cover, head covers, driver headcover, putter cover, iron covers, golf grip, golf grips, grip, grips, golf tees, tees golf, ball marker, divot tool, golf towel, golf umbrella, golf rangefinder, rangefinder, golf gps, golf cart, push cart, golf net, hitting mat, putting mat, putting green, alignment sticks, golf training aid, golf shaft, shaft, ball retriever, golf ball marker
soccer ball|sports||| soccer ball, soccer balls, football soccer, match ball, training ball, futsal ball, size 5 ball, size 4 ball, size 3 ball
soccer gear|sports||| shin guards, shin guard, shin pads, shinguards, goalkeeper gloves, goalie gloves, keeper gloves, soccer socks, captain armband, soccer goal, soccer net, training cones, agility ladder, ball pump, soccer bag, ball bag, referee kit, corner flag
sports ball|sports||| basketball, football, volleyball, baseball, softball, tennis ball, tennis balls, pickleball, pickleballs, rugby ball, dodgeball, kickball
sports equipment|sports||| tennis racket, tennis racquet, pickleball paddle, badminton racket, baseball bat, softball bat, hockey stick, lacrosse stick, baseball glove, baseball mitt, batting gloves, helmet, bike helmet, skateboard, longboard, roller skates, inline skates, ice skates, skis, snowboard, ski boots, ski goggles, swim goggles, goggles, life jacket, paddle board, kayak, surfboard, wetsuit, boxing gloves, punching bag, jump rope, resistance bands, dumbbell, dumbbells, kettlebell, kettlebells, barbell, weight plates, weights, weight bench, pull up bar, foam roller, ab roller, treadmill, exercise bike, stationary bike, rowing machine, elliptical, home gym, yoga block, yoga strap, balance board, massage gun
yoga mat|sports||| yoga mat, yoga mats, exercise mat, fitness mat, workout mat, pilates mat, gym mat, exercise mats
bicycle|sports||| bicycle, bike, bikes, road bike, mountain bike, electric bike, e bike, ebike, kids bike, hybrid bike, bmx, folding bike, cruiser bike, gravel bike, electric scooter, e scooter
bike accessory|sports||acc| bike lock, bike light, bike pump, bike rack, bike seat, bike saddle, bike bell, bike basket, bike tire, bike tube, bike computer, bike trainer, bike stand, bike bag, pedals, handlebar
camping|outdoors|| | tent, tents, camping tent, backpacking tent, rooftop tent, roof top tent, car tent, awning, car awning, sleeping bag, sleeping pad, camping chair, camp chair, camping stove, camp stove, lantern camping, camping lantern, cooler, ice chest, camping cot, hammock camping, trekking poles, hiking poles, water filter camping, camping cookware, mess kit, tarp, shelter, bivy, overland, recovery boards, traction boards, jerry can, camping table
fishing|sports||| fishing rod, fishing pole, fishing reel, rod and reel, fishing line, fishing lure, lures, fishing hooks, tackle box, fishing kit, bait
hunting|sports||| crossbow, crossbows, bow hunting, compound bow, arrows, bolts crossbow, broadheads, scope, rifle scope, binoculars, hunting blind, tree stand, game camera, decoy, camo jacket, hunting jacket, hunting pants, camo, camouflage, hunting boots
automotive|automotive||| car parts, auto parts, brake pads, brakes, rotors, headlight, headlights, tail light, wiper blades, wipers, car battery, oil filter, air filter car, spark plug, spark plugs, car cover, floor mats car, car floor mats, seat covers, car seat covers, steering wheel cover, tire, tires, wheel, wheels, rims, car charger auto, jump starter, tire inflator, car vacuum, car wash, car wax, motor oil, coolant, exhaust, muffler, alternator, starter motor, radiator, fuel pump, water pump car, sensor car, oxygen sensor, bumper, grille, mirror car, side mirror, roof rack, cargo box, hitch, trailer hitch, tow strap, truck bed cover, tonneau cover, mud flaps, running boards
pet supply|pets||| dog bed, cat bed, pet bed, dog collar, cat collar, leash, dog leash, harness dog, dog harness, pet carrier, dog crate, crate, kennel, cat litter, litter box, cat tree, scratching post, dog toy, cat toy, pet toy, pet bowl, dog bowl, aquarium, fish tank, bird cage, pet gate, dog clothes, dog sweater, pet shampoo, flea and tick, pet grooming, dog brush
# ---------- office / school / media / party / crafts ----------
office supply|office||| pen, pens, pencil, pencils, marker, markers, highlighter pen, notebook paper, notebooks, journal, planner, calendar, sticky notes, stapler, staples, paper clips, binder, folder, folders, envelope, envelopes, labels, label maker, printer paper, copy paper, ink cartridge, toner cartridge, ink, toner, whiteboard, dry erase board, bulletin board, scissors, tape dispenser, desk organizer, pencil case, calculator, shredder, laminator, school supplies
book|media||| book, books, novel, paperback, hardcover, cookbook, children's book, kids book, board book, picture book, coloring book, workbook, textbook, ebook, audiobook, comic, comics, manga, graphic novel, magazine, magazine subscription, bible, dictionary, guide book, art book, journal book, atlas, world atlas, road atlas, thesaurus, encyclopedia, almanac, hymnal, prayer book, siddur, haggadah
music & movies|media||| vinyl record, vinyl, record lp, lp, cd album, music cd, dvd, blu ray, 4k blu ray, movie, film, box set dvd, soundtrack vinyl, instrument, guitar, acoustic guitar, electric guitar, bass guitar, ukulele, piano, digital piano, keyboard piano, drum set, drums, violin, flute, saxophone, trumpet, harmonica, microphone karaoke, guitar strings, guitar pedal, amplifier guitar, music stand
party supply|party||| party supplies, balloons, balloon, banner, party decorations, birthday decorations, tableware party, party plates, party favors, pinata, streamers, confetti, cake topper, candles birthday, gift wrap, wrapping paper, gift bag, gift bags, gift box, greeting card, greeting cards, birthday card, christmas ornament, ornament, ornaments, christmas tree, artificial christmas tree, tree topper, stocking, christmas stocking, nativity, menorah, halloween decoration, halloween decorations, easter basket, garland
mask|party||| mask, masks, halloween mask, masquerade mask, latex mask, animal mask, horror mask, superhero mask, venetian mask
costume accessory|party||acc| costume accessory, costume accessories, cape costume, tutu costume, wand, magic wand, crown, tiara costume, costume hat, witch hat, pirate hat, wings, fairy wings, angel wings, halo, horns, tail costume, costume gloves, costume wig, fake mustache, beard costume, sword toy, toy sword, light saber, lightsaber, prop, props, fangs, fake teeth, contact lenses costume, colored contacts, costume jewelry, makeup kit costume, fake blood, gloves costume, hat costume, tights costume, stockings costume
magic|party||| magic trick, magic tricks, magic set, magic kit, card trick, close up magic, illusion, stage magic, gimmick, mentalism, magic book
yarn|party||| yarn, yarns, skein, skeins, wool yarn, cotton yarn, acrylic yarn, chunky yarn, worsted yarn, baby yarn, sock yarn, chenille yarn, velvet yarn, blanket yarn, super bulky yarn, bulky yarn, dk yarn, fingering yarn, sport yarn, lace yarn, mohair, alpaca yarn, merino yarn, yarn cake, yarn ball, bernat, caron, red heart, lily sugar n cream, patons
yarn pattern|party||| pattern, patterns, knitting pattern, crochet pattern, sewing pattern, free pattern, pattern pdf, amigurumi pattern, afghan pattern, sweater pattern, blanket pattern
knitting needles|party||acc| knitting needles, knitting needle, circular needles, circular knitting needles, double pointed needles, dpns, interchangeable needles, needle set, straight needles
crochet hook|party||acc| crochet hook, crochet hooks, hook set crochet, ergonomic crochet hook, tunisian crochet hook
craft kit|party||| craft kit, knitting kit, crochet kit, kit crochet, kit knitting, sewing kit, embroidery kit, cross stitch kit, needlepoint kit, latch hook kit, diy kit, paint by numbers, diamond painting, craft supplies, beads, bead kit, jewelry making kit, felt, fabric, fabric bundle, quilting fabric, sewing notions, thread, embroidery floss, buttons, ribbon, scrapbook, stamps, ink pad, cricut, vinyl craft, glitter, glue gun, hot glue, paint craft, acrylic paint, watercolor, canvas, easel, sketchbook, colored pencils, crayons, clay, polymer clay, modeling clay, candle making kit, soap making kit, resin kit
craft tool|party||acc| yarn winder, yarn swift, stitch markers, row counter, yarn bowl, blocking mats, blocking pins, tapestry needle, yarn needle, needle gauge, pom pom maker, knitting loom, loom, sewing scissors, fabric scissors, rotary cutter, cutting mat, seam ripper, pin cushion, measuring tape, thimble, bobbins, presser foot, dress form
flowers|party||| flowers, bouquet, flower bouquet, roses, flower delivery, fresh flowers, preserved roses, flower arrangement, orchid, plant gift, succulent, bonsai
gift basket|party||set| gift basket, gift set food, gift box food, hamper gift, gourmet gift basket, snack box, care package
`;

// ---------------- parsing ----------------
export const DEPT_LABEL = {
  food: 'Food & Grocery', kitchen: 'Kitchen & Dining', home: 'Home & Furniture', appliances: 'Appliances', cleaning: 'Household & Cleaning',
  beauty: 'Beauty & Fragrance', health: 'Health & Personal Care', baby: 'Baby', clothing: 'Clothing, Shoes & Accessories', jewelry: 'Jewelry & Watches',
  electronics: 'Electronics', video_games: 'Video Games', toys: 'Toys & Games', sports: 'Sports & Outdoors', tools: 'Tools & Home Improvement',
  garden: 'Garden & Outdoor', automotive: 'Automotive', pets: 'Pet Supplies', office: 'Office & School', media: 'Books, Music & Movies', party: 'Party, Crafts & Gifts',
  outdoors: 'Sports & Outdoors',
};

const IRREGULAR = { feet: 'foot', teeth: 'tooth', mice: 'mouse', knives: 'knife', shelves: 'shelf', scarves: 'scarf', wolves: 'wolf', leaves: 'leaf', women: 'women', men: 'men', children: 'child', geese: 'goose', people: 'person', dice: 'dice' };
const KEEP_S = new Set(['glass', 'dress', 'bus', 'gas', 'lens', 'atlas', 'canvas', 'chess', 'mattress', 'harness', 'class', 'grass', 'boss', 'moss', 'press', 'cross', 'kiss', 'loss', 'princess', 'witness', 'business', 'fitness', 'wellness', 'access', 'bliss', 'brass', 'compass', 'cypress', 'express', 'glass', 'goddess', 'hostess', 'mess', 'pass', 'plus', 'status', 'cactus', 'iris', 'tennis', 'jeans', 'pants', 'shorts', 'leggings', 'overalls', 'tights', 'trousers', 'slacks', 'chinos', 'khakis', 'pajamas', 'pyjamas', 'sweatpants', 'joggers', 'briefs', 'boxers', 'panties', 'scissors', 'pliers', 'tongs', 'binoculars', 'glasses', 'sunglasses', 'goggles', 'earbuds', 'headphones', 'clogs', 'heels', 'flats', 'loafers', 'sandals', 'oxfords', 'cleats', 'mittens', 'gloves', 'socks', 'boots', 'sneakers', 'cufflinks', 'suspenders', 'diapers', 'nappies', 'crocs', 'thongs', 'flip flops', 'lashes', 'eyelashes', 'bangs', 'news', 'series', 'species', 'its', 'this', 'is', 'was', 'has', 'us', 'yes', 'ps', 'xs', 'ios', 'macos', 'windows', 'gps', 'abs', 'ups', 'lbs', 'oz', 'diabetes', 'herpes', 'analysis', 'basis', 'chassis', 'axis', 'thesis', 'bonus', 'campus', 'virus', 'focus', 'circus', 'octopus', 'walrus', 'hummus', 'asparagus', 'citrus', 'lotus', 'hibiscus', 'eucalyptus', 'nexus', 'versus', 'surplus', 'plexus', 'lupus', 'fungus', 'radius', 'genius', 'stylus', 'alias', 'bias', 'canvas', 'texas', 'vegas', 'paris', 'dallas', 'kansas', 'adidas', 'swiss', 'asics', 'vans', 'uggs', 'toms', 'skechers', 'keds', 'converse', 'hermes', 'louis', 'mules', 'apples']);
// Stem one lowercased token: plural -> singular, possessive dropped.
export function stem(w) {
  let s = String(w || '').toLowerCase().replace(/['’]s$/, '').replace(/['’]$/, '');
  if (IRREGULAR[s]) return IRREGULAR[s];
  if (s.length <= 3) return s;
  if (s.endsWith('ies') && s.length > 4) return s.slice(0, -3) + 'y';
  if (s.endsWith('ves') && s.length > 5 && !/(gloves|sleeves|olives|grooves|valves|curves|waves|caves|archives|drives|knives)$/.test(s)) return s;
  if (/(ches|shes|xes|zes|sses)$/.test(s)) return s.slice(0, -2);
  if (s.endsWith('oes') && !/(shoes|toes|canoes|hoes)$/.test(s)) return s.slice(0, -2);
  if (s.endsWith('s') && !s.endsWith('ss') && !s.endsWith('us') && !s.endsWith('is')) return s.slice(0, -1);
  return s;
}
// Tokens of a text: lowercased, accents folded, '1:18' kept, everything else split.
export function tokens(text) {
  const t = String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/&amp;/g, ' and ').replace(/[’`]/g, "'").replace(/\b(\d+)\s*[:/]\s*(\d+)\b/g, '$1:$2').replace(/(\d)\s*-\s*(in|inch|pc|pcs|piece|pack|count|ct)\b/g, '$1 $2');
  return t.split(/[^a-z0-9:'+.]+/).map((x) => x.replace(/^[.'+]+|[.'+]+$/g, '')).filter(Boolean);
}
function phraseKey(phrase) {
  const exact = phrase.startsWith('=');
  const toks = tokens(exact ? phrase.slice(1) : phrase);
  return { key: toks.map((t) => (exact ? '=' + t : stem(t))).join(' '), n: toks.length, exact };
}

export const TYPES = new Map();          // type -> {type, dept, parent, set, acc, gender, words[]}
const PHRASES = new Map();               // stemmed phrase -> {type|null(blocker), n}
let MAXN = 1;
for (const raw of TABLE.split('\n')) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) continue;
  const parts = line.split('|');
  if (parts.length < 5) continue;
  const [type, dept, parent, flags] = parts.map((x) => x.trim());
  const words = parts.slice(4).join('|').split(',').map((w) => w.trim()).filter(Boolean);
  const f = new Set(flags.split(',').map((x) => x.trim()).filter(Boolean));
  if (type !== '-') {
    const name = type.replace(/\s*\(.*\)$/, '');
    if (!TYPES.has(type)) TYPES.set(type, { type, name, dept: dept || null, parent: parent || null, set: f.has('set'), acc: f.has('acc'), alt: f.has('alt'), gender: f.has('men') ? 'men' : f.has('women') ? 'women' : f.has('kids') ? 'kids' : null, words: [] });
    const all = [name, ...words];
    for (const w of all) {
      const pk = phraseKey(w);
      if (!pk.key) continue;
      TYPES.get(type).words.push(w);
      const prev = PHRASES.get(pk.key);
      // First definition wins EXCEPT a specific type may claim a phrase that a
      // generic catch-all (electronics accessory / light fixture / table) owns.
      if (!prev || (prev.type && /^(electronics accessory|light fixture|table|food|shoes|toy|golf club|video game)$/.test(prev.type) && prev.type !== type && !/^(electronics accessory|light fixture|table|food|shoes|toy)$/.test(type))) PHRASES.set(pk.key, { type, n: pk.n });
      MAXN = Math.max(MAXN, pk.n);
    }
  } else {
    for (const w of words) { const pk = phraseKey(w); if (pk.key && !PHRASES.has(pk.key)) PHRASES.set(pk.key, { type: null, n: pk.n }); MAXN = Math.max(MAXN, pk.n); }
  }
}
export const TYPE_COUNT = TYPES.size;

// Children of a type (all descendants), for "shoes" also passing "sneakers".
const CHILDREN = new Map();
for (const t of TYPES.values()) if (t.parent) { if (!CHILDREN.has(t.parent)) CHILDREN.set(t.parent, []); CHILDREN.get(t.parent).push(t.type); }
export function typeFamily(type) {
  const out = new Set([type]);
  const stack = [type];
  while (stack.length) { const x = stack.pop(); for (const c of CHILDREN.get(x) || []) if (!out.has(c)) { out.add(c); stack.push(c); } }
  return [...out];
}
export function typeAncestors(type) { const out = []; let t = TYPES.get(type); const seen = new Set(); while (t && t.parent && !seen.has(t.parent)) { seen.add(t.parent); out.push(t.parent); t = TYPES.get(t.parent); } return out; }
export function typeInfo(type) { return TYPES.get(type) || null; }
// Test 139 (R5): the NEAR kind of a request — the asked kind's direct parent or a direct child, in the
// same department, neither one an accessory / part (earbuds <-> headphones, running shoes <-> sneakers).
// Never a sibling (sandals are not near boots), never across departments. Used ONLY to offer a
// LABELLED "closest kind" when nothing of the asked kind is left — never to pass an item as the asked kind.
export function typeNear(reqType, prodType) {
  const a = TYPES.get(reqType), b = TYPES.get(prodType);
  if (!a || !b || a === b || a.acc || b.acc) return false;
  if (a.dept && b.dept && a.dept !== b.dept) return false;
  return a.parent === prodType || b.parent === reqType;
}

// All type phrases found in a text, left to right, longest match first at
// each position; blockers consume their words without producing a type.
export function findTypes(text) {
  const toks = tokens(text);
  const st = toks.map(stem);
  const out = [];
  let i = 0;
  while (i < toks.length) {
    let hit = null;
    for (let n = Math.min(MAXN, toks.length - i); n >= 1; n--) {
      const k1 = st.slice(i, i + n).join(' ');
      let p = PHRASES.get(k1);
      if (!p) { const k2 = toks.slice(i, i + n).map((t) => '=' + t).join(' '); p = PHRASES.get(k2); }
      if (!p && n === 1) { const k3 = '=' + toks[i]; p = PHRASES.get(k3); }
      if (p) { hit = { type: p.type, at: i, n, words: toks.slice(i, i + n).join(' ') }; break; }
    }
    if (hit) { out.push(hit); i += hit.n; } else i++;
  }
  return out;
}

// The part of a title that names the product itself: everything before
// "for / with / compatible with / fits / featuring / includes / w/ / + / |".
const HEAD_CUT = /\s(?:for|with|w\/|compatible with|compatible|fits|fit for|featuring|includes|including|incl\.?|designed for|made for|replacement for|to fit|that fits|plus|\+|\|)\s/i;
export function headPart(title) {
  const t = ' ' + String(title || '').replace(/\s+/g, ' ') + ' ';
  const m = t.match(HEAD_CUT);
  const head = m ? t.slice(0, m.index) : t;
  return head.trim().length >= 3 ? head.trim() : String(title || '').trim();
}

// Words that mean the item is a set / several pieces sold together.
// (A pack of the SAME item, "3-pack socks", is a pack count, not a set.)
const SET_RX = /\b(set|sets|kit|kits|bundle|bundles|combo|duo|trio|coffret|collection box|gift box|sampler|[2-9]\s?(?:pc|pcs|piece|pieces)\b|[2-9]-(?:pc|pcs|piece)\b|(?:two|three|four|five|six)[- ]piece|set of \d+)\b/i;
const NOT_SET_RX = /\b(set (in|on|with)|jet set|sunset|onset|reset|offset|setting|settings|headset|mindset|outset|upset|typeset|inset|set screw|bundle of joy|ready set)\b/i;
// Two different clothing items joined by "and"/"&" in the item part = an outfit set
// ("Hoodie and Cargo Pants", "Top and Biker Shorts"); "Shirt with Tie" is NOT (one item + extra).
export function isOutfitTitle(title) {
  const head = headPart(cleanTitle(title));
  if (!/\s(?:and|&)\s/i.test(head)) return false;
  const parts = head.split(/\s(?:and|&)\s/i);
  if (parts.length < 2) return false;
  const a = findTypes(parts[parts.length - 2]).filter((h) => h.type).pop();
  const b = findTypes(parts[parts.length - 1]).filter((h) => h.type)[0];
  if (!a || !b || a.type === b.type) return false;
  const da = (TYPES.get(a.type) || {}).dept, db = (TYPES.get(b.type) || {}).dept;
  return da === 'clothing' && db === 'clothing';
}
export function isSetTitle(title) {
  const t = cleanTitle(title);
  if (isOutfitTitle(t)) return true;
  if (!SET_RX.test(t)) return false;
  const stripped = t.replace(NOT_SET_RX, ' ');
  return SET_RX.test(stripped);
}
export function packCount(title) {
  const t = String(title || '').toLowerCase();
  let m = t.match(/\bpack of (\d+)\b|\bset of (\d+)\b|\b(\d+)[- ]?(?:pack|pk)\b|\b(\d+)\s?(?:pc|pcs|piece|pieces)\b|\b(\d+) count\b|\b(\d+) ?ct\b/);
  if (!m) return null;
  const n = Number(m.slice(1).find((x) => x));
  return n >= 2 && n <= 500 ? n : null;
}

// Gender / age from words in title, category, product type path or link.
const KIDS_RX = /\b(kids?|kid's|children'?s?|child|toddlers?|baby|babies|infants?|newborns?|youth|junior|juniors|jr|little girls?|little boys?|big girls?|big boys?|girls?'?|boys?'?|preschool|tween|teen)\b/i;
const WOMEN_RX = /\b(women'?s?|womens|woman'?s?|ladies|lady|ladies'|female|her|maternity|mama|mom|womenswear|girl's? (?!toddler))\b/i;
const MEN_RX = /\b(men'?s?|mens|man'?s|male|gentlemen|gentleman|him|menswear|dad|father|husband|boyfriend)\b/i;
const UNISEX_RX = /\bunisex\b|\bmen'?s and women'?s\b|\bwomen'?s and men'?s\b|\bmens and womens\b/i;
export function genderOf(text) {
  const t = String(text || '');
  if (UNISEX_RX.test(t)) return 'unisex';
  const k = KIDS_RX.test(t), w = WOMEN_RX.test(t.replace(/\bgirls?\b/gi, ' ')), m = MEN_RX.test(t.replace(/\bboys?\b/gi, ' '));
  if (k && !w && !m) return 'kids';
  if (w && m) return 'unisex';
  if (w) return 'women';
  if (m) return 'men';
  if (k) return 'kids';
  return null;
}

// Colours and sizes (as written), for labels and grouping.
export const COLORS = ['black', 'white', 'red', 'blue', 'navy', 'green', 'yellow', 'orange', 'pink', 'purple', 'brown', 'gray', 'grey', 'beige', 'tan', 'cream', 'ivory', 'gold', 'silver', 'bronze', 'copper', 'rose gold', 'champagne', 'burgundy', 'maroon', 'wine', 'teal', 'turquoise', 'aqua', 'mint', 'olive', 'khaki', 'camel', 'taupe', 'charcoal', 'nude', 'blush', 'coral', 'lavender', 'lilac', 'mauve', 'fuchsia', 'magenta', 'peach', 'mustard', 'rust', 'sage', 'emerald', 'cobalt', 'royal blue', 'sky blue', 'light blue', 'dark blue', 'hot pink', 'leopard', 'cheetah', 'camo', 'multicolor', 'multi', 'clear', 'transparent', 'chrome', 'nickel', 'brushed nickel', 'satin nickel', 'polished nickel', 'matte black', 'oil rubbed bronze', 'brass', 'antique brass', 'aged brass', 'polished chrome', 'stainless steel', 'walnut', 'oak', 'espresso', 'natural', 'denim', 'off white', 'heather grey', 'heather gray', 'dark wash', 'light wash'];
const COLOR_RX = new RegExp('\\b(' + COLORS.slice().sort((a, b) => b.length - a.length).map((c) => c.replace(/ /g, '\\s')).join('|') + ')\\b', 'gi');
// Test 137 (white / colorful shirt): "colorful", "colourful", "multicolored",
// "multi-color", "rainbow", "bright colors", "many colors" are a COLOUR
// request (multicolor), never a plain word every title must contain.
export const MULTI_RX = /\b(colou?rful|multi[\s-]?colou?r(?:ed|s)?|multicolou?r(?:ed)?|rainbow|bright colou?rs?|many colou?rs|lots of colou?rs|all the colou?rs)\b/i;
export function colorsOf(text) { const out = []; const s = String(text || ''); if (MULTI_RX.test(s)) out.push('multicolor'); for (const m of s.replace(new RegExp(MULTI_RX.source, 'gi'), ' ').matchAll(COLOR_RX)) { let c = m[1].toLowerCase().replace(/\s+/g, ' ').replace('grey', 'gray'); if (c === 'multi') c = 'multicolor'; if (!out.includes(c)) out.push(c); } return out.slice(0, 4); }
// Pattern words: a printed / striped / floral item is not a plain solid colour.
export const PATTERN_RX = /\b(print|printed|prints|floral|flowers?|striped|stripes?|plaid|tartan|check(?:ed|ered)?|gingham|tie[\s-]?dye|camo|camouflage|leopard|cheetah|zebra|animal print|graphic|colou?r[\s-]?block|paisley|tropical|hawaiian|polka[\s-]?dots?|geometric|abstract|pattern|patterned|patchwork|ombre)\b/i;
const SOLID_FAMILY = { white: ['white', 'off white', 'ivory', 'cream'], black: ['black', 'matte black', 'charcoal'], gray: ['gray', 'charcoal', 'heather gray', 'silver'], blue: ['blue', 'navy', 'royal blue', 'sky blue', 'light blue', 'dark blue', 'cobalt', 'denim', 'teal', 'turquoise', 'aqua'], red: ['red', 'burgundy', 'maroon', 'wine'], green: ['green', 'olive', 'sage', 'emerald', 'mint', 'teal'], pink: ['pink', 'hot pink', 'blush', 'fuchsia', 'magenta', 'rose gold'], purple: ['purple', 'lavender', 'lilac', 'mauve'], brown: ['brown', 'tan', 'camel', 'khaki', 'taupe', 'beige'], beige: ['beige', 'tan', 'khaki', 'nude', 'cream'] };
function solidFamily(c) { return SOLID_FAMILY[c] || [c]; }
// How a product title answers the request's colour: 'exact' | 'near' | 'no' | 'unknown'.
export function colorFit(reqColors, title) {
  const want = (reqColors || []).filter(Boolean);
  if (!want.length) return 'unknown';
  const t = String(title || '');
  const pc = colorsOf(t);
  const pattern = PATTERN_RX.test(t);
  if (want.includes('multicolor')) {
    if (pc.includes('multicolor') || pattern || pc.length >= 2) return 'exact';
    return pc.length === 1 ? 'no' : 'unknown';
  }
  if (pc.includes('multicolor') || (pattern && !want.some((c) => pc.includes(c)))) return 'no';
  if (want.some((c) => pc.includes(c))) { const others = pc.filter((c) => !want.some((w) => solidFamily(w).includes(c))); return pattern || others.length ? 'near' : 'exact'; }   // "black & white" is near white, not white
  if (want.some((c) => solidFamily(c).some((f) => pc.includes(f)))) return 'near';
  return pc.length ? 'no' : 'unknown';
}
// The colour gate (general, every item): exact colour first, then its shades,
// then titles that do not say; a different colour / a pattern for a solid
// colour (or a plain solid for "colorful") is dropped once 3 real matches
// exist, else only ranked last. Nothing is ever invented.
export function colorGate(products, query, minKeep = 3) {
  const list = Array.isArray(products) ? products : [];
  const want = colorsOf(query);
  if (!want.length || list.length < 2) return { products: list, dropped: [], applied: false };
  const ex = [], near = [], unk = [], no = [];
  for (const p of list) { const f = colorFit(want, p && (p.title || p.name)); (f === 'exact' ? ex : f === 'near' ? near : f === 'no' ? no : unk).push(p); }
  if (ex.length + near.length >= minKeep) return { products: ex.concat(near, unk), dropped: no, applied: true, colors: want };
  return { products: ex.concat(near, unk, no), dropped: [], applied: true, colors: want };
}
const SIZE_RX = /\b(?:size|sz)\s*([0-9]{1,2}(?:\.5)?(?:\s?(?:w|m|wide|narrow))?|xxs|xs|s|m|l|xl|xxl|xxxl|[1-6]x|small|medium|large|x-large|xx-large|one size|os|petite|plus)\b|\b([0-9]{1,2}(?:\.5)?)\s?(?:m|w)\s?us\b|\b(xxs|xs|xl|xxl|xxxl|2xl|3xl|4xl|5xl|[1-6]x)\b|\b(twin xl|twin|full|queen|california king|cal king|king)(?:\s(?:size|bed|sheet|comforter|duvet|mattress|quilt))\b|\b(\d{2,3})\s?(?:in|inch|inches|")\s?(?:tv|class|monitor|screen)?\b|\b(\d{1,3}(?:\.\d)?)\s?(?:oz|fl oz|ml|l|g|kg|lb|lbs)\b/i;
export function sizesOf(text) {
  const out = [];
  const re = new RegExp(SIZE_RX.source, 'gi');
  for (const m of String(text || '').matchAll(re)) {
    const v = m.slice(1).find((x) => x);
    if (v) { const s = String(m[0]).toLowerCase().trim(); if (!out.includes(s)) out.push(s); }
    if (out.length >= 4) break;
  }
  return out;
}

// Store/feed hints: department and gender for stores that sell one thing.
export const STORE_HINTS = [
  // test 143: the already-approved feeds (loaded only when their data is on disk — tools/catalog/load-approved-feeds-143.mjs)
  [/books-?a-?million|booksamillion/i, { dept: 'media' }], [/\bfye\b|f\.y\.e\./i, { dept: 'media' }], [/parts ?geek/i, { dept: 'automotive' }], [/kaiya/i, { dept: 'baby' }], [/\bvevor\b|expondo/i, { dept: 'tools' }], [/office ?depot|officemax/i, { dept: 'office' }],
  [/rainbow/i, { dept: 'clothing', gender: 'women' }], [/gamivo|yuplay|gamefly/i, { dept: 'video_games' }], [/lighting new york|lighting-ny/i, { dept: 'home' }],
  [/luxury closet/i, { dept: 'clothing' }], [/ecosmetics|fragranceshop|perfumania/i, { dept: 'beauty' }], [/herbspro/i, { dept: 'health' }], [/abracadabra/i, { dept: 'party' }], [/watch gang/i, { dept: 'jewelry' }],
  [/jeulia|vy jewelry/i, { dept: 'jewelry' }], [/puma golf|cobra golf|pinemeadow/i, { dept: 'sports' }], [/soccergarage|soccer garage/i, { dept: 'sports' }],
  [/diecast/i, { dept: 'toys' }], [/unice|iseehair|bgmgirl|rse/i, { dept: 'beauty' }], [/yarnspirations/i, { dept: 'party' }], [/creality/i, { dept: 'electronics' }],
  [/dream ?pairs|bruno marc|nortiv|allswift|durango/i, { dept: 'clothing' }], [/cashmere/i, { dept: 'clothing' }], [/electronic express|tech for less|ugreen|torras|aurzen|horow|homsee|switchbot|x-sense|mova|aootek/i, { dept: null }],
  [/poshpeanut|littleunicorn|littlesleepies|kytebaby|gerber|copperpearl|burtsbees|bumsandroses|littleme|mamasandpapas|momcozy|cadenlane|halosleep|frida|maxicosi|magneticme|moonkie|babytula|newtonbaby|babybrezza|hibobbie|takingcarababies|babybliss|bc babycare/i, { dept: 'baby', gender: 'kids' }],
];
// Stores that sell ONE kind of thing: a row whose title names no type gets
// that store's type (marked src 'store'); remap fixes a store category word
// that means something else there (a game-key store's "Software" = a game).
export const STORE_DEFAULTS = [
  // keep = types that store really sells as labelled; anything else the title
  // seems to say ("Elden RING", "Timex - DRESS", "M.U.D. TV") is that store's type
  [/gamivo|yuplay|gamefly/i, { type: 'video game', keep: ['video game', 'dlc', 'gift card', 'game currency', 'gaming console', 'gaming accessory'] }],
  [/fragranceshop|perfumania/i, { type: 'perfume', keepDepts: ['beauty', 'health'] }],
  [/watch gang|watchgang/i, { type: 'watch', keep: ['watch', 'watch band', 'smartwatch', 'watch box'] }],
  [/diecast/i, { type: 'model car', keepDepts: ['toys'] }],
];
export function storeDefault(store, feed) { const s = String(store || '') + ' ' + String(feed || ''); for (const [re, d] of STORE_DEFAULTS) if (re.test(s)) return d; return null; }
export function storeHint(store, feed) { const s = String(store || '') + ' ' + String(feed || ''); for (const [re, h] of STORE_HINTS) if (re.test(s)) return h; return {}; }

// Departments that may also pass for one another (same idea as searchrouter NEIGHBORS).
const DEPT_NEAR = { clothing: ['jewelry', 'sports', 'baby', 'party', 'beauty'], jewelry: ['clothing', 'electronics'], beauty: ['health', 'party'], health: ['beauty', 'baby', 'food'], baby: ['health', 'toys', 'clothing', 'kitchen', 'home'], home: ['kitchen', 'garden', 'tools', 'appliances', 'cleaning', 'party', 'office'], kitchen: ['home', 'appliances', 'food'], appliances: ['kitchen', 'home', 'electronics'], electronics: ['appliances', 'video_games', 'office', 'home', 'tools', 'jewelry'], video_games: ['electronics', 'toys'], toys: ['video_games', 'baby', 'party'], sports: ['clothing', 'outdoors', 'garden'], outdoors: ['sports', 'garden'], tools: ['home', 'garden', 'automotive'], garden: ['home', 'tools', 'outdoors', 'sports'], party: ['toys', 'home', 'beauty', 'clothing'], office: ['electronics', 'home'], food: ['health', 'kitchen'], media: ['party'], pets: [], automotive: ['tools', 'electronics'], cleaning: ['home'] };
export function deptNear(a, b) { if (!a || !b) return true; if (a === b) return true; return (DEPT_NEAR[a] || []).includes(b) || (DEPT_NEAR[b] || []).includes(a); }

// The main type of a product title: the LAST type phrase in the head part
// (the noun the title is really about: "Tie-Front Midi Dress" -> dress,
// "Ceiling Fan with Light Kit" -> ceiling fan, "Phone Case for iPhone" ->
// phone case). A generic catch-all (case/cover/light/table) only wins when
// nothing more specific is there.
const GENERIC = new Set(['electronics accessory', 'light fixture', 'table', 'food', 'shoes', 'toy', 'video game']);
// Device word + accessory word at the end ("iPhone 15 case", "laptop stand"):
// the thing is the accessory. Known pairs map to their own accessory type.
const ACC_OF = { phone: 'phone case', smartwatch: 'watch band', watch: 'watch accessory', headphones: 'audio accessory', earbuds: 'audio accessory', laptop: 'computer accessory', tablet: 'electronics accessory', 'gaming console': 'gaming accessory', camera: 'camera accessory', tv: 'tv mount' };
function pickHead(hits) {
  const last = hits[hits.length - 1];
  if (last && last.type === 'electronics accessory' && hits.length > 1) {
    const dev = hits.slice(0, -1).reverse().find((h) => !GENERIC.has(h.type));
    if (dev) { const t = ACC_OF[dev.type] || (TYPES.get(dev.type).acc ? dev.type : 'electronics accessory'); return { type: /case|cover|sleeve|skin|protector/.test(last.words) && dev.type === 'phone' ? 'phone case' : t, words: dev.words + ' ' + last.words }; }
  }
  const specific = hits.filter((h) => !GENERIC.has(h.type));
  const from = specific.length ? specific : hits;
  // a food word AFTER a beauty/health item is its flavour or scent
  // ("Tooth Gel Strawberry Banana", "Lip Balm Vanilla"), not the item
  const lastF = from[from.length - 1];
  if (lastF && (TYPES.get(lastF.type) || {}).dept === 'food') {
    const care = from.slice(0, -1).reverse().find((h) => ['beauty', 'health'].includes((TYPES.get(h.type) || {}).dept));
    if (care) return care;
    // test 142: a food word AFTER a food FORM ("Nutrition Bar Strawberry Yogurt", "Protein Bites Peanut
    // Butter") is the form's flavour: the bar / bites is the item
    const form = from.slice(0, -1).reverse().find((h) => (TYPES.get(h.type) || {}).dept === 'food' && FORM_NOUNS.has(stem(String(h.words || '').split(' ').pop())));
    if (form && form.type !== lastF.type) return form;
  }
  return lastF;
}
const PILLS_RX = /\b(\d+)\s*(?:veg(?:etarian|gie)?\s*|v)?(?:caps|capsules|vcaps|vegcaps|softgels?|soft gels|tabs|tablets|lozenges|gummies|chewables|count capsules)\b/gi;
// Model/SKU codes ("RMW-12-SW-WOK-HW+24BD") are not words: "WOK" inside one is not a wok.
const SKU_RX = /\b(?=[A-Z0-9+.\/-]*\d)(?=[A-Z0-9+.\/-]*[A-Z])[A-Z0-9]+(?:[-+.\/][A-Z0-9]+)+\b/g;
// A trailing option after the last comma ("Ceiling Fan, Kit", ", Hardwire") is a variant choice, not the item.
const TAIL_OPT_RX = /,\s*(?:kit|light kit|motor only|hardwire|hardwired|plug[- ]in|with remote|no light|fan only|bulbs? included|led|incandescent)\s*$/i;
// A lighting finish tail ("... Ceiling Light in Opal Glass Shade") describes the finish, not the item.
const FINISH_TAIL_RX = /\s+in\s+(?:[\w'\-]+,?\s+){0,6}(?:glass|shades?|finish|crystal|fabric|metal|acrylic|alabaster)\s*$/i;
// "Case of 6", "(Pack of 12)" are pack sizes, not a phone case
const PACK_RX = /\(?\b(?:case|pack|box) of \d+\)?/gi;
export function cleanTitle(title) { return String(title || '').replace(SKU_RX, ' ').replace(PACK_RX, ' ').replace(TAIL_OPT_RX, '').replace(FINISH_TAIL_RX, ''); }
export function titleType(title) { return titleTypeX(title).tt; }
// Test 142: the same reading, plus WHY a title that names a kind word is not
// that kind ({ kind, why }) — productKind uses it to call the title another
// kind (never "unknown", never the kind word's kind).
const TTX_MEMO = new Map();
export function titleTypeX(title0) {
  const key = String(title0 || '');
  if (TTX_MEMO.has(key)) return TTX_MEMO.get(key);
  const r = titleTypeX0(key);
  if (TTX_MEMO.size > 20000) TTX_MEMO.clear();
  TTX_MEMO.set(key, r);
  return r;
}
// ---------------- test 143 (rules 1 + 2) ----------------
// Rule 1 (main word): words in brackets describe a variant / style ("Carrying Case (Book Fold)",
// "Tablet Sleeve [Book Style]"): when the words outside the brackets already name a kind, a kind
// word inside them never decides what the item is.
// Rule 2 (common meaning): a word with several meanings takes its USUAL meaning unless the same
// text carries a clue for the other one. One small table of senses (not items): the usual sense
// of "notebook" is a paper notebook (a computer only with computer words), "highlighter" is a
// marker (makeup only with makeup words), "atlas" is a map book (a game only with game words).
// The same reading is used for titles and for requests, so both sides always agree.
const COMPUTER_CLUE = /\b(?:laptops?|computers?|pc|chromebooks?|intel|core\s?i[3579]|celeron|pentium|ryzen|amd|nvidia|geforce|rtx|gtx|ram|ssd|hdd|emmc|windows|win\s?1[01]|macos|macbook|latitude|thinkpad|ideapad|probook|elitebook|zbook|inspiron|vostro|xps|pavilion|envy|spectre|aspire|zenbook|vivobook|surface|motherboard|mainboard|lcd|touchpad|palmrest|hinge|bezel|battery|charger|ac adapter|\d{1,2}(?:\.\d)?\s?(?:"|”|''|inch|inches|in\b)|\d+\s?gb|\d+\s?tb|ghz|refurbished)\b/i;
const MAKEUP_CLUE = /\b(?:makeup|make-up|cosmetics?|glow|glowy|shimmer\w*|bronz\w*|blush\w*|palettes?|powders?|pressed|baked|liquid|cream|creme|sticks?|balm|drops|face|cheeks?|cheekbones?|skin|luminous|lumini[sz]er|illuminat\w*|strobe|strobing|radiant|dewy|contour|beauty|primer|serum|spf)\b/i;
const GAME_CLUE = /\b(?:games?|gaming|steam|keys?|global|en|eu|row|pc|xbox|playstation|ps[345]|switch|nintendo|edition|dlc|digital|download|code|online|vr|fallen|reborn)\b/i;
export const COMMON_SENSE = [
  { words: /^notebooks?$/, usual: 'office supply', other: 'laptop', clue: COMPUTER_CLUE },
  { words: /^highlighters?$/, usual: 'office supply', other: 'highlighter', clue: MAKEUP_CLUE },
  { words: /^atlas(?:es)?$/, usual: 'book', other: 'video game', clue: GAME_CLUE },
];
// The sense of a kind word read in `text`: the type to use, or null when the table has no entry.
export function senseType(type, words, text) {
  const w = String(words || '').toLowerCase().trim();
  for (const c of COMMON_SENSE) {
    if (!c.words.test(w)) continue;
    if (type !== c.usual && type !== c.other) continue;
    if (!TYPES.has(c.usual) || !TYPES.has(c.other)) return null;
    return c.clue.test(String(text || '').replace(new RegExp('\\b' + w.replace(/[^a-z]/g, '') + '\\b', 'ig'), ' ')) ? c.other : c.usual;
  }
  return null;
}
const PAREN_RX = /\([^)]*\)|\[[^\]]*\]/g;
// Test 143 (counted form): a kind noun right after a number is how many / what form of an EARLIER named kind
// ("Spiral Notebook College Ruled 100 Sheets", "Ibuprofen 200mg Tablets") — cut the title before the number.
// A bare 1-2 digit number right after a kind word is a model number ("iPhone 15 Case") and is left alone.
const COUNT_UNIT = '(?:mg|mcg|g|ml|oz|ct|count|pc|pcs|piece|pieces|pk|pack|sheet|sheets)';
function countedCut(title) {
  const low = String(title || '').toLowerCase();
  const hits = findTypes(low).filter((h) => h.type);
  if (hits.length < 2) return title;
  const last = hits[hits.length - 1];
  if (!hits.slice(0, -1).some((h) => h.type !== last.type)) return title;
  const esc = String(last.words).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp('(\\S+)\\s+(\\d[\\d.,]*)(\\s*-?\\s*' + COUNT_UNIT + ')?\\s*-?\\s*' + esc + '\\b').exec(low);
  if (!m) return title;
  const before = m[1].replace(/[^a-z0-9]/g, '');
  const model = !m[3] && m[2].length <= 2 && hits.some((h) => String(h.words).split(' ').pop() === before);
  if (model) return title;
  const at = m.index + m[1].length;
  const cut = title.slice(0, at).trim();
  return findTypes(cut.toLowerCase()).some((h) => h.type) ? cut : title;
}
function titleTypeX0(title) {
  title = String(title || '');
  let parenKind = null;
  const outside = title.replace(PAREN_RX, ' ').replace(/\s+/g, ' ').trim();
  if (outside !== title.replace(/\s+/g, ' ').trim() && outside.length >= 3 && findTypes(headPart(cleanTitle(outside))).some((h) => h.type)) {
    const inside = (title.match(PAREN_RX) || []).join(' ');
    const ph = findTypes(inside).filter((h) => h.type);
    if (ph.length) parenKind = ph[ph.length - 1].type;
    title = outside;
  }
  title = countedCut(title);
  let r = titleTypeX1(title);
  if (r.tt) {
    const st = senseType(r.tt.type, r.tt.words, title);
    if (st && st !== r.tt.type) r = { tt: Object.assign({}, r.tt, { type: st }), not: { kind: r.tt.type, why: 'sense' } };
  }
  if (r.tt && parenKind && !r.not && parenKind !== r.tt.type && !typeFamily(parenKind).includes(r.tt.type)) r = { tt: r.tt, not: { kind: parenKind, why: 'paren' } };
  return r;
}
function titleTypeX1(title) {
  const pills = PILLS_RX.test(String(title || '')); PILLS_RX.lastIndex = 0;
  title = cleanTitle(title).replace(PILLS_RX, ' capsules ');
  // "Brett Loveseat - Honey": after " - " comes the colour/variant; when the part
  // before already names a kind, the part after never decides it
  for (const sep of [' - ', ', ', ' | ']) {
    const at = title.indexOf(sep);
    if (at > 0 && findTypes(headPart(title.slice(0, at))).some((h) => h.type)) { title = title.slice(0, at); break; }
  }
  const head = headPart(title);
  let hits = findTypes(head).filter((h) => h.type);
  const fromHead = hits.length > 0;
  if (!hits.length) {
    hits = findTypes(title).filter((h) => h.type);
    // the only kind named comes after "for/compatible with" ("Ostand Q3 for iPhone 18"):
    // the product is an accessory FOR that device, not the device
    if (hits.length && head.length < title.length) {
      const dev = hits.find((h) => ACC_OF[h.type]);
      if (dev && TYPES.has(ACC_OF[dev.type])) return { tt: { type: ACC_OF[dev.type], words: dev.words, all: hits.map((h) => h.type) }, not: null };
    }
  }
  if (!hits.length) return { tt: null, not: null };
  let pick = pickHead(hits);
  // Test 142 (rules 1 + 2): the main noun of the item part decides — a compound
  // the dictionary knows ("Coconut Milk Powder" = milk powder), the set of an
  // earlier thing ("Knives ... Cheese Set" = knives), a form word that takes the
  // sense of the kind before it ("Cleaner Tablets" = cleaning, "Cheese Block" = cheese)
  if (fromHead) {
    const rp = refinePick(hits, pick, head);
    if (rp.other) return { tt: null, not: { kind: pick.type, why: rp.why } };
    pick = rp.pick;
  }
  // Test 140 (rule b, head noun): the thing sold is the LAST noun of the item
  // part. When a kind word is followed by a noun that is not a kind
  // ("Shoe Buckles", "Breast Milk Collection Shell"), the kind word only
  // describes that noun: the title is NOT that kind (unknown, never the kind).
  // Test 142 (rule 1): + size / shape / theme words ("Doll Size Leotard"), parts,
  // components, tools and derivatives ("TV Main Board", "Bread Crumbs").
  if (fromHead) { const mh = modifierWhy(head, pick); if (mh) return { tt: null, not: { kind: pick.type, why: mh } }; }
  // Test 141 (rule 1, kind grammar): "Milk of Magnesia", "Beverage Milk Flavor",
  // "Thickened ... Milk" name the kind word but are NOT that kind (general, every kind).
  if (fromHead && kindGrammarNot(head, pick)) return { tt: null, not: { kind: pick.type, why: 'grammar' } };
  // a capsule/tablet count anywhere ("Red Yeast Rice + CoQ10 120 Caps") means a
  // supplement, never the food or plant it is named after
  if (pills && (TYPES.get(pick.type) || {}).dept === 'food' && TYPES.has('supplement')) pick = { type: 'supplement', words: 'capsules' };
  return { tt: { type: pick.type, words: pick.words, all: hits.map((h) => h.type) }, not: null };
}

// ---------------- test 142: main noun (rule 1) + common meaning (rule 2) ----------------
// Universal English compound grammar, never a list of items: in "A B" the last
// noun B is the thing and A describes it. The word classes below are general
// (sizes / shapes / themes, parts / components, tools, derivatives, forms); none
// of them is a product kind, and a phrase the dictionary knows as a kind is
// always weighed by the dictionary first (findTypes runs before these).
// A word right after the kind that makes the kind a DESCRIPTION when another
// noun follows ("Doll Size Leotard", "Cat Shaped Pillow", "Dinosaur Themed Cake");
// followed by a size / number it is a size spec ("Shoes Size 10") and is ignored.
const DESCRIBE_TAIL = new Set(['size', 'sized', 'scale', 'scaled', 'style', 'styled', 'shape', 'shaped', 'themed', 'theme', 'print', 'printed', 'inspired', 'look', 'lookalike', 'motif', 'pattern', 'patterned', 'design', 'designed', 'logo', 'graphic', 'fold', 'folio']);
// An activity done TO the kind ("Bread Making Kit", "Milk Frothing Pitcher", "Cheese Serving Board").
const ACTION_GERUND = new Set(['making', 'brewing', 'baking', 'frothing', 'serving', 'cutting', 'slicing', 'grating', 'steaming', 'cooking', 'warming', 'storing', 'carrying', 'cleaning', 'drying', 'chopping', 'rolling', 'peeling', 'decorating']);
// Head nouns that are never the kind before them: components / parts of a device,
// tools / holders used with a thing, and derivatives / products made from a food.
export const HEAD_NOUNS = new Set([
  // components and parts
  'board', 'mainboard', 'motherboard', 'panel', 'remote', 'bracket', 'module', 'motor', 'sensor', 'fuse', 'battery', 'screen', 'antenna', 'cord', 'harness', 'socket', 'hinge', 'knob', 'handle', 'lamp', 'bulb', 'filter', 'pad', 'mat', 'skin', 'sleeve',
  // tools and things used with it
  'knife', 'pan', 'bin', 'keeper', 'saver', 'dome', 'grater', 'scoop', 'spoon', 'ladle', 'spatula', 'whisk', 'timer', 'thermometer', 'machine', 'pitcher', 'mug', 'server', 'strainer', 'colander', 'pot', 'trap', 'bait', 'repellent', 'leash', 'bed', 'costume', 'cosplay', 'template', 'stencil', 'poster', 'figurine', 'statue',
]);
// Derivatives / products made FROM a food: only after a FOOD kind (the food word says what it is
// made of or tastes of: "Coconut Milk Powder", "Bread Crumbs", "Lemon Oil", "Banana Chips");
// after a beauty / health kind the same word is that item's form ("Bronzer Powder", "Collagen Powder").
export const FOOD_DERIV_NOUNS = new Set(['powder', 'crumb', 'starter', 'seasoning', 'substitute', 'replacer', 'creamer', 'mix', 'sauce', 'chip', 'vinegar', 'paper', 'cake', 'cracker', 'candy', 'wine', 'protein', 'jerky', 'soup', 'dip', 'spread', 'syrup', 'tea', 'oil', 'extract', 'flour', 'butter', 'liqueur', 'lotion', 'soap', 'shampoo', 'scrub', 'mask', 'candle',
  // test 147: "Bread Wash" (a body wash) passed as bread. Care / cleaning / scent forms after a food word. NOT cream / spray (cooking cream, cooking spray are food).
  'wash', 'cleanser', 'conditioner', 'balm', 'deodorant', 'fragrance', 'perfume', 'cologne', 'detergent']);
const TAIL_STOP = new Set(['in', 'on', 'from', 'by', 'for', 'with', 'and', 'or', 'w', 'featuring', 'includes', 'including']);
// Collective nouns: "<earlier thing> ... <kind> Set" is a set OF the earlier thing.
const COLLECTIVE = new Set(['set', 'kit']);
// Form / unit nouns that take their sense from a kind of ANOTHER department right
// before them: "Cleaner Tablets" (cleaning), "Cheese Block" (cheese), "Dishwasher Pods".
const FORM_NOUNS = new Set(['tablet', 'pod', 'stick', 'bar', 'block', 'sheet', 'cube', 'ball', 'roll', 'strip', 'bomb', 'chip', 'drop', 'wafer', 'brick', 'pellet', 'packet', 'sachet', 'disc', 'disk', 'wheel', 'loaf', 'slice', 'wedge', 'log', 'round', 'nugget', 'bite']);
const CONSUMABLE_FORMS = new Set(['tablet', 'pod', 'sheet', 'drop', 'pellet', 'packet', 'sachet', 'cube', 'bomb', 'strip']);
const CONSUMABLE_DEPTS = new Set(['food', 'cleaning', 'health', 'beauty', 'pets', 'baby', 'garden', 'automotive']);
const SIZE_TOKEN_RX = /^(?:\d[\d.:\/x-]*[a-z]{0,4}|x\d+[a-z]{0,3}|oz|fl|lb|lbs|ct|count|pack|pk|pc|pcs|piece|pieces|g|kg|mg|ml|l|ltr|each|ea|gallon|gal|qt|pt|inch|in|ft|cm|mm|xs|s|m|l|xl|xxl|xxxl|small|medium|large|new|original|classic|one|two|three|four|five|six|dozen|half)$/;
const COLOR_SET = new Set(COLORS_LIST());
const AUDIENCE_W = new Set(['men', 'mens', 'women', 'womens', 'ladies', 'kids', 'kid', 'girls', 'boys', 'girl', 'boy', 'unisex', 'adult', 'adults', 'baby', 'toddler', 'youth', 'junior', 'chart', 'guide', 'fits', 'fit', 'for', 'and', 'with']);
function COLORS_LIST() { return ['black', 'white', 'red', 'blue', 'navy', 'green', 'yellow', 'orange', 'pink', 'purple', 'brown', 'gray', 'grey', 'beige', 'tan', 'cream', 'ivory', 'gold', 'silver', 'clear', 'multi', 'multicolor']; }
function trimTail(tail) {
  const t = tail.slice();
  // test 142: a trailing model / part code ("XB12", "X200-3") says nothing about what the thing is
  const MODEL_CODE = /^(?=[a-z0-9-]*\d)(?=[a-z0-9-]*[a-z])[a-z0-9-]{3,}$/;
  while (t.length && (SIZE_TOKEN_RX.test(t[t.length - 1]) || COLOR_SET.has(t[t.length - 1]) || MODEL_CODE.test(t[t.length - 1]))) t.pop();
  return t;
}
// The kind word's tail inside the item part (tokens after it, up to " by Brand").
function tailOf(head, pick) {
  const toks = tokens(head);
  let end = toks.length;
  const by = toks.indexOf('by', 1); if (by >= 0) { if (pick.at >= by) return { toks, tail: [] }; end = by; }
  let tail = toks.slice(pick.at + pick.n, end);
  const stop = tail.findIndex((w) => TAIL_STOP.has(w));
  if (stop >= 0) tail = tail.slice(0, stop);   // "Ceiling Light in Vintage Wine": the "in ..." phrase is its finish
  return { toks, tail };
}
// Rules 1 + 2 on the picked kind. Returns { pick } (maybe a better hit) or { other: true, why }.
function refinePick(hits, pick, head) {
  if (!pick || typeof pick.at !== 'number') return { pick };
  const info = TYPES.get(pick.type);
  if (!info) return { pick };
  const { toks, tail: tail0 } = tailOf(head, pick);
  const tail = trimTail(tail0);
  // a compound the dictionary knows, made of the kind's last word + its tail ("coconut MILK POWDER")
  if (tail.length && tail.length <= 2) {
    const comp = [toks[pick.at + pick.n - 1]].concat(tail).join(' ');
    const ch = findTypes(comp).filter((h) => h.type);
    if (ch.length === 1 && ch[0].at === 0 && ch[0].n >= 2 && ch[0].type !== pick.type) return { pick: { type: ch[0].type, words: toks.slice(pick.at, pick.at + pick.n).concat(tail).join(' '), at: pick.at, n: pick.n + tail.length } };
  }
  const before = hits.filter((h) => h !== pick && typeof h.at === 'number' && h.at + h.n <= pick.at && h.type !== pick.type);
  // "Specialty Knives 3-Piece Cheese Set": the set is of the earlier, different thing
  if (tail.length === 1 && COLLECTIVE.has(stem(tail[0])) && before.length) {
    const fam = new Set(typeFamily(pick.type).concat(typeAncestors(pick.type)));
    const e = before.slice().reverse().find((h) => !fam.has(h.type) && !GENERIC.has(h.type) && (TYPES.get(h.type) || {}).dept !== info.dept);
    if (e) return { pick: e };
  }
  // rule 2 (common meaning): a form word takes its sense from the kind of another department before it
  const word = toks.slice(pick.at, pick.at + pick.n);
  if (pick.n === 1 && FORM_NOUNS.has(stem(word[0])) && before.length) {
    const e = before[before.length - 1];
    const ed = (TYPES.get(e.type) || {}).dept;
    if (ed && ed !== info.dept && !typeFamily(e.type).includes(pick.type) && !typeFamily(pick.type).includes(e.type)) {
      if (CONSUMABLE_DEPTS.has(ed)) return { pick: e };
      if (ed === 'appliances' && CONSUMABLE_FORMS.has(stem(word[0]))) return { other: true, why: 'form' };
    }
  }
  return { pick };
}
// Why the picked kind word only describes another noun, or null.
const PART_PRE = new Set(['replacement', 'spare', 'oem', 'refill']);
const MADE_FOR_PRE = new Set(['pet', 'pets', 'dog', 'dogs', 'doggy', 'doggie', 'puppy', 'doll', 'dolls']);
function modifierWhy(head, pick) {
  if (modifierHead(head, pick)) return 'part';
  if (!pick || typeof pick.at !== 'number' || !TYPES.get(pick.type)) return null;
  // test 143 (rule 1 / parts down): "Replacement Lamp", "Spare Battery Charger" — a replacement part
  // of something, not the thing (a request that says "replacement" is read by its words)
  { const tk = tokens(head); const prev = tk[pick.at - 1]; if (prev && PART_PRE.has(prev)) return 'part';
    // test 143 (rule 2): clothing named for a pet or a doll ("Rainbow Pet Tie", "Doll Dress") is that
    // animal's / toy's item, not the person's clothing — unless he named the pet / doll himself
    if (prev && MADE_FOR_PRE.has(prev) && (TYPES.get(pick.type) || {}).dept === 'clothing' && tk[pick.at - 2] !== 'hot') return 'made-for'; }
  const { tail: tail0 } = tailOf(head, pick);
  if (!tail0.length) return null;
  // "Doll Size Leotard" (another noun follows) — but "Shoes Size 10" / "Shirt Size Large" is a size spec
  if (DESCRIBE_TAIL.has(tail0[0]) && tail0.length >= 2) {
    const nx = tail0[1];
    if (/^[a-z]{3,}$/.test(nx) && !SIZE_TOKEN_RX.test(nx) && !COLOR_SET.has(nx) && !DESCRIBE_TAIL.has(nx) && !AUDIENCE_W.has(nx)) return 'describes';
  }
  if (ACTION_GERUND.has(tail0[0]) && tail0.length >= 2) return 'activity';
  const tail = trimTail(tail0);
  if (!tail.length || tail.length > 3) return null;
  if (findTypes(tail.join(' ')).some((h) => h.type)) return null;
  const last = tail[tail.length - 1];
  const food = (TYPES.get(pick.type) || {}).dept === 'food';
  // the last noun of the item part, or the FIRST one right after the kind when a flavour /
  // variant word trails ("Rice Protein Vanilla", "Milk Powder Original")
  for (const w of last === tail[0] ? [last] : [last, tail[0]]) {
    if (!/^[a-z]+$/.test(w)) continue;
    if (HEAD_NOUNS.has(stem(w))) return 'head-noun';
    if (food && FOOD_DERIV_NOUNS.has(stem(w))) return 'derivative';
  }
  return null;
}

// Test 140 (rule b, head noun): the thing sold is the LAST noun of the item
// part. A kind word followed by a PART / HOLDER / TOOL noun only describes
// that noun ("Shoe Buckles", "Breast Milk Collection Shell", "Egg Cooker",
// "Tie Rack"): the item is an accessory of the kind, never the kind. The noun
// list is universal grammar (parts, holders, tools for ANY kind), not a list
// of items: it never names a kind, and a word the dictionary knows as a kind
// ("phone case", "shoe rack") is weighed by the dictionary first.
// Measured on the 656k-row catalogue (tools/catalog/headnoun-eval.mjs).
export const PART_NOUNS = new Set(['buckle', 'clip', 'lace', 'shoelace', 'insole', 'insert', 'liner', 'shell', 'cover', 'case', 'strap', 'holder', 'hanger', 'hook', 'charm', 'refill', 'replacement', 'attachment', 'part', 'accessory', 'organizer', 'rack', 'protector', 'guard', 'cleaner', 'deodorizer', 'stretcher', 'horn', 'extender', 'adapter', 'charger', 'mount', 'decal', 'sticker', 'patch', 'keychain', 'magnet', 'ornament', 'topper', 'nozzle', 'valve', 'gasket', 'maker', 'cooker', 'cutter', 'slicer', 'peeler', 'separator', 'poacher', 'frother', 'warmer', 'dispenser', 'container', 'opener', 'grinder', 'steamer', 'boiler', 'mold', 'mould', 'tray', 'carrier', 'stand', 'tag', 'pin',
  // test 143 (rule 1): more part / holder nouns ("Laptop Webcam ASSEMBLY", "Hard Drive ENCLOSURE", "Notebook CART", "Pen POUCH")
  'assembly', 'enclosure', 'housing', 'caddy', 'bezel', 'pouch', 'cart', 'lock', 'bracket', 'ribbon', 'fuser', 'drum', 'flex', 'connector']);
// " by Brand" ends the item part ("... 1 Each by 3M").
function modifierHead(head, pick) {
  if (!pick || typeof pick.at !== 'number') return false;
  const info = TYPES.get(pick.type);
  if (!info) return false;
  const toks = tokens(head);
  let end = toks.length;
  const by = toks.indexOf('by', 1); if (by >= 0) { if (pick.at >= by) return false; end = by; }
  const tail = trimTail(toks.slice(pick.at + pick.n, end));   // test 143: a trailing spec / model code ("720p") is not the head
  if (!tail.length || tail.length > 3) return false;      // keyword lists are not compounds
  if (findTypes(tail.join(' ')).some((h) => h.type)) return false;   // a later kind word was weighed by pickHead
  const last = tail[tail.length - 1];
  return /^[a-z]+$/.test(last) && PART_NOUNS.has(stem(last));
}
// Test 141 (rule 1, kind grammar — general, never a word per item): a kind word
//   * followed by "of ..." ("Milk of Magnesia", "Cream of Tartar") — the thing
//     is the "of" phrase's product, not the kind (a later kind word in the "of"
//     phrase was already weighed by pickHead: "Bag of Rice" = rice);
//   * followed by a flavour / scent word ("Beverage Milk Flavor", "Vanilla
//     Extract", "Coconut Scented") — a flavouring or scent, not the kind;
//   * in a food title that says thickened / thickener ("Thickened Beverage") —
//     a modified medical drink, not the plain kind;
// is NOT that kind. Returns true when the title is "not that kind".
const FLAVOR_TAIL = new Set(['flavor', 'flavour', 'flavored', 'flavoured', 'flavoring', 'flavouring', 'scent', 'scented', 'fragrance', 'fragranced', 'extract', 'essence', 'aroma', 'emulsion']);
const THICK_RX = /\bthicken(?:er|ers|ed|ing)\b/i;
function kindGrammarNot(head, pick) {
  if (!pick || typeof pick.at !== 'number') return false;
  const info = TYPES.get(pick.type);
  if (!info) return false;
  const toks = tokens(head);
  const tail = toks.slice(pick.at + pick.n);
  if (tail.length >= 2 && tail[0] === 'of') {
    if (findTypes(tail.slice(1).join(' ')).some((h) => h.type)) return false;
    return true;
  }
  if (tail.slice(0, 2).some((w) => FLAVOR_TAIL.has(w) || FLAVOR_TAIL.has(stem(w)))) return true;
  if (toks.slice(Math.max(0, pick.at - 1), pick.at).some((w) => w === 'flavored' || w === 'flavoured' || w === 'scented')) return false;   // "Flavored Milk" IS milk (a flavoured kind), "Scented Candle" is a candle
  if (info.dept === 'food' && THICK_RX.test(head)) return true;
  return false;
}
// Test 140: a request whose kind word only describes a part ("shoe buckles",
// "milk frother") names no kind of its own: it is searched by its words.
// Test 141: the same for the kind grammar ("milk of magnesia" asks for that thing).
export function requestModifierOnly(text) {
  try {
    const head = headPart(String(text || ''));
    const hits = findTypes(head).filter((h) => h.type);
    if (!hits.length) return false;
    let pick = pickHead(hits);
    const rp = refinePick(hits, pick, head);   // test 142: "dishwasher tablets" names no electronics tablet
    if (rp.other) return true;
    pick = rp.pick;
    return !!modifierWhy(head, pick) || kindGrammarNot(head, pick);
  } catch (e) { return false; }
}
// Test 142 (rule 1, request-relative): does the title use the SEARCHED kind words only
// to describe another noun ("Pasta SAUCE" for "pasta", "Rice VINEGAR" for "rice")? Needed
// where one dictionary kind is broad (pantry, fruit): the kind matches, the thing does not.
export function saidWordDescribes(title, saidWords, reqType) {
  try {
    const sw = tokens(String(saidWords || '')).map(stem);
    if (!sw.length) return false;
    const head = headPart(cleanTitle(String(title || '')));
    const toks = tokens(head), st = toks.map(stem);
    let at = -1;
    for (let i = st.length - sw.length; i >= 0; i--) { if (sw.every((w, k) => st[i + k] === w)) { at = i; break; } }
    if (at < 0) return false;
    const pick = { type: '(said)', at, n: sw.length };
    let end = toks.length; const by = toks.indexOf('by', 1); if (by > at) end = by;
    let tail0 = toks.slice(at + sw.length, end);
    const stop = tail0.findIndex((w) => TAIL_STOP.has(w)); if (stop >= 0) tail0 = tail0.slice(0, stop);
    if (!tail0.length) return false;
    if (DESCRIBE_TAIL.has(tail0[0]) && tail0.length >= 2) { const nx = tail0[1]; if (/^[a-z]{3,}$/.test(nx) && !SIZE_TOKEN_RX.test(nx) && !COLOR_SET.has(nx) && !DESCRIBE_TAIL.has(nx) && !AUDIENCE_W.has(nx)) return true; }
    if (ACTION_GERUND.has(tail0[0]) && tail0.length >= 2) return true;
    const tail = trimTail(tail0);
    if (!tail.length || tail.length > 3) return false;
    // a later dictionary kind in the tail was weighed by the kind reader already
    // (another kind there was weighed by the kind reader already) — unless it is the SAME broad
    // kind as the request ("Pasta Sauce", "Rice Vinegar" are both "pantry"): then that noun is the thing
    const th = findTypes(tail.join(' ')).filter((h) => h.type && !sw.includes(stem(h.words)));
    if (th.length) {
      const fam = reqType && TYPES.has(reqType) ? new Set(typeFamily(reqType)) : null;
      return !!(fam && th.some((h) => fam.has(h.type)));
    }
    const last = tail[tail.length - 1];
    void pick;
    const food = reqType && (TYPES.get(reqType) || {}).dept === 'food';
    const isHead = (w) => /^[a-z]+$/.test(w) && (HEAD_NOUNS.has(stem(w)) || PART_NOUNS.has(stem(w)) || (food && FOOD_DERIV_NOUNS.has(stem(w))));
    return isHead(last) || isHead(tail[0]);
  } catch (e) { return false; }
}
// Test 142 (rule 1, the "for" form): the searched words come only AFTER "for / fits / compatible with" and the thing
// before it is something else — "Trailer For 1/18 Scale Diecast Cars", "Charger for Dell Laptop", "Stand for iPad".
// An audience after "for" ("Blocks for Kids Toys", "Shoes for Men") is not this form; nor is a title that names the
// words before the "for" too ("Laptop Bag for 15 inch Laptop" asked as "laptop bag").
const FOR_SPLIT_RX = /\b(?:for|fits|fit for|compatible with|designed for|made for|replacement for)\b/i;
const FOR_WHO = new Set(['her', 'him', 'his', 'hers', 'them', 'mom', 'mum', 'dad', 'mother', 'father', 'teens', 'teen', 'toddlers', 'babies', 'infant', 'infants', 'everyone', 'beginners', 'seniors', 'grandma', 'grandpa']);
const FOR_SKIP_RX = /^(?:\d[\d/.:x-]*|scale|size|sized|inch|in|use|use with|with|most|all|the|a|an|your|new|old|model|models|series)$/;
export function saidOnlyAfterFor(title, saidWords) {
  try {
    const sw = tokens(String(saidWords || '')).map(stem);
    if (!sw.length) return false;
    const head = cleanTitle(String(title || '')).split(/\s+by\s+/i)[0];   // the whole title (headPart already cuts at "for")
    const m = head.match(FOR_SPLIT_RX);
    if (!m || m.index < 3) return false;
    const before = tokens(head.slice(0, m.index)).map(stem), after = tokens(head.slice(m.index + m[0].length));
    if (!before.some((w) => /^[a-z]{3,}$/.test(w))) return false;
    if (sw.every((w) => before.includes(w))) return false;            // he named it before the "for" too
    const as = after.map(stem);
    if (!sw.every((w) => as.includes(w))) return false;
    const first = after.find((w) => !FOR_SKIP_RX.test(w));
    if (!first || AUDIENCE_W.has(first) || AUDIENCE_W.has(stem(first)) || FOR_WHO.has(first)) return false;   // "for kids", "for men", "for her"
    return true;
  } catch (e) { return false; }
}
// Test 142 (rule 1, the "made for a non-person" form): "Doll Size Leotard", "18 Inch Doll Dress", "Dog Sized Raincoat",
// "Fits 18 in. Dolls", "1:6 Scale Figure Jacket" — the item is made for a doll / pet / figure, not for him. Returns that
// thing's word, or null. A request that names the thing itself ("doll clothes", "dog raincoat") never counts.
const FOR_THING_W = 'dolls?|barbie|teddy|bears?|pets?|dogs?|puppy|puppies|cats?|kitten|figures?|figurines?|action figures?';
const FOR_THING_RX = new RegExp('\\b(' + FOR_THING_W + ')[- ](?:size|sized|scale)\\b|\\b(?:for|fits?)\\s+(?:most\\s+|all\\s+)?(?:\\d{1,2}(?:\\s*(?:inch|in\\.?|")|\\s*-\\s*inch)?\\s+)?(' + FOR_THING_W + ')\\b|\\b\\d{1,2}(?:\\s*(?:inch|in\\.?|")|-inch)\\s+(dolls?)\\b|\\b1:(?:6|12|18)\\s+scale\\b', 'i');
export function madeForThing(title, query) {
  const m = String(title || '').match(FOR_THING_RX);
  if (!m) return null;
  const w = String(m[1] || m[2] || m[3] || 'figure').toLowerCase().replace(/ies$/, 'y').replace(/s$/, '');
  const q = String(query || '').toLowerCase();
  const fam = { doll: /doll|barbie/, barbie: /doll|barbie/, teddy: /teddy|bear|plush|stuffed/, bear: /bear|teddy|plush|stuffed/, pet: /\bpets?\b|dog|cat|pupp|kitten/, dog: /dog|pupp|\bpets?\b/, puppy: /dog|pupp|\bpets?\b/, cat: /\bcats?\b|kitten|\bpets?\b/, kitten: /\bcats?\b|kitten|\bpets?\b/, figure: /figure|figurine|1:\d/, figurine: /figure|figurine/, 'action figure': /figure/ };
  const rx = fam[w] || new RegExp(w);
  return rx.test(q) ? null : w;
}
// Test 141 (rule 1): does the title name `kind` only through the kind grammar
// ("Milk of Magnesia" for a milk label)? Then the label is distrusted.
export function titleGrammarNot(title, kind) {
  try {
    const t = cleanTitle(String(title || ''));
    const head = headPart(t);
    const hits = findTypes(head).filter((h) => h.type);
    if (!hits.length) return false;
    const h = pickHead(hits);
    if (kind && TYPES.has(kind) && !new Set(typeFamily(kind).concat(typeAncestors(kind))).has(h.type)) return false;
    return kindGrammarNot(head, h);
  } catch (e) { return false; }
}
export const OTHER_KIND = '(other)';   // test 141: never a kind in TYPES — typeMatches says 'no' for every request
// Test 140 (rules a/b, one place for every answer list): the kind a product
// really is. The title's head noun outranks the stored label when the title
// says the kind word only describes another thing (shoe buckles = not shoes),
// and a title kind that is a CHILD of the stored label (coconut milk stored
// as milk) is the more exact answer. An unrelated title kind never overrules
// the label (the label used the store's own category: "Elden Ring" = a game).
export const ACCESSORY_KIND = '(accessory)';   // never a kind in TYPES: typeMatches says 'no' for every request
export function productKind(p) {
  const title = p && p.title;
  try {
    const sc = scentCarrierType(title); if (sc) return sc;
    const tx = titleTypeX(title);
    const tt = tx.tt;
    const lt = p && p.label && p.label.type ? p.label.type : null;
    if (!tt && titleModifierOnly(title, lt)) return ACCESSORY_KIND;   // the label is distrusted: the title says it is a part
    if (!tt && titleGrammarNot(title, lt)) return OTHER_KIND;          // test 141 (rule 1): "Milk of Magnesia" labelled milk is not milk
    // Test 142 (rules 1 + 2): the title names a kind word only as a description / in another
    // sense ("TV Main Board", "Doll Size Leotard", "Dishwasher Tablets"): another kind — the
    // label is distrusted when it is that kind word's kind (or none), kept when unrelated
    if (!tt && tx.not && tx.not.kind) {
      const fam = new Set(typeFamily(tx.not.kind).concat(typeAncestors(tx.not.kind)));
      if (!lt || fam.has(lt) || !TYPES.has(lt)) return tx.not.why === 'part' || tx.not.why === 'head-noun' ? ACCESSORY_KIND : OTHER_KIND;
    }
    // test 143 (rules 1 + 2): the stored label came from a bracketed style word ("(Book Fold)") or
    // from the other sense of a word ("notebook" labelled laptop with no computer word): the title's
    // own reading wins
    if (tt && tx.not && (tx.not.why === 'paren' || tx.not.why === 'sense') && lt && lt !== tt.type) {
      const fam = new Set(typeFamily(tx.not.kind).concat(typeAncestors(tx.not.kind)));
      if (fam.has(lt) && !typeFamily(lt).includes(tt.type)) return tt.type;
    }
    if (lt && tt && tt.type !== lt && TYPES.has(lt) && typeFamily(lt).includes(tt.type)) return tt.type;
    return lt || (tt ? tt.type : null);
  } catch (e) { return null; }
}
// Does the title name `kind` (or a kind of its family) only as a describing
// word before another noun? ("Gold Colonial Shoe Buckles" for shoes)
export function titleModifierOnly(title, kind) {
  try {
    const t = cleanTitle(String(title || ''));
    const head = headPart(t);
    const hits = findTypes(head).filter((h) => h.type);
    if (!hits.length) return false;
    const h = pickHead(hits);
    if (kind && TYPES.has(kind) && !new Set(typeFamily(kind).concat(typeAncestors(kind))).has(h.type)) return false;
    return modifierHead(head, h);
  } catch (e) { return false; }
}

// Label one product. feed ={ productType, gpc, description, category, store, feed, link, availability, price, salePrice, currency }
export function labelProduct(p, feed = {}) {
  const title = String(p.title || '');
  const out = { type: null, dept: null, gender: null, brand: p.brand || null, colors: [], sizes: [], is_set: 0, pack: null, price: null, currency: null, in_stock: null, vgroup: null, src: 'unknown', src_dept: 'unknown', src_gender: 'unknown' };
  const tt = titleType(title);
  // feed category text: the most specific segment first
  const segs = [];
  for (const v of [feed.productType, p.category, feed.gpc]) {
    if (!v) continue;
    for (const s of String(v).split(/\s*[|>]\s*/).reverse()) { const x = s.trim(); if (x && !/^(category|sub-category|collection|home|all|default|products?|shop all|new arrivals?|sale|clearance)$/i.test(x)) segs.push(x); }
  }
  const lnyCat = String(feed.description || '').match(/\bCategory:\s*([^,.;]+)/);
  if (lnyCat) segs.unshift(lnyCat[1].trim());
  let ft = null;
  for (const s of segs) { const t = titleType(s); if (t) { ft = t; break; } }
  const hint = storeHint(feed.store, feed.feed);
  // type: title head wins when it agrees with the feed department; the feed
  // type wins when the title's type is in an unrelated department.
  if (tt && ft) {
    const td = TYPES.get(tt.type).dept, fd = TYPES.get(ft.type).dept;
    if (tt.type === ft.type || typeFamily(ft.type).includes(tt.type) || deptNear(td, fd)) { out.type = tt.type; out.src = typeFamily(ft.type).includes(tt.type) || tt.type === ft.type ? 'feed+rule' : 'rule'; }
    else { out.type = ft.type; out.src = 'feed'; }
  } else if (tt) { out.type = tt.type; out.src = 'rule'; }
  else if (ft) { out.type = ft.type; out.src = 'feed'; }
  // a store that sells one department vetoes a type from an unrelated one
  if (out.type && hint.dept && !deptNear(TYPES.get(out.type).dept, hint.dept)) {
    const alt = tt && tt.all.slice().reverse().find((x) => deptNear(TYPES.get(x).dept, hint.dept));
    if (alt) { out.type = alt; out.src = 'rule+store'; }
    else if (!(ft && deptNear(TYPES.get(ft.type).dept, hint.dept))) { out.type = null; out.src = 'unknown'; }
  }
  const sd = storeDefault(feed.store, feed.feed);
  if (sd && (!out.type || (sd.keep && !sd.keep.includes(out.type)) || (sd.keepDepts && !sd.keepDepts.includes((TYPES.get(out.type) || {}).dept)))) { out.type = sd.type; out.src = 'store'; }
  if (out.type) { out.dept = TYPES.get(out.type).dept || hint.dept || null; out.src_dept = out.src; }
  else if (hint.dept) { out.dept = hint.dept; out.src_dept = 'store'; }
  // gender
  const gText = [title, feed.productType, p.category, feed.link].filter(Boolean).join(' ');
  let g = genderOf(gText);
  if (g) out.src_gender = 'rule';
  if (!g && out.type && TYPES.get(out.type).gender) { g = TYPES.get(out.type).gender; out.src_gender = 'type'; }
  if (!g && hint.gender && (!out.dept || out.dept === hint.dept || out.dept === 'clothing' || out.dept === 'baby')) { g = hint.gender; out.src_gender = 'store'; }
  out.gender = g;
  out.colors = colorsOf(title);
  out.sizes = sizesOf(title);
  out.is_set = (out.type && TYPES.get(out.type).set) || isSetTitle(title) ? 1 : 0;
  out.pack = packCount(title);
  const pr = feed.salePrice != null ? feed.salePrice : feed.price;
  if (pr != null && isFinite(pr)) { out.price = Math.round(Number(pr) * 100) / 100; out.currency = feed.currency || null; }
  if (feed.availability) out.in_stock = /^(in stock|in_stock|instock|available|preorder|pre-order|backorder)$/i.test(String(feed.availability).trim()) ? 1 : (/out of stock|out_of_stock|sold out|discontinued/i.test(feed.availability) ? 0 : null);
  out.vgroup = variantKey(title, out.brand);
  return out;
}

// Same item in other colours/sizes: brand + title with colour/size/pack words removed.
export function variantKey(title, brand) {
  let t = String(title || '').toLowerCase();
  t = t.replace(COLOR_RX, ' ').replace(new RegExp(SIZE_RX.source, 'gi'), ' ').replace(/\b(xxs|xs|s|m|l|xl|xxl|xxxl|[1-6]x|small|medium|large|petite|plus size|plus|tall|short|regular|wide|narrow)\b/g, ' ')
    .replace(/\(\s*[^)]*\)/g, ' ').replace(/\s-\s.*$/, ' ').replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
  const b = String(brand || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return (b ? b + ' || ' : '') + t;
}

// ---------------- reading a spoken request ----------------
const SET_ASK_RX = /\b(set|sets|kit|bundle|combo|pack|gift set|collection|pieces?)\b/i;
export function parseRequest(query) {
  const q = String(query || '');
  const head = headPart(q.replace(/\b(i need|i want|looking for|find me|get me|show me|can you find|do you have|search for|buy|order|please|a pair of|pair of|some|a|an|the|my)\b/gi, ' '));
  let hits = findTypes(head).filter((h) => h.type);
  if (!hits.length) hits = findTypes(q).filter((h) => h.type);
  // test 140 (rule b): "shoe buckles" / "milk frother" ask for the part, not the kind
  if (hits.length && requestModifierOnly(head)) hits = [];
  let pick = hits.length ? pickHead(hits) : null;
  if (pick && hits.length) { try { const rp = refinePick(findTypes(head).filter((h) => h.type), pick, head); if (rp.pick && !rp.other) pick = rp.pick; } catch (e) {} }   // test 142 rules 1-2
  if (pick) { const st = senseType(pick.type, pick.words, q); if (st && st !== pick.type) pick = Object.assign({}, pick, { type: st }); }   // test 143 (rule 2): the usual meaning unless he gave a clue
  const g = genderOf(q.replace(/\bfor (my )?(mom|mother|dad|father|husband|wife|son|daughter|boyfriend|girlfriend)\b/gi, (m) => (/(mom|mother|wife|daughter|girlfriend)/i.test(m) ? ' women ' : / (son|daughter)/i.test(m) ? ' kids ' : ' men ')));
  return {
    type: pick ? pick.type : null,
    type_also: pick ? bareSiblings(pick.type, pick.words) : [],
    type_words: pick ? pick.words : null,
    dept: pick ? TYPES.get(pick.type).dept : null,
    gender: g === 'unisex' ? null : g,
    colors: colorsOf(q),
    sizes: sizesOf(q),
    wants_set: SET_ASK_RX.test(q) || !!(pick && TYPES.get(pick.type).set),
  };
}

// Test 142 (rule 2, common meaning): an AISLE kind — one dictionary entry that holds many
// different foods / consumables (dairy = cheese, butter, yogurt …; pantry = rice, pasta, oil …).
// Found from the dictionary itself (a consumable kind whose words name >= 6 different heads),
// never a list of items. For an aisle request the title must NAME the food asked for:
// "Shea Butter" is in the dairy aisle but is not cheese.
const AISLE_DEPTS = new Set(['food', 'cleaning', 'health']);
const AISLE_MEMO = new Map();
export function aisleType(type) {
  if (AISLE_MEMO.has(type)) return AISLE_MEMO.get(type);
  const t = TYPES.get(type);
  let yes = false;
  if (t && AISLE_DEPTS.has(t.dept)) {
    const name = stem(tokens(t.name).pop() || '');
    const heads = new Set();
    for (const w of t.words) { const tk = tokens(w.replace(/^=/, '')).map(stem); if (tk.length && !tk.includes(name)) heads.add(tk[tk.length - 1]); }
    yes = heads.size >= 6;
  }
  AISLE_MEMO.set(type, yes);
  return yes;
}
// Does the item part of the title name these words (stems, in order)?
export function titleSaysWords(title, words) {
  const sw = tokens(String(words || '')).map(stem);
  if (!sw.length) return true;
  const st = tokens(headPart(cleanTitle(String(title || '')))).map(stem);
  for (let i = 0; i + sw.length <= st.length; i++) if (sw.every((w, k) => st[i + k] === w)) return true;
  return false;
}
// Test 142: is prodType an 'alt' (substitute / other form) kind under reqType (itself not alt)?
export function isAltOf(prodType, reqType) {
  if (!prodType || !reqType || prodType === reqType) return false;
  const req = TYPES.get(reqType); if (!req || req.alt) return false;
  let t = TYPES.get(prodType); const seen = new Set();
  while (t && !seen.has(t.type)) { if (t.alt && typeAncestors(t.type).includes(reqType)) return true; seen.add(t.type); t = t.parent ? TYPES.get(t.parent) : null; }
  return false;
}
// Does a labelled product answer the request's type? 'yes' | 'no' | 'unknown'
export function typeMatches(reqType, prodType, also) {
  if (!reqType) return 'unknown';
  if (!prodType) return 'unknown';
  if (prodType === reqType) return 'yes';
  // Test 142 (rule 2, common meaning): a substitute / other form of the asked kind (milk powder,
  // plant milk for "milk") is not the plain kind — 'no' here, still typeNear (the labelled closest)
  if (isAltOf(prodType, reqType)) return 'no';
  if (typeFamily(reqType).includes(prodType)) return 'yes';
  if (Array.isArray(also) && also.some((a) => a === prodType || typeFamily(a).includes(prodType))) return 'yes';   // test 137: bare "shirt" also = t-shirt / polo shirt
  return 'no';
}
// Test 137 (white shirt: "INNISFREE My Perfumed Hand Cream 01 White shirts"
// was labelled a shirt): a scent carrier (lotion, cream, perfume, mist, soap,
// candle…) named BEFORE a clothing / food word is that scent carrier — the
// later words are its scent name ("White Shirts", "Vanilla Cupcake").
// Returns the carrier type, or null. One rule for every scented product.
const SCENT_CARRIER = /(lotion|cream|perfume|cologne|fragrance|mist|spray|soap|wash|scrub|oil|balm|deodorant|candle|shampoo|conditioner|diffuser|sachet)/;
export function scentCarrierType(title) {
  let hits = [];
  try { hits = findTypes(String(title || '')).filter((h) => h.type); } catch (e) { hits = []; }
  for (let i = 0; i < hits.length; i++) {
    const ti = TYPES.get(hits[i].type);
    if (!ti || !SCENT_CARRIER.test(ti.name) || !(ti.dept === 'beauty' || ti.dept === 'home' || ti.dept === null)) continue;
    if (hits.slice(i + 1).some((h) => { const d = (TYPES.get(h.type) || {}).dept; return d === 'clothing' || d === 'food'; })) return hits[i].type;
  }
  return null;
}
// Test 137 (white shirt): a type said by its bare generic word ("shirt",
// not "button down" / "dress shirt") also covers its sibling types whose
// own name holds that word ("t-shirt", "polo shirt") — he did not say
// which kind. A specific ask ("t-shirt", "button down") stays specific.
export function bareSiblings(type, words) {
  const info = TYPES.get(type);
  if (!info || !info.parent) return [];
  const said = tokens(String(words || '')).map(stem).join(' ');
  const name = tokens(info.name).map(stem).join(' ');
  if (!said || said !== name || name.includes(' ')) return [];
  const out = [];
  for (const c of CHILDREN.get(info.parent) || []) {
    if (c === type) continue;
    const cn = TYPES.get(c);
    if (cn && tokens(cn.name).map(stem).includes(name)) out.push(c);
  }
  return out;
}
