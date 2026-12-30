// AIN Shop — search router + department guardrail (Dec 22, 2026, "apply five" item 1).
// Pure ES module: no network, no Worker env, no model calls, so it is unit-
// tested in plain Node and costs nothing per search. _worker.js wires it at
// three points (see shopSearch): the intent route before searching, the
// department guard on the index answer (so a junk-only index answer falls
// through to the existing whole-web leg), and the guard + relevance floor on
// every answer before it is spoken (finalize).
//
// Why (Nati, Dec 22: "make a banana cake" read beauty products): the index
// matched words across every field ("banana" body butter, "cake" mascara),
// nothing knew the request was food, a recipe was never turned into its
// ingredients, and the top N were always returned. The advice file
// (hidden_files/claude-search-bargein-advice-2026-12-22.md) lists the fix in
// build order; this module is (1) relevance floor + honest nothing-found,
// (2) a fixed department list with a guard, (3) a deterministic intent router
// with recipe/project/occasion expansion, (4) synonyms + typo distance +
// title-first field ranking. General rules only — the tables below are a
// taxonomy (like Google Product Category), never a fix for one product.
//
// What this does NOT do (stated plainly): it does not recategorise the 656k
// D1 rows. A product's department is derived at search time from the fields
// the row already has (feed category, title). A stored, indexed department
// column would need a D1 migration + reload — flagged, not done.

import { normalizeWord, tokenize, COLOR_BASE, MATERIALS, SIZE_NAMES, parseQueryAttrs } from './attributes.js';
import { CATEGORY_VOCABULARY } from './plans.js';
import './hearvocab.js'; // free order items 4-5 (Dec 23): the ONE hearing vocabulary (generated) — sets globalThis.BAIN_HEARVOCAB
import './hearing.js';   // sound-alike brand / item matching, same file the phones run — sets globalThis.BAIN_HEARING
import './wholeitem.js'; // phase 2 (Dec 22): one brand list + size rules for phones and server (sets globalThis.BAIN_WHOLEITEM)

// ---------------------------------------------------------------- departments
// Fixed list (21). Ids are stable; names are what a log or a test prints.
export const DEPARTMENTS = {
  food: 'Food & Grocery',
  kitchen: 'Kitchen & Dining',
  home: 'Home & Furniture',
  appliances: 'Appliances',
  cleaning: 'Household & Cleaning',
  beauty: 'Beauty & Fragrance',
  health: 'Health & Personal Care',
  baby: 'Baby',
  clothing: 'Clothing, Shoes & Accessories',
  jewelry: 'Jewelry & Watches',
  electronics: 'Electronics',
  video_games: 'Video Games',
  toys: 'Toys & Games',
  sports: 'Sports & Outdoors',
  tools: 'Tools & Home Improvement',
  garden: 'Garden & Outdoor',
  automotive: 'Automotive',
  pets: 'Pet Supplies',
  office: 'Office & School',
  media: 'Books, Music & Movies',
  party: 'Party, Crafts & Gifts',
};
export const DEPARTMENT_IDS = Object.keys(DEPARTMENTS);

// Departments that may also pass for a query in the first one (a neighbour
// sells the same kind of thing often enough that dropping it would lose real
// items: golf shoes filed under Golf, a smart watch filed under Watches).
export const NEIGHBORS = {
  food: [],
  kitchen: ['home', 'appliances', 'baby'],
  home: ['kitchen', 'garden', 'cleaning', 'appliances', 'party'],
  appliances: ['kitchen', 'home', 'electronics'],
  cleaning: ['home'],
  beauty: ['health'],
  health: ['beauty', 'baby'],
  baby: ['health', 'toys', 'clothing'],
  clothing: ['jewelry', 'sports', 'baby'],
  jewelry: ['clothing', 'electronics', 'beauty'],
  electronics: ['appliances', 'video_games', 'office', 'automotive', 'jewelry', 'tools'],
  video_games: ['electronics', 'toys'],
  toys: ['video_games', 'baby', 'party'],
  sports: ['clothing'],
  tools: ['garden', 'home', 'automotive', 'electronics'],
  garden: ['tools', 'home'],
  automotive: ['tools', 'electronics'],
  pets: [],
  office: ['electronics', 'media'],
  media: ['office', 'video_games', 'toys'],
  party: ['home', 'toys', 'kitchen'],
};

// ---------------------------------------------------------------- lexicon
// word or phrase -> department, or 'a|b' for a word that names products in
// several departments (apple: fruit or the brand). Keys are plain words;
// they are folded through normalizeWord at load, exactly like query and
// title words, so plural/singular always meet. Longest phrase wins.
const L = {};
function add(dept, words) { for (const w of words.split(',')) { const k = w.trim(); if (k) L[k] = dept; } }

add('food', 'food,grocery,caramel,toffee,marshmallow,marshmallows,almond milk,oat milk,whipped cream,cream of,cocoa mix,hot chocolate,green tea,black tea,milk tea,cold brew,kombucha,matcha,chocolate bar,candy bar,gummies,lollipop,groceries,snack,snacks,candy,chocolate,cocoa,cocoa powder,flour,sugar,brown sugar,powdered sugar,salt,pepper,black pepper,spice,spices,cinnamon,nutmeg,vanilla,vanilla extract,baking powder,baking soda,yeast,egg,eggs,milk,buttermilk,cream cheese,sour cream,heavy cream,whipping cream,butter,margarine,cheese,cheddar,cheddar cheese,mozzarella,mozzarella cheese,parmesan,ricotta,yogurt,yoghurt,bread,bun,buns,hamburger buns,bagel,tortilla,tortillas,taco shells,rice,pasta,spaghetti,noodle,noodles,egg noodles,macaroni,elbow macaroni,lasagna noodles,cereal,oats,oatmeal,granola,honey,maple syrup,syrup,jam,jelly,peanut butter,nutella,ketchup,mustard,mayonnaise,mayo,salsa,soy sauce,vinegar,olive oil,vegetable oil,cooking oil,canola oil,coconut oil,coconut milk,broth,chicken broth,beef broth,stock cube,tomato sauce,pizza sauce,pasta sauce,diced tomatoes,tomato paste,beans,kidney beans,black beans,chickpeas,lentils,tahini,hummus,banana,bananas,apple pie,applesauce,orange,oranges,lemon,lemons,lime,limes,strawberry,strawberries,blueberry,blueberries,raspberry,raspberries,grape,grapes,avocado,avocados,mango,pineapple,peach,peaches,pear,pears,cherry,cherries,watermelon,melon,fruit,frozen fruit,vegetable,vegetables,frozen vegetables,carrot,carrots,celery,onion,onions,garlic,ginger,potato,potatoes,sweet potato,tomato,tomatoes,lettuce,spinach,kale,cucumber,zucchini,broccoli,cauliflower,corn,peas,mushroom,mushrooms,bell pepper,cilantro,parsley,basil,meat,beef,ground beef,steak,chicken,chicken breast,turkey,pork,bacon,ham,sausage,pepperoni,fish,salmon,tuna,shrimp,tofu,nuts,almonds,walnuts,pecans,peanuts,raisins,chocolate chips,cookie,cookies,cracker,crackers,graham crackers,chips,popcorn,pretzels,cake,cakes,cake mix,brownie mix,frosting,icing,sprinkles,pie crust,pizza dough,dough,muffin,muffins,cupcake,cupcakes,pancake mix,pancakes,waffles,pie,brownie,brownies,cheesecake,donut,donuts,dessert,coffee,coffee beans,ground coffee,tea,tea bags,juice,orange juice,apple juice,soda,water bottles,sparkling water,bottled water,energy drink,wine,beer,lemonade,smoothie,soup,taco seasoning,curry paste,chili powder,seasoning,herbs,gelatin,pudding,ice cream,frozen pizza,baby carrots,protein bar,protein powder,granola bar,jerky,sushi,ramen');
add('kitchen', 'kitchen,cookware,bakeware,pan,pans,pot,pots,frying pan,fry pan,frypan,skillet,saucepan,stockpot,dutch oven,wok,baking pan,baking sheet,cake pan,loaf pan,muffin pan,muffin tin,cupcake liners,pie dish,mixing bowl,mixing bowls,measuring cups,measuring spoons,whisk,spatula,rolling pin,cutting board,knife,knives,kitchen knife,chef knife,knife set,utensil,utensils,ladle,tongs,colander,strainer,grater,peeler,can opener,plate,plates,dinner plates,bowl,bowls,mug,mugs,cup,cups,glass,glasses,wine glass,drinkware,tumbler,water bottle,travel mug,flatware,silverware,cutlery,fork,forks,spoon,spoons,dinnerware,tableware,placemat,placemats,napkin holder,tablecloth,food storage,food container,food containers,lunch box,thermos,kettle,teapot,french press,oven mitt,oven mitts,apron,cake stand,cookie cutter,cookie cutters,piping bag,cooling rack,parchment paper,aluminum foil,plastic wrap,zip bags,storage bags');
add('appliances', 'appliance,appliances,refrigerator,refrigerators,fridge,freezer,microwave,microwaves,oven,toaster,toaster oven,stove,range,ranges,cooktop,dishwasher,dishwashers,washer,washing machine,dryer,dryers,blender,mixer,stand mixer,hand mixer,food processor,air fryer,slow cooker,pressure cooker,instant pot,rice cooker,coffee maker,coffee machine,espresso machine,juicer,vacuum,vacuum cleaner,robot vacuum,air purifier,humidifier,dehumidifier,space heater,heater,fan,ceiling fan,air conditioner,iron,steam iron,sewing machine,waffle maker,electric kettle,ice maker,water filter,range hood');
add('home', 'home,furniture,console table,chair,chairs,table,tables,desk,desks,sofa,sofas,couch,couches,bed,beds,bed frame,mattress,dresser,dressers,nightstand,bookcase,bookcases,bookshelf,shelf,shelves,cabinet,cabinets,wardrobe,armoire,ottoman,bench,stool,stools,rug,rugs,carpet,curtain,curtains,blinds,pillow,pillows,throw pillow,blanket,blankets,throw,bedding,sheets,sheet set,bed sheets,duvet,duvet cover,comforter,quilt,pillowcase,towel,towels,bath towel,bath mat,shower curtain,mirror,lamp,lamps,floor lamp,table lamp,light,lights,lighting,chandelier,ceiling light,light bulb,light bulbs,candle,candles,vase,picture frame,frames,wall art,clock,wall clock,decor,home decor,storage,storage bin,basket,baskets,organizer,organizers,hanger,hangers,laundry basket,doormat,coat rack,sideboard,tv stand,futon,recliner,lamp shade');
add('cleaning', 'cleaning,cleaner,cleaners,detergent,laundry detergent,dish soap,dishwasher detergent,bleach,disinfectant,disinfecting wipes,paper towels,toilet paper,tissues,trash bags,garbage bags,sponge,sponges,mop,broom,dustpan,scrub brush,fabric softener,dryer sheets,stain remover,air freshener,glass cleaner,all purpose cleaner,rubber gloves');
add('beauty', 'beauty,makeup,lip,lips,tint,lip tint,cushion,cushion foundation,glow stick,shine stick,hand cream,body cream,jelly cream,gel cream,cream 50ml,cheek,eyebrow,brow,lash,cosmetics,mascara,eyeliner,eye liner,eyeshadow,eye shadow,lipstick,lip gloss,lip balm,lip liner,foundation,concealer,blush,bronzer,highlighter,primer,setting spray,face powder,makeup brush,makeup brushes,nail polish,nail,nails,perfume,perfumes,cologne,colognes,fragrance,fragrances,eau de parfum,eau de toilette,aftershave,body spray,body mist,skincare,skin care,moisturizer,face cream,night cream,eye cream,serum,face serum,cleanser,face wash,toner,face mask,sheet mask,sunscreen,body lotion,lotion,body butter,body wash,shower gel,bath bomb,bath salts,body scrub,shampoo,conditioner,hair mask,hair oil,hair spray,hairspray,hair gel,hair dye,hair color,dry shampoo,wig,wigs,lace front,hair extensions,bundles hair,human hair,hair dryer,blow dryer,flat iron,hair straightener,curling iron,hair brush,comb,razor,shaver,beard oil,deodorant,antiperspirant,false lashes,eyelashes,tweezers,manicure,pedicure,body oil,essential oil,essential oils');
add('health', 'health,vitamin,vitamins,multivitamin,supplement,supplements,medicine,pain reliever,ibuprofen,acetaminophen,aspirin,allergy medicine,cough syrup,cold medicine,first aid,first aid kit,bandage,bandages,band aid,thermometer,blood pressure monitor,glucose meter,heating pad,ice pack,toothbrush,electric toothbrush,toothpaste,dental floss,mouthwash,contact lens solution,reading glasses,hearing aid,hearing aids,walker,cane,wheelchair,pill organizer,face masks,hand sanitizer,soap,hand soap,bar soap,feminine,tampons,pads,condoms,pregnancy test,incontinence,adult diapers,cotton swabs,cotton balls,ear plugs,sleep aid,melatonin,probiotic,fish oil,magnifier,magnifying glass');
add('baby', 'baby,babies,infant,newborn,toddler,baby bottle,baby bottles,bottle nipple,pacifier,pacifiers,teether,diaper,diapers,nappies,baby wipes,wipes,diaper bag,stroller,strollers,car seat,baby carrier,crib,cribs,bassinet,high chair,baby monitor,baby food,formula,infant formula,sippy cup,bib,bibs,onesie,onesies,baby blanket,swaddle,playpen,baby gate,breast pump,nursing pillow,changing pad,baby bath');
add('clothing', 'clothing,clothes,apparel,shirt,shirts,tshirt,t shirt,tee,blouse,top,tops,tank top,sweater,sweaters,cardigan,hoodie,hoodies,sweatshirt,jacket,jackets,coat,coats,vest,suit,suits,blazer,tuxedo,dress,dresses,skirt,skirts,pants,trousers,jeans,shorts,leggings,joggers,sweatpants,jumpsuit,romper,pajamas,pyjamas,sleepwear,robe,underwear,bra,bras,panties,boxers,briefs,lingerie,sock,socks,tights,tie,ties,necktie,neckties,bow tie,bow ties,tie clip,belt,belts,scarf,scarves,shawl,gloves,mittens,hat,hats,cap,caps,beanie,shoe,shoes,sneaker,sneakers,trainers,boot,boots,sandal,sandals,slippers,heels,high heels,loafers,ballet flats,flat shoes,cleats,footwear,swimsuit,bikini,swim trunks,uniform,costume,raincoat,poncho,handbag,purse,wallet,backpack,tote bag,sunglasses,leotard,warm up,tracksuit,polo,polo shirt,dress shirt,overalls,windbreaker,parka,kimono');
add('jewelry', 'jewelry,jewellery,ring,rings,engagement ring,wedding ring,wedding band,necklace,necklaces,pendant,bracelet,bracelets,earring,earrings,anklet,brooch,charm,charms,chain,watch,watches,wristwatch,watch band,watch bands,watch strap,cufflinks,jewelry box,jewelry set,diamond,gold chain,locket');
add('electronics', 'electronics,electronic,phone,phones,smartphone,cell phone,iphone,android phone,phone case,phone cases,screen protector,charger,chargers,phone charger,charging cable,usb cable,cable,cables,adapter,power bank,battery pack,laptop,laptops,notebook computer,computer,computers,desktop,monitor,monitors,keyboard,mouse pad,tablet,tablets,ipad,kindle,e reader,tv,tvs,television,televisions,smart tv,projector,soundbar,speaker,speakers,bluetooth speaker,headphone,headphones,earbuds,earphones,airpods,headset,microphone,camera,cameras,webcam,security camera,doorbell camera,drone,smart watch,smartwatch,fitness tracker,router,modem,wifi router,hard drive,ssd,usb drive,flash drive,memory card,sd card,printer,printers,3d printer,3d printers,filament,ink cartridge,toner cartridge,scanner,gps,radio,walkie talkie,smart plug,smart bulb,smart home,alexa,echo dot,google home,streaming device,roku,fire stick,chromecast,graphics card,processor,motherboard,ram,server,network switch,ethernet cable,hdmi cable,surge protector,extension cord,batteries,battery,aa batteries,aaa batteries,remote control,turntable,record player,amplifier,receiver,dash cam,vr headset,stylus,laser engraver,smoke detector,smoke alarm');
add('video_games', 'video game,video games,game console,console,playstation,ps5,ps4,xbox,nintendo,nintendo switch,switch game,game controller,controller,gaming headset,gaming chair,gaming mouse,gaming keyboard,pc game,steam card,gift card games');
add('toys', 'toy,toys,lego,legos,building blocks,doll,dolls,action figure,action figures,figurine,stuffed animal,plush,teddy bear,board game,board games,puzzle,puzzles,jigsaw puzzle,card game,playing cards,rc car,remote control car,toy car,diecast,die cast,diecast car,diecast cars,die cast car,model car,model cars,toy cars,scale model,model kit,play dough,playdough,slime,kite,yo yo,water gun,nerf,dollhouse,train set,toy train,ride on,tricycle,scooter,balloon animals,bubbles,fidget toy,rubik cube');
add('sports', 'sports,sport,sporting goods,outdoor recreation,fitness,exercise,gym,workout,dumbbell,dumbbells,kettlebell,weights,barbell,yoga mat,yoga,resistance bands,treadmill,exercise bike,bike,bicycle,bicycles,helmet,bike helmet,golf,golf club,golf clubs,golf balls,golf bag,driver,putter,iron set,soccer,soccer ball,football,basketball,baseball,baseball bat,softball,tennis,tennis racket,tennis balls,volleyball,hockey,hockey stick,skateboard,skates,roller skates,ice skates,ski,skis,snowboard,camping,tent,tents,sleeping bag,camping stove,lantern,hiking,hiking boots,backpacking,fishing,fishing rod,fishing reel,fishing line,tackle,hunting,archery,swimming,goggles,swim goggles,life jacket,kayak,paddle board,jump rope,boxing gloves,punching bag,shin guards,water bottle sports,cooler,coolers,trekking poles,binoculars,pickleball,paddle,paddles');
add('tools', 'tool,tools,hand tools,power tools,drill,drills,cordless drill,drill bits,drill driver,impact driver,screwdriver,screwdrivers,hammer,wrench,wrenches,adjustable wrench,pliers,saw,saws,circular saw,jigsaw,miter saw,sander,tape measure,level,utility knife,toolbox,tool box,tool set,socket set,nail gun,staple gun,ladder,screw,screws,drywall screws,nail,nails hardware,bolt,bolts,nut,nuts hardware,washer hardware,anchor,wall anchors,hinge,hinges,lock,locks,door lock,padlock,doorknob,door handle,faucet,faucets,faucet washers,faucet cartridge,plumbing,pipe,pipes,valve,valves,plunger,drain snake,drain cleaner,plumbers tape,plumber tape,teflon tape,caulk,glue,super glue,wood glue,duct tape,tape,painters tape,painter tape,paint,interior paint,exterior paint,primer paint,paint roller,paint brush,paint brushes,paintbrush,paint tray,drop cloth,stain,wood stain,sandpaper,drywall,sheetrock,plywood,lumber,concrete,cement,mortar,tile,tiles,grout,insulation,light switch,outlet,electrical wire,wire,circuit breaker,smoke detector hardware,thermostat,ceiling fan hardware,shop vac,workbench,safety glasses,work gloves,stud finder,picture hanging kit,flashlight,headlamp,generator,air compressor,pressure washer,welder');
add('garden', 'garden,gardening,lawn,lawn mower,mower,grass seed,seeds,plant,plants,flower,flowers,pot plant,planter,planters,flower pot,potting soil,soil,mulch,fertilizer,compost,garden hose,hose,sprinkler,watering can,garden trowel,trowel,shovel,rake,hoe,pruning shears,shears,wheelbarrow,leaf blower,weed killer,trimmer,string trimmer,hedge trimmer,gardening gloves,raised bed,greenhouse,bird feeder,birdhouse,patio furniture,patio,grill,bbq,barbecue,charcoal,propane,fire pit,outdoor lights,solar lights,umbrella patio,hammock,pool,pool float,smart garden,grow light,herb garden');
add('automotive', 'automotive,car,cars,truck,auto,car parts,tire,tires,wheel,wheels,motor oil,engine oil,car battery,windshield wipers,wiper blades,car wax,car wash,car seat cover,seat covers,floor mats,car charger,car mount,phone mount car,jumper cables,jump starter,tire inflator,air freshener car,headlight,headlights,brake pads,spark plugs,oil filter,car cover,car stereo,car audio,install kit,car install kit,dash kit,wiring harness,antifreeze,coolant,motorcycle,motorcycle helmet,trailer hitch');
add('pets', 'pet,pets,dog,dogs,puppy,cat,cats,kitten,dog food,cat food,pet food,dog treats,cat treats,dog toy,dog toys,cat toy,cat toys,dog bed,cat bed,leash,dog leash,collar,dog collar,harness dog,litter,cat litter,litter box,aquarium,fish tank,fish food,bird cage,bird seed,hamster,pet carrier,crate,dog crate,scratching post,flea treatment,pet shampoo,poop bags');
add('office', 'office,office supplies,school supplies,paper,printer paper,copy paper,notebook,notebooks,journal,planner,pen,pens,pencil,pencils,marker,markers,highlighter pen,crayons,colored pencils,eraser,binder,binders,folder,folders,stapler,staples,paper clips,sticky notes,post it,envelope,envelopes,calculator,desk organizer,whiteboard,label maker,shredder,file cabinet,office chair,scissors,ruler,glue stick,index cards,backpack school,lunch bag,pencil case');
add('media', 'book,books,novel,cookbook,textbook,bible,ebook,audiobook,magazine,comic,comics,dvd,dvds,blu ray,movie,movies,cd,cds,album,albums,vinyl,vinyl record,music,sheet music');
add('party', 'party,party supplies,balloon,balloons,banner,party banner,birthday banner,streamers,confetti,party favors,party plates,paper plates,paper cups,plastic cups,napkins,paper napkins,tablecover,table cover,birthday candles,birthday candle,cake topper,cake toppers,party hats,pinata,gift wrap,wrapping paper,gift bag,gift bags,gift box,greeting card,greeting cards,birthday card,gift card,decorations,party decorations,christmas decorations,christmas tree,ornaments,halloween costume,craft,crafts,craft supplies,yarn,knitting,sewing kit,fabric,beads,paint set,acrylic paint,canvas,sketchbook,glitter,ribbon,scrapbook,stickers,favors,invitations,tablecloth party,candy bags,goodie bags');

// Words that name products in several departments: no single department,
// the query is ambiguous and only the union passes.
const AMBIG = {
  apple: ['food', 'electronics'],
  cream: ['food', 'beauty'],
  oil: ['food', 'beauty', 'automotive'],
  mask: ['beauty', 'health', 'party'],
  bottle: ['baby', 'kitchen', 'food', 'beauty'],
  bottles: ['baby', 'kitchen', 'food', 'beauty'],
  case: ['electronics', 'home', 'clothing'],
  cases: ['electronics', 'home', 'clothing'],
  stand: ['home', 'electronics', 'kitchen'],
  mouse: ['electronics', 'pets', 'toys'],
  set: [], kit: [], pack: [], mix: [], gift: [], gifts: [], present: [], presents: [], idea: [], ideas: [],
  brush: ['beauty', 'tools', 'cleaning', 'party'],
  spray: ['beauty', 'cleaning', 'garden'],
  powder: ['beauty', 'food', 'health'],
  scrub: ['beauty', 'cleaning'],
  bag: ['clothing', 'kitchen', 'sports', 'cleaning'],
  bags: ['clothing', 'kitchen', 'sports', 'cleaning'],
  game: ['toys', 'video_games'],
  games: ['toys', 'video_games'],
  ball: ['sports', 'toys', 'pets'],
  balls: ['sports', 'toys', 'pets'],
  jar: ['kitchen', 'food'],
  soap: ['health', 'beauty', 'cleaning'],
  pump: ['baby', 'tools', 'sports'],
  filter: ['appliances', 'automotive', 'electronics'],
  heater: ['appliances', 'pets'],
  light: ['home', 'automotive', 'tools', 'electronics'],
  lights: ['home', 'automotive', 'tools', 'electronics'],
  watch: ['jewelry', 'electronics'],
  chain: ['jewelry', 'tools', 'automotive'],
  ring: ['jewelry', 'baby'],
  nail: ['beauty', 'tools'],
  nails: ['beauty', 'tools'],
  liner: ['beauty', 'kitchen', 'home'],
  driver: ['sports', 'tools'],
  iron: ['appliances', 'sports', 'beauty'],
  tape: ['tools', 'office'],
  cup: ['kitchen', 'baby', 'clothing'],
  cups: ['kitchen', 'baby', 'party'],
  plates: ['kitchen', 'party'],
  candle: ['home', 'party'],
  candles: ['home', 'party'],
};

// Build the folded lookup tables once.
const FOLD = (s) => tokenize(String(s)).map(normalizeWord).filter(Boolean).join(' ');
const LEX = new Map();   // folded phrase -> dept
const SAY = new Map();   // folded phrase -> the plain words to search (first spelling listed)
let MAX_PHRASE = 1;
for (const [k, d] of Object.entries(L)) {
  const f = FOLD(k);
  if (!f) continue;
  LEX.set(f, d);
  if (!SAY.has(f) || /s$/.test(k)) SAY.set(f, k);
  MAX_PHRASE = Math.max(MAX_PHRASE, f.split(' ').length);
}
const AMB = new Map();
for (const [k, ds] of Object.entries(AMBIG)) { const f = FOLD(k); if (f) AMB.set(f, ds); }

// Feed category text -> department. The feeds file their rows in Google
// Product Category paths, store menus and other languages; these are the
// general category words (not product titles). Checked segment by segment,
// most specific (last) first, then the lexicon on the segment.
const CATEGORY_RULES = [
  [/video game|game software|videogame|jeux vid|videospiel/i, 'video_games'],
  [/3d[- ]?print|impresora|imprimante|drucker|プリンター|filament/i, 'electronics'],
  [/perfume|parfum|cologne|fragrance|toilette|aftershave|cosmetic|make-?up|skin ?care|hair ?care|wigs?\b|beauty|nail polish|bath & body/i, 'beauty'],
  [/\bwatch(es)?\b|watch bands?|jewel|rings?\b|necklace|bracelet|earring|pendant/i, 'jewelry'],
  [/\bgolf|soccer|football|sporting|outdoor recreation|fitness|exercise|camping|hiking|fishing|cycling|bicycle|tennis|baseball|basketball|warm ups/i, 'sports'],
  [/apparel|clothing|shoes|footwear|sneaker|boots?\b|socks?\b|leotard|lingerie|underwear|sweater|cardigan|outerwear|coats|jackets|dresses|shirts|tops|pants|scarves|shawls|hats\b|sunglasses|handbag|wallet/i, 'clothing'],
  [/\bbaby|infant|toddler|nursery|feeding|diaper|stroller/i, 'baby'],
  [/toys? &? ?games|\btoys?\b|action (&|and) toy figures|dolls|playsets|diecast|die-cast|figurine|model kit|puzzles?\b|military\|/i, 'toys'],
  [/media|dvds?|blu-?ray|books?\b|music|vinyl|movies/i, 'media'],
  [/grocery|groceries|food|beverage|snack|candy|coffee|tea\b|gourmet|pantry/i, 'food'],
  [/kitchen|cookware|bakeware|dining|drinkware|tableware|dinnerware|flatware/i, 'kitchen'],
  [/refrigerator|dishwasher|microwave|ranges?\b|washer|dryer|appliance|vacuum|air purifier|ovens?\b|cooktop|freezer/i, 'appliances'],
  [/furniture|bookcase|display cabinet|dresser|chests|armoire|wardrobe|bedding|mattress|home decor|decor|lighting|lamps?\b|rugs?\b|curtain|storage|bath\b|bedroom|living room|sofa|tv stand/i, 'home'],
  [/electronic|computer|laptop|server|networking|ethernet|cables? & connectors|components|drives & storage|ssd|television|\btvs?\b|speakers?|headphones?|audio|camera|phone|tablet|screen protector|lens protector|charger|power bank|smart home|printer/i, 'electronics'],
  [/car install|car audio|automotive|vehicle|auto parts|tires?\b|motorcycle/i, 'automotive'],
  [/tools?\b|hardware|plumbing|electrical|building material|home improvement|paint\b|lumber/i, 'tools'],
  [/garden|lawn|patio|plants?\b|grow|outdoor living/i, 'garden'],
  [/\bpets?\b|\bdogs?\b|\bcats?\b|aquarium/i, 'pets'],
  [/office|school supplies|stationery|paper\b/i, 'office'],
  [/health|vitamin|supplement|medical|pharmacy|personal care|oral care|first aid/i, 'health'],
  [/cleaning|household supplies|laundry/i, 'cleaning'],
  [/party|gift wrap|craft|seasonal|holiday decor|celebration/i, 'party'],
];

// Words skipped when finding the head of a query (fillers, sizes, people).
const QUERY_SKIP = new Set(['a', 'an', 'the', 'some', 'any', 'for', 'with', 'of', 'to', 'in', 'on', 'and', 'or', 'my', 'me', 'i', 'we', 'our',
  'want', 'need', 'buy', 'get', 'find', 'show', 'search', 'look', 'looking', 'please', 'cheap', 'best', 'good', 'new', 'nice', 'big', 'small', 'large',
  'man', 'men', 'woman', 'women', 'boy', 'girl', 'kid', 'child', 'size', 'pack', 'one', 'two', 'three', 'like', 'that', 'this', 'it', 'is', 'are', 'can', 'you',
  'black', 'white', 'red', 'blue', 'green', 'pink', 'yellow', 'gray', 'grey', 'brown', 'purple', 'orange_color', 'gold', 'silver', 'navy',
  'inch', 'in', 'oz', 'lb', 'ft', 'cm', 'mm', 'ml', 'piece', 'pc', 'pcs', 'count', 'ct'].map(normalizeWord));

function wordsOf(text) { return tokenize(String(text || '')).map(normalizeWord).filter(Boolean); }

// All lexicon hits in a word list, longest phrase first, non-overlapping.
// Returns [{ phrase, dept, ambig, start, end }] in text order.
export function lexiconHits(words) {
  const w = Array.isArray(words) ? words : wordsOf(words);
  const out = [];
  let i = 0;
  while (i < w.length) {
    let hit = null;
    for (let n = Math.min(MAX_PHRASE, w.length - i); n >= 1; n--) {
      const p = w.slice(i, i + n).join(' ');
      if (n === 1 && AMB.has(p)) { hit = { phrase: p, dept: null, ambig: AMB.get(p), start: i, end: i + 1 }; break; }
      if (LEX.has(p)) { hit = { phrase: p, dept: LEX.get(p), ambig: null, start: i, end: i + n }; break; }
    }
    if (hit) { out.push(hit); i = hit.end; } else i++;
  }
  return out;
}

// ------------------------------------------------------- product department
export function departmentOfCategory(categoryText) {
  const segs = String(categoryText || '').split(/\s*(?:>|\||\/|›|»)\s*/).map((s) => s.trim()).filter((s) => s && !/^\d+$/.test(s));
  for (let i = segs.length - 1; i >= 0; i--) {
    const seg = segs[i];
    if (/^(all products|accessories|shipping-protection|unboxed\/testers|new|sale|other|misc)$/i.test(seg)) continue;
    const hits = lexiconHits(seg).filter((h) => h.dept);
    if (hits.length) return hits[hits.length - 1].dept;
    for (const [re, d] of CATEGORY_RULES) if (re.test(seg)) return d;
  }
  return null;
}

// The department a title is about: the phrase ending at its head noun
// first (the last content word: "Banana Body Butter" -> "body butter" ->
// beauty, "Cake Mascara Black" -> "mascara"), then the right-most
// unambiguous hit anywhere (heads sit at the right in English titles).
// A food-named thing that is not food: "3D Printed Surprise Eggs", "Plush
// Banana", "Decorative Fake Lemons", "Cake Scented Candle". The marker's
// department wins over the food head.
const IMITATION = [
  [/\b3d[- ]?printed\b|\btoys?\b|\bplush\b|\blego\b|\bfigures?\b|\bfigurines?\b|\breplica\b|\bminiatures?\b|\bplay ?set\b|\bplay-?doh\b|\bpretend\b|\bsquishy\b|\bfidget\b/i, 'toys'],
  [/\bscented\b|\bcandles?\b|\bdecorative\b|\bfake\b|\bartificial\b|\bfaux\b|\bwall art\b|\bpillow\b/i, 'home'],
  [/\bornaments?\b|\bkeychain\b|\bstickers?\b|\bpinata\b|\bcake topper\b/i, 'party'],
  [/\bcostume\b|\bt-?shirt\b|\bsocks?\b|\bpajamas?\b/i, 'clothing'],
  [/\bperfume\b|\bcologne\b|\bshampoo\b|\bshower gel\b|\blotion\b|\blip\b|\bbody (butter|wash|scrub|mist|spray)\b/i, 'beauty'],
];
export function departmentOfTitle(title) {
  const d = departmentOfTitleInner(title);
  if (d === 'food') {
    for (const [re, md] of IMITATION) if (re.test(String(title || ''))) { LAST_TITLE_WEAK = false; return md; }
  }
  return d;
}
function departmentOfTitleInner(title) {
  const clean = String(title || '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ');
  // The product is named before a variant tail: "Crew Socks - Vanilla
  // Confetti", "Golf Polo Candy apple / xl", "Wig | 180% Density".
  const segs = clean.split(/\s+[-–—|\/]\s+|\s*\|\s*|\s+\/\s*|,\s+/).filter((x) => x.trim());
  if (segs.length > 1) { const d = departmentOfTitleSegment(segs[0]); if (d) return d; }
  return departmentOfTitleSegment(clean);
}
let LAST_TITLE_WEAK = false;   // set by departmentOfTitleSegment: decided by flavour/shade words only
function departmentOfTitleSegment(text) {
  LAST_TITLE_WEAK = false;
  const w = wordsOf(text);
  if (!w.length) return null;
  const all = lexiconHits(w);
  if (!all.length) return null;
  // Flavour / scent / shade words ("VANILLA", "Honey Beige", "Mellow
  // Peach", "Black Cherry") describe products in many departments. They
  // decide a title only when it names no real product type at all
  // ("Fresh Bananas", "Raw Honey 16 oz").
  const real = all.filter((h) => !(h.dept === 'food' && h.end - h.start === 1 && DESCRIPTORS.has(h.phrase)));
  const hits = real.some((h) => h.dept || (h.ambig && h.ambig.length)) ? real : all;
  LAST_TITLE_WEAK = hits === all && real.length !== all.length;
  // An ambiguous product noun with only descriptors around it ("Jelly
  // Cream", "Peach Cream") is its non-food reading when there is one.
  if (hits === all && all.some((h) => h.ambig && h.ambig.length)) {
    const amb = all.filter((h) => h.ambig && h.ambig.length);
    const nonFood = amb[amb.length - 1].ambig.filter((d) => d !== 'food');
    if (nonFood.length === 1) return nonFood[0];
    if (amb[amb.length - 1].ambig.length > 1) return null;
  }
  let firmHits = hits.filter((h) => h.dept);
  if (!firmHits.length) return null;
  // Head = last content word that is not a measurement / skip word.
  let head = w.length - 1;
  while (head > 0 && (QUERY_SKIP.has(w[head]) || /^\d/.test(w[head]) || (hits !== all && DESCRIPTORS.has(w[head])))) head--;
  // Test 143 (counted form): a noun right after a number is how many / what form of an EARLIER named thing
  // ("Ibuprofen 200mg Tablets", "Spiral Notebook 100 Sheets") — the earlier thing is the head. Only when an
  // earlier word already names a department; one grammar rule, no word list.
  const counted = (h) => h.start > 0 && /^\d/.test(w[h.start - 1]) && firmHits.some((e) => e.end <= h.start - 1);
  if (firmHits.some(counted)) firmHits = firmHits.filter((h) => !counted(h));   // a counted noun never votes ("800mg Tablets Rx Only")
  if (head > 1 && /^\d/.test(w[head - 1]) && firmHits.some((h) => h.end <= head - 1)) {
    head -= 2;
    while (head > 0 && (QUERY_SKIP.has(w[head]) || /^\d/.test(w[head]))) head--;
  }
  const atHead = hits.find((h) => h.start <= head && h.end > head);
  if (atHead && atHead.dept) return atHead.dept;
  // A multi-word phrase anywhere beats a single word ("body butter" in
  // "Shea Body Butter Gift Set").
  const multi = firmHits.filter((h) => h.end - h.start > 1);
  if (multi.length) return multi[multi.length - 1].dept;
  // Majority of single-word hits; ties go to the right-most.
  const count = {};
  for (const h of firmHits) count[h.dept] = (count[h.dept] || 0) + 1;
  let best = null, bestN = 0;
  for (const h of firmHits) { if (count[h.dept] >= bestN) { best = h.dept; bestN = count[h.dept]; } }
  return best;
}
// Food words that double as flavour, scent or shade names.
const DESCRIPTORS = new Set('vanilla,honey,cherry,peach,chocolate,coconut,sugar,milk,caramel,strawberry,lemon,lime,mint,coffee,almond,banana,apple,orange,mango,pineapple,grape,raspberry,blueberry,watermelon,melon,pear,cinnamon,ginger,butter,cream,jelly,candy,cookie,cake,cupcake,berry,fig,plum,apricot,pistachio,hazelnut,mocha,latte,toffee,marshmallow,brulee,cocoa,tea,matcha,olive,pepper,spice,salt,rose,peanut,nut,lychee,papaya,cider,wine,champagne,rum,bourbon,whiskey'.split(',').map(normalizeWord));

// Feed stores that sell one department only (from the feeds themselves:
// every row of these stores is that department). Used only when the row's
// own category says nothing — the Diecast feed files models under brand
// names ("Ford|Pickup|Motormax"), whose titles otherwise read as real cars.
// Multi-department stores (Electronic Express, Tech For Less, Homsee…) are
// deliberately absent.
export const STORE_DEPARTMENTS = [
  [/^diecast$/i, 'toys', 'strict'],
  [/watch gang|jeulia|vy jewelry/i, 'jewelry'],
  [/fragranceshop|perfumania|amore mall|unice|\brse\b|isee hair|wigfever/i, 'beauty'],
  [/gamefly|yuplay/i, 'video_games', 'strict'],
  [/creality|torras|ugreen|x-sense|switchbot|aurzen|aootek/i, 'electronics'],
  [/golf|soccergarage/i, 'sports'],
  [/allswift|bruno marc|durangoboots|destira|cashmere boutique/i, 'clothing'],
  [/bc babycare/i, 'baby'],
  [/click & grow/i, 'garden'],
];
// strict: the store's own category paths are model/brand names, not
// departments, so the store wins even over the row's category.
export function departmentOfStore(store, strictOnly) {
  const s = String(store || '').trim();
  if (!s) return null;
  for (const [re, d, strict] of STORE_DEPARTMENTS) if (re.test(s) && (!strictOnly || strict)) return d;
  return null;
}

export function departmentOfProduct(p) {
  const r = p || {};
  // Test 140: a row from the label database carries its own checked
  // department (label.dept); that beats re-guessing it from title words
  // ("Celine Pearl Necklace" is jewelry, a ceiling fan is home).
  if (r.label && typeof r.label === 'object' && r.label.dept && DEPARTMENTS[r.label.dept]) return { dept: r.label.dept, source: 'label' };
  const catText = [r.productType || r.product_type, typeof r.googleCategory === 'object' && r.googleCategory ? r.googleCategory.name : r.googleCategory, r.category]
    .filter(Boolean).join(' > ');
  const isFeed = r.source === 'feed' || !!r.feed_network;
  const storeName = r.store || ((r.offers || [])[0] || {}).store;
  const strictStore = isFeed ? departmentOfStore(storeName, true) : null;
  if (strictStore) return { dept: strictStore, source: 'store' };
  const byCat = catText ? departmentOfCategory(catText) : null;
  if (byCat) return { dept: byCat, source: 'category' };
  const byTitle = departmentOfTitle(r.title || r.name || '');
  const weak = LAST_TITLE_WEAK;
  const byStore = isFeed ? departmentOfStore(storeName) : null;
  // A title decided only by flavour/shade words ("Sweet Like Candy Gift
  // Set") yields to a one-department store (FragranceShop = beauty).
  if (byTitle && !(weak && byStore)) return { dept: byTitle, source: 'title' };
  if (byStore) return { dept: byStore, source: 'store' };
  return { dept: null, source: 'none' };
}

// ------------------------------------------------------- query department
// { dept, depts, clear, ambiguous, allowed[] }. clear = one department the
// query is plainly about; allowed = what may pass the guard.
export function queryDepartment(query, opts = {}) {
  const hint = opts.department && DEPARTMENTS[opts.department] ? opts.department : null;
  if (hint) return { dept: hint, depts: [hint], clear: true, ambiguous: false, allowed: allowedFor(hint, opts.intent), source: 'hint' };
  const w = wordsOf(query).filter((x) => !['make', 'bake', 'cook', 'recipe', 'ingredient', 'buy', 'want', 'need', 'find'].includes(x));
  const hits = lexiconHits(w);
  if (!hits.length) return { dept: null, depts: [], clear: false, ambiguous: false, allowed: [], source: 'none' };
  // The head of the query = its last non-skip word.
  let head = w.length - 1;
  while (head > 0 && QUERY_SKIP.has(w[head])) head--;
  const atHead = hits.find((h) => h.start <= head && h.end > head);
  const firm = hits.filter((h) => h.dept);
  if (atHead && atHead.dept) {
    // A firm modifier in another department widens what may pass (it never
    // narrows): "diecast car" also allows toys, "dog bed" also pets.
    const allowed = new Set(allowedFor(atHead.dept, opts.intent));
    for (const h of firm) allowed.add(h.dept);
    return { dept: atHead.dept, depts: [atHead.dept], clear: true, ambiguous: false, allowed: [...allowed], source: 'head' };
  }
  if (atHead && atHead.ambig) {
    // An ambiguous head: a firm modifier decides when it names one of the
    // head's departments ("apple pie" is a phrase; "apple charger" has a
    // firm head). Otherwise the union of the head's departments passes.
    const fromMods = firm.map((h) => h.dept).filter((d) => atHead.ambig.includes(d));
    if (fromMods.length) return { dept: fromMods[fromMods.length - 1], depts: [fromMods[fromMods.length - 1]], clear: true, ambiguous: false, allowed: allowedFor(fromMods[fromMods.length - 1], opts.intent), source: 'modifier' };
    if (!atHead.ambig.length) {
      // set/kit/pack/mix: no department of its own; the modifiers decide.
      if (firm.length) { const d = firm[firm.length - 1].dept; return { dept: d, depts: [d], clear: true, ambiguous: false, allowed: allowedFor(d, opts.intent), source: 'modifier' }; }
      return { dept: null, depts: [], clear: false, ambiguous: false, allowed: [], source: 'none' };
    }
    const allowed = new Set();
    for (const d of atHead.ambig) { allowed.add(d); }
    return { dept: null, depts: atHead.ambig.slice(), clear: false, ambiguous: true, allowed: [...allowed], source: 'ambiguous' };
  }
  if (!firm.length) {
    const ds = new Set(); for (const h of hits) for (const d of h.ambig || []) ds.add(d);
    return { dept: null, depts: [...ds], clear: false, ambiguous: ds.size > 0, allowed: [...ds], source: 'ambiguous' };
  }
  // Head word unknown (a brand, a model name): the firm modifiers decide
  // only when they agree.
  const set = new Set(firm.map((h) => h.dept));
  if (set.size === 1) { const d = firm[0].dept; return { dept: d, depts: [d], clear: true, ambiguous: false, allowed: allowedFor(d, opts.intent), source: 'modifiers' }; }
  const depts = [...set];
  const allowed = new Set(); for (const d of depts) { allowed.add(d); for (const n of NEIGHBORS[d] || []) allowed.add(n); }
  return { dept: null, depts, clear: false, ambiguous: true, allowed: [...allowed], source: 'mixed' };
}

export function allowedFor(dept, intent) {
  if (!dept) return [];
  if (intent === 'make_recipe' && dept === 'food') return ['food', 'kitchen'];
  return [dept, ...(NEIGHBORS[dept] || [])];
}

// ------------------------------------------------------- department guard
// Drops products whose department is known AND outside the allowed set.
// A product whose department cannot be told is KEPT (the fallback that
// keeps valid items from vanishing) and counted, and every drop is
// reported in .log so the worker can write one log line per search.
export function departmentGuard(products, query, opts = {}) {
  const list = Array.isArray(products) ? products : [];
  const qd = opts.queryDept || queryDepartment(query, opts);
  if (!qd.allowed.length) return { kept: list.slice(), dropped: [], unknown: 0, queryDept: qd, applied: false };
  const allow = new Set(qd.allowed);
  const kept = [], dropped = [];
  let unknown = 0;
  for (const p of list) {
    // Test 140: a row the label search matched as the exact product NAME he
    // said ("Elden Ring" = the game) is what he asked for, whatever
    // department his words sound like.
    if (p && p.label && p.label.named) { kept.push(p); continue; }
    const pd = departmentOfProduct(p);
    if (!pd.dept) { unknown++; kept.push(p); continue; }
    if (allow.has(pd.dept)) kept.push(p);
    else dropped.push({ title: String((p && p.title) || '').slice(0, 80), dept: pd.dept, source: pd.source });
  }
  return { kept, dropped, unknown, queryDept: qd, applied: true };
}

// ------------------------------------------------------- typo distance
// Damerau-Levenshtein (optimal string alignment), small strings only.
export function editDistance(a, b) {
  a = String(a || ''); b = String(b || '');
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 3) return 9;
  const d = [];
  for (let i = 0; i <= a.length; i++) { d[i] = [i]; }
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}
// How far a typo may be from the real word: 1 for short words, 2 from 7
// letters. Used by the D1 typo repair so "blorf" is never "fixed" to
// "blouse" (3 edits) while "soks" -> "socks" and "bottel" -> "bottle" are.
export function typoClose(typed, real) {
  const a = normalizeWord(typed), b = normalizeWord(real);
  if (!a || !b) return false;
  const n = Math.max(String(typed || '').replace(/[^a-z0-9]/gi, '').length, a.length);
  const max = n <= 3 ? 0 : n <= 6 ? 1 : 2;
  return editDistance(a, b) <= max;
}

// ------------------------------------------------------- synonyms
// Query-side word pairs the stemmer cannot bridge (general shopping words,
// each side expands to the other). Used by the relevance floor; the D1
// spelling table in _worker.js covers US/UK spellings.
export const SYNONYMS = {
  tv: ['television'], television: ['tv'], couch: ['sofa'], sofa: ['couch'], sneaker: ['shoe', 'trainer'], trainer: ['sneaker', 'shoe'],
  nappy: ['diaper'], diaper: ['nappy'], pacifier: ['soother', 'dummy'], soother: ['pacifier'], cellphone: ['phone', 'smartphone'],
  earphone: ['earbud', 'headphone'], earbud: ['earphone', 'headphone'], headphone: ['headset', 'earphone'], laptop: ['notebook'],
  sweater: ['jumper', 'pullover'], jumper: ['sweater'], pant: ['trouser'], trouser: ['pant'], soda: ['pop', 'soft drink'], fridge: ['refrigerator'],
  refrigerator: ['fridge'], stroller: ['pram', 'pushchair'], pram: ['stroller'], necktie: ['tie'], tie: ['necktie'], faucet: ['tap'], tap: ['faucet'],
  cookie: ['biscuit'], biscuit: ['cookie'], candy: ['sweet'], flashlight: ['torch'], torch: ['flashlight'], vacuum: ['hoover'], trash: ['garbage', 'rubbish'],
  garbage: ['trash'], sneakers: ['shoes'], perfume: ['fragrance', 'parfum'], cologne: ['fragrance'], tshirt: ['tee'], tee: ['tshirt'],
  ps5: ['playstation'], ps4: ['playstation'], playstation: ['ps5', 'ps4'], aubergine: ['eggplant'], eggplant: ['aubergine'], zucchini: ['courgette'], courgette: ['zucchini'],
  cilantro: ['coriander'], coriander: ['cilantro'], chip: ['crisp'], crisp: ['chip'],
};
const SYN = new Map();
for (const [k, vs] of Object.entries(SYNONYMS)) SYN.set(normalizeWord(k), vs.map((v) => FOLD(v)));

// ------------------------------------------------------- synonyms for FINDING
// Free order item 2 (Dec 23, 2026): the pairs above used to be used only by
// the junk floor, so a "couch" search could never retrieve rows titled
// "sofa". synonymWords gives the single-word raw forms a query word may be
// written as (index retrieval adds them to that word's group); synonymQueries
// gives the whole query re-said with each synonym (the index ranks those too,
// after the literal words, through the same strict verdict — the relevance
// floor, department guard and whole-item gate still judge every row).
export function synonymWords(word) {
  const out = [];
  for (const v of SYNONYMS[String(word || '').toLowerCase()] || SYNONYMS[normalizeWord(word)] || []) if (!/\s/.test(v) && !out.includes(v)) out.push(v);
  return out;
}
export function synonymQueries(query, max = 2) {
  const toks = String(query || '').split(/\s+/).filter(Boolean);
  const out = [];
  for (let i = 0; i < toks.length && out.length < max; i++) {
    const raw = toks[i].toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!raw) continue;
    const alts = SYNONYMS[raw] || SYNONYMS[normalizeWord(raw)] || [];
    for (const a of alts) {
      if (out.length >= max) break;
      // keep the spoken number: "couches" -> "sofas"
      const plural = /s$/.test(raw) && !/s$/.test(a) && !/\s/.test(a) ? (/(s|x|ch|sh)$/.test(a) ? a + 'es' : a + 's') : a;
      const q = toks.slice(0, i).concat([plural], toks.slice(i + 1)).join(' ');
      if (!out.includes(q) && q !== query) out.push(q);
    }
  }
  return out;
}

// ------------------------------------------------------- typo fix (general)
// Free order item 1 (Dec 23, 2026): the D1 repair only ran when NOTHING was
// found and only when the first 3 letters were right, so "soks" never became
// "socks". This is a general repair from the shopping vocabulary itself (the
// department lexicon, the synonym pairs, the item kinds and the category
// vocabulary — words, never per-item fixes). Guards against a wrong word:
//  - only a word we do NOT know (any lexicon/synonym/brand/colour/size/filler
//    word is never touched), 4+ letters, letters only;
//  - the caller says whether the literal word exists in the catalog rows it
//    has (opts.present): a word the catalog uses is real and never "fixed";
//  - 1 letter off (2 from 7 letters), same first letter;
//  - exactly ONE closest vocabulary word — two equally close words
//    ("bols": bolt / bowl) is ambiguous and nothing is changed.
const TYPO_VOCAB = new Map();   // stem -> Set(raw forms)
const addVocab = (raw) => {
  for (const w of String(raw || '').toLowerCase().split(/[^a-z]+/)) {
    if (w.length < 3) continue;
    const s = normalizeWord(w);
    if (!TYPO_VOCAB.has(s)) TYPO_VOCAB.set(s, new Set());
    TYPO_VOCAB.get(s).add(w);
  }
};
for (const k of Object.keys(L)) addVocab(k);
for (const [k, vs] of Object.entries(SYNONYMS)) { addVocab(k); vs.forEach(addVocab); }
for (const n of CATEGORY_VOCABULARY) { (n.names || []).forEach(addVocab); (n.keywords || []).forEach(addVocab); }
// Words a shopper says that are not product words (never corrected, never targets).
const COMMON_WORDS = new Set(('with from that this these those have want need like find show look give more less very much many some your their about after again also back best both each even ever every good great here just last long made make more most only over same should than then there they thing think time used well what when where which while will would year your ' +
  'lamb veal duck crab lobster quinoa oyster clam squid kiwi plum figs dates fig date tart vape vapes bong mops ' +
  'kosher organic vegan halal gluten free sugar diet light lite fresh frozen dried canned whole sliced diced ground mini mega ultra super plus pro max wide slim fit tall short petite plus regular').split(' '));
let PROTECT = null;
function protectedWord(raw, stem) {
  if (!PROTECT) {
    PROTECT = new Set([...COMMON_WORDS, ...QUERY_SKIP, ...FLOOR_SKIP, ...Object.keys(COLOR_BASE), ...Object.values(COLOR_BASE), ...MATERIALS, ...Object.keys(SIZE_NAMES), ...Object.values(SIZE_NAMES)].map((x) => String(x).toLowerCase()));
    const w = WI();
    if (w) for (const b of [...(w.MULTI_BRANDS || []), ...(w.SINGLE_BRANDS || [])]) for (const x of String(b).split(' ')) if (x) PROTECT.add(x);
  }
  if (PROTECT.has(raw) || PROTECT.has(stem)) return true;
  if (TYPO_VOCAB.has(stem)) return true;
  return isKnownWord(raw);
}
function maxEdits(n) { return n <= 3 ? 0 : n <= 6 ? 1 : 2; }
// The one vocabulary word a typed/heard word is a typo of, or null.
export function typoWord(raw) {
  const r = String(raw || '').toLowerCase();
  if (!/^[a-z]{4,}$/.test(r)) return null;
  const stem = normalizeWord(r);
  if (protectedWord(r, stem)) return null;
  const lim = maxEdits(r.length);
  let best = Infinity, bestStems = new Set(), bestForm = null;
  for (const [s, forms] of TYPO_VOCAB) {
    if (s[0] !== r[0] || Math.abs(s.length - stem.length) > 2) continue;
    for (const f of forms) {
      const d = editDistance(r, f);
      if (d > lim) continue;
      if (d < best) { best = d; bestStems = new Set([s]); bestForm = f; }
      else if (d === best) {
        bestStems.add(s);
        // same stem, prefer the form that keeps the spoken number ("soks" -> "socks")
        if (s === normalizeWord(bestForm) && /s$/.test(r) === /s$/.test(f) && /s$/.test(r) !== /s$/.test(bestForm)) bestForm = f;
      }
    }
  }
  if (!bestForm || bestStems.size !== 1) return null;
  return bestForm;
}
// The query with its typo words repaired: { query, fixes:[{from,to}] }, query
// null when nothing changed. opts.present(raw, stem) -> true when the catalog
// rows in hand use that literal word (then it is real, never changed).
export function typoFixQuery(query, opts = {}) {
  const toks = String(query || '').split(/(\s+)/);
  const fixes = [];
  const out = toks.map((t) => {
    if (/^\s*$/.test(t)) return t;
    const raw = t.toLowerCase().replace(/[^a-z]/g, '');
    if (raw !== t.toLowerCase()) return t;   // keep numbers, punctuation, sizes as they are
    const to = typoWord(raw);
    if (!to) return t;
    if (opts.present && opts.present(raw, normalizeWord(raw))) return t;
    fixes.push({ from: raw, to });
    return to;
  });
  return { query: fixes.length ? out.join('') : null, fixes };
}
// opts.present for a list of products: the literal word is in any title.
export function presentInProducts(products) {
  let set = null;
  return (raw, stem) => {
    if (!set) { set = new Set(); for (const p of products || []) for (const w of wordsOf((p && (p.title || p.name)) || '')) set.add(w); }
    return set.has(stem) || set.has(normalizeWord(raw));
  };
}

// ------------------------------------------------------- relevance floor
// Words of open requests: people, occasions, generic asks. Known, so a query
// made of them is not treated as nonsense.
const OPEN_WORDS = new Set('dad,mom,mother,father,wife,husband,son,daughter,kid,kids,child,children,baby,grandma,grandpa,teacher,friend,boyfriend,girlfriend,him,her,them,gift,gifts,present,birthday,christmas,hanukkah,anniversary,wedding,graduation,valentine,holiday,something,anything,thing,stuff,cheap,best,popular,new,deal,deals,sale,under,dollar,dollars,price,store,nearby,near,local,today,fast,delivery,pickup,brand,quality,good,nice,cute,cool,warm,cold,hot,summer,winter,spring,fall,school,work,office,travel,trip,home,outdoor,indoor,keep,help,use,using'.split(',').map(normalizeWord));
export function isKnownWord(w) {
  const f = normalizeWord(w);
  if (!f) return false;
  if (OPEN_WORDS.has(f) || SYN.has(f) || AMB.has(f) || LEX.has(f)) return true;
  if (!KNOWN_PARTS) { KNOWN_PARTS = new Set(); for (const k of LEX.keys()) for (const x of k.split(' ')) KNOWN_PARTS.add(x); }
  return KNOWN_PARTS.has(f);
}
let KNOWN_PARTS = null;

const FLOOR_SKIP = new Set([...QUERY_SKIP, ...['make', 'bake', 'cook', 'recipe', 'ingredient', 'thing', 'stuff', 'something', 'item', 'product', 'kind', 'type', 'brand'].map(normalizeWord)]);
export function contentWordsOf(query) { return Array.from(new Set(wordsOf(query).filter((w) => w.length > 1 && !FLOOR_SKIP.has(w) && !/^\d+$/.test(w)))); }

// How well a product's own text matches the query words, field by field:
// title 3, brand/attributes 2, category/description 1 (the advice file's
// title > attributes > description). A word counts when it matches a title
// token exactly, as a synonym, inside a compound ("necktie" holds "tie"), or
// within typo distance.
export function fieldMatch(product, query) {
  const words = contentWordsOf(query);
  const p = product || {};
  const fields = [
    [3, wordsOf(p.title || p.name || '')],
    [2, wordsOf([p.brand, p.color, p.size, p.short_name].filter(Boolean).join(' '))],
    [1, wordsOf([p.category, p.productType, p.description, p.snippet].filter((x) => typeof x === 'string').join(' '))],
  ];
  let points = 0, titleHits = 0, anyHits = 0;
  for (const qw of words) {
    const alts = [qw, ...(SYN.get(qw) || [])];
    let best = 0;
    for (const [pts, toks] of fields) {
      if (pts <= best) continue;
      const hit = toks.some((t) => alts.some((a) => {
        if (a.includes(' ')) return false;
        if (t === a) return true;
        if (a.length >= 3 && t.length > a.length && t.endsWith(a)) return true;   // compound: necktie / tie, saucepan / pan
        if (a.length >= 5 && t.length >= 5 && typoClose(t, a)) return true;
        return false;
      }) || alts.some((a) => a.includes(' ') && (' ' + toks.join(' ') + ' ').includes(' ' + a + ' ')));
      if (hit) best = pts;
    }
    if (best) { anyHits++; points += best; if (best === 3) titleHits++; }
  }
  return { points, titleHits, anyHits, words: words.length };
}

// The floor: a product passes when its own text matches at least one query
// word (any field), or — for a query with a clear department — when it sits
// in that department (model-named feed rows like "Tree Breezer" filed under
// Shoes never say the query word). Everything else is junk and is dropped,
// so a nonsense query ends with nothing, never a random list. Survivors are
// re-ordered stably: title matches first, then other-field matches, then
// department-only — inside each tier the existing order is untouched.
// Test 137 (Nati: "junk filter NEVER skipped"): the floor for an open
// request with no department ("gift for wife", "something for my dad").
// The web search reads the request's meaning, so its rows stay. A CATALOG
// row (feed / label) was matched only by words, so it stays only when its
// title shares a query word or it is a recognizable product (a known
// department). A row that is neither ("S.O.N.A.R. - Submarine Operators Not
// Actually Ready Global") is junk. Rows of a known kind come first.
export function isOpenRequest(query) {
  const words = contentWordsOf(query);
  return words.length > 0 && words.every((w) => OPEN_WORDS.has(w) || OPEN_GENERIC.has(w));
}
// "gift" / "present" / "something" in a title is no evidence for an open
// request (every gift card says "gift"); people words ("mom") still count.
const OPEN_GENERIC = new Set('gift,gifts,present,presents,something,anything,thing,things,stuff,idea,ideas,best,good,nice,cute,cool,popular,new,cheap'.split(',').map(normalizeWord));
// Digital game codes / keys (S.O.N.A.R. "... Global", Steam / Roblox gift
// card codes): never an answer to an open request unless gaming was asked.
const DIGITAL_CODE = /\b(steam|xbox|playstation|psn|nintendo|eshop|roblox|fortnite|v-?bucks|gamivo|dlc|cd[ -]?key|game key|gift code|wallet code|activation code)\b|\bglobal\s*$|\bgift ?card\b.*(\b(usd|eur|gbp|pln|aud|cad|nzd|chf|sek|nok|try|brl|inr|jpy|mxn|dkk|kr|coins?|ncoins|points|credits|gems|robux)\b|[€£¥₹]|zł)/i;
const GAMING_ASK = /\b(game|games|gamer|gaming|video ?games?|console|steam|xbox|playstation|nintendo|switch|roblox|fortnite|pc)\b/i;
export function openFloor(products, query) {
  const list = Array.isArray(products) ? products : [];
  const known = [], unknown = [], dropped = [];
  const gaming = GAMING_ASK.test(String(query || ''));
  const evidence = contentWordsOf(query).filter((w) => !OPEN_GENERIC.has(w)).join(' ');
  for (const p of list) {
    const catalog = !!(p && (p.source === 'feed' || p.label));
    const title = String((p && (p.title || p.name)) || '');
    if (!gaming && DIGITAL_CODE.test(title)) { dropped.push({ title: title.slice(0, 80), why: 'open_digital_code' }); continue; }
    const pd = departmentOfProduct(p);
    if (pd.dept) { known.push(p); continue; }
    if (evidence && fieldMatch(p, evidence).titleHits > 0) { known.push(p); continue; }
    if (catalog) { dropped.push({ title: String((p && p.title) || '').slice(0, 80), why: 'open_catalog_unknown' }); continue; }
    unknown.push(p);
  }
  return { kept: known.concat(unknown), dropped, applied: true, open: true };
}
export function relevanceFloor(products, query, opts = {}) {
  const list = Array.isArray(products) ? products : [];
  const qd = opts.queryDept || queryDepartment(query, opts);
  const words = contentWordsOf(query);
  if (!words.length) return { kept: list.slice(), dropped: [], applied: false };
  // A query with no department is judged only when NONE of its words is a
  // known shopping word (a nonsense or mis-heard query: "blorf zibble") —
  // open requests ("something for my dad") rely on the web search's own
  // reading — but (test 137, gift video: S.O.N.A.R. game key for "gift for
  // wife") the junk filter is never skipped: openFloor still judges the
  // catalog rows, which were matched by words, not by meaning.
  if (!qd.dept && !(qd.allowed || []).length && words.some(isKnownWord)) return openFloor(list, query);
  const tiers = [[], [], []];
  const dropped = [];
  for (const p of list) {
    const m = fieldMatch(p, query);
    if (m.titleHits > 0) { tiers[0].push(p); continue; }
    if (m.anyHits > 0) { tiers[1].push([m.points, tiers[1].length, p]); continue; }
    if (qd.dept) {
      const pd = departmentOfProduct(p);
      if (pd.dept && qd.allowed.includes(pd.dept)) { tiers[2].push(p); continue; }
    }
    dropped.push({ title: String((p && p.title) || '').slice(0, 80) });
  }
  // Brand/attribute matches (2 points a word) before category/description
  // matches (1 point); equal points keep their existing order.
  const mid = tiers[1].sort((x, y) => (y[0] - x[0]) || (x[1] - y[1])).map((x) => x[2]);
  return { kept: tiers[0].concat(mid, tiers[2]), dropped, applied: true };
}

// ------------------------------------------------------- intent router
// Deterministic, no model call. Returns { intent, dish?, items?: [{query,
// department}], department? }. intent: buy_item (default when unsure) /
// make_recipe (a dish, a project or an occasion -> its parts) / broad (a
// bare category the existing type question handles) / question.

// Dish families: the base ingredients of a family; a food word in front of
// the family word ("banana" cake, "chicken" soup) is added first, so one
// table covers every flavour without a list of dishes. Up to 8 items.
const DISH_FAMILIES = {
  cake: ['flour', 'sugar', 'eggs', 'butter', 'baking powder', 'vanilla extract', 'milk'],
  cupcake: ['flour', 'sugar', 'eggs', 'butter', 'baking powder', 'cupcake liners', 'frosting'],
  cheesecake: ['cream cheese', 'sugar', 'eggs', 'graham crackers', 'butter', 'sour cream', 'vanilla extract'],
  cookie: ['flour', 'sugar', 'brown sugar', 'butter', 'eggs', 'baking soda', 'vanilla extract'],
  brownie: ['cocoa powder', 'sugar', 'butter', 'eggs', 'flour', 'vanilla extract'],
  muffin: ['flour', 'sugar', 'eggs', 'milk', 'butter', 'baking powder'],
  bread: ['flour', 'yeast', 'salt', 'sugar', 'butter'],
  quickbread: ['flour', 'sugar', 'eggs', 'butter', 'baking soda', 'salt'],
  pancake: ['flour', 'milk', 'eggs', 'baking powder', 'sugar', 'butter', 'maple syrup'],
  waffle: ['flour', 'milk', 'eggs', 'baking powder', 'sugar', 'butter', 'maple syrup'],
  pie: ['pie crust', 'sugar', 'butter', 'flour', 'eggs', 'cinnamon'],
  pizza: ['pizza dough', 'pizza sauce', 'mozzarella cheese', 'olive oil'],
  lasagna: ['lasagna noodles', 'ricotta', 'mozzarella cheese', 'ground beef', 'tomato sauce', 'parmesan'],
  spaghetti: ['spaghetti', 'tomato sauce', 'ground beef', 'garlic', 'onion', 'parmesan'],
  pasta: ['pasta', 'pasta sauce', 'garlic', 'olive oil', 'parmesan'],
  'mac and cheese': ['elbow macaroni', 'cheddar cheese', 'milk', 'butter', 'flour'],
  soup: ['broth', 'onion', 'carrots', 'celery', 'garlic'],
  salad: ['lettuce', 'tomatoes', 'cucumber', 'salad dressing'],
  smoothie: ['frozen fruit', 'yogurt', 'milk', 'honey'],
  taco: ['taco shells', 'ground beef', 'taco seasoning', 'lettuce', 'tomatoes', 'cheddar cheese', 'salsa', 'sour cream'],
  burger: ['ground beef', 'hamburger buns', 'cheese', 'lettuce', 'tomatoes', 'ketchup'],
  omelette: ['eggs', 'milk', 'butter', 'cheese'],
  omelet: ['eggs', 'milk', 'butter', 'cheese'],
  'stir fry': ['rice', 'soy sauce', 'frozen vegetables', 'garlic', 'ginger', 'vegetable oil'],
  curry: ['curry paste', 'coconut milk', 'rice', 'onion', 'garlic'],
  chili: ['ground beef', 'kidney beans', 'diced tomatoes', 'chili powder', 'onion', 'garlic'],
  sandwich: ['bread', 'mayonnaise', 'lettuce', 'cheese'],
  guacamole: ['avocados', 'limes', 'onion', 'cilantro', 'tomatoes', 'salt'],
  hummus: ['chickpeas', 'tahini', 'lemons', 'garlic', 'olive oil'],
  lemonade: ['lemons', 'sugar'],
  'fried rice': ['rice', 'eggs', 'soy sauce', 'frozen vegetables', 'vegetable oil'],
};
// Every dish family is a food word too ("lasagna", "stir fry").
for (const k of Object.keys(DISH_FAMILIES)) { const f = FOLD(k); if (f && !LEX.has(f)) { LEX.set(f, 'food'); MAX_PHRASE = Math.max(MAX_PHRASE, f.split(' ').length); } }
const FAMILY_KEYS = Object.keys(DISH_FAMILIES).map((k) => [FOLD(k), k]).sort((a, b) => b[0].split(' ').length - a[0].split(' ').length);

// Projects and occasions: the parts, each with its own department.
const PROJECTS = [
  { re: /\bpaint(ing)?\b.*\b(room|wall|walls|bedroom|kitchen|house|ceiling|fence)\b/, label: 'painting', items: [['interior paint', 'tools'], ['paint roller', 'tools'], ['paint brushes', 'tools'], ['painters tape', 'tools'], ['drop cloth', 'tools'], ['paint tray', 'tools']] },
  { re: /\b(fix|repair|stop)\b.*\b(leaky|leaking|dripping)?\s*(faucet|tap)\b/, label: 'fixing a leaky faucet', items: [['faucet washers', 'tools'], ['plumbers tape', 'tools'], ['adjustable wrench', 'tools'], ['faucet cartridge', 'tools']] },
  { re: /\bunclog\b|\b(clogged|blocked) (drain|sink|toilet)\b/, label: 'unclogging a drain', items: [['plunger', 'tools'], ['drain snake', 'tools'], ['drain cleaner', 'cleaning']] },
  { re: /\bhang(ing)?\b.*\b(picture|pictures|shelf|shelves|mirror|art)\b/, label: 'hanging it', items: [['picture hanging kit', 'tools'], ['level', 'tools'], ['wall anchors', 'tools'], ['drill', 'tools']] },
  { re: /\b(plant|start|grow)(ing)?\b.*\b(garden|vegetables|vegetable garden|herbs|herb garden)\b/, label: 'a garden', items: [['potting soil', 'garden'], ['seeds', 'garden'], ['garden trowel', 'garden'], ['gardening gloves', 'garden'], ['watering can', 'garden'], ['planters', 'garden']] },
  { re: /\bbirthday party\b|\bthrow(ing)? a (birthday )?party\b|\bparty for (my|a|our)\b/, label: 'a birthday party', items: [['balloons', 'party'], ['birthday candles', 'party'], ['party plates', 'party'], ['napkins', 'party'], ['party cups', 'party'], ['birthday banner', 'party'], ['party favors', 'party']] },
  { re: /\bbaby shower\b/, label: 'a baby shower', items: [['baby shower decorations', 'party'], ['party plates', 'party'], ['napkins', 'party'], ['party cups', 'party'], ['gift bags', 'party']] },
  { re: /\bback to school\b|\bschool supplies\b/, label: 'back to school', items: [['backpack', 'clothing'], ['notebooks', 'office'], ['pencils', 'office'], ['pens', 'office'], ['binders', 'office'], ['lunch box', 'kitchen']] },
  { re: /\b(go(ing)?|a|for a|for my)\s+camping\b|\bcamping trip\b/, label: 'a camping trip', items: [['tent', 'sports'], ['sleeping bag', 'sports'], ['camping stove', 'sports'], ['lantern', 'sports'], ['cooler', 'sports'], ['flashlight', 'tools']] },
  { re: /\bpicnic\b/, label: 'a picnic', items: [['picnic blanket', 'home'], ['cooler', 'sports'], ['paper plates', 'party'], ['napkins', 'party'], ['plastic cups', 'party']] },
  { re: /\bbeach (day|trip)\b|\b(going|go) to the beach\b/, label: 'a beach day', items: [['beach towel', 'home'], ['sunscreen', 'beauty'], ['beach umbrella', 'garden'], ['cooler', 'sports']] },
  { re: /\bnew ?born\b.*\b(need|essentials|stuff)\b|\b(having|expecting) a baby\b|\bnew baby\b/, label: 'a new baby', items: [['diapers', 'baby'], ['baby wipes', 'baby'], ['baby bottles', 'baby'], ['onesies', 'baby'], ['swaddle', 'baby']] },
];

const RECIPE_VERB = /\b(make|making|bake|baking|cook|cooking|prepare|preparing|whip up|i'?m making|im making)\b/;
const RECIPE_ASK = /\b(recipe|recipes|ingredients?)\s+(for|to make|of)\b|\bwhat (do )?i need (to make|for (a |an |the |some )?)\b|\b(stuff|everything|things) (for|to make) (a |an |the |some )?\b/;
const QUESTION = /^(what|how|why|when|where|which|who|whose|is|are|does|do|did|can|could|should|would|will)\b/;
const NOT_DISH = /\b(make|making) (a |an |the )?(bed|reservation|appointment|call|list|payment|purchase|return|order|decision|difference|money|room|space|copy|change|wish)\b/;

function stripLead(text) {
  return String(text || '').toLowerCase()
    .replace(/[^\p{L}\p{N}' ]+/gu, ' ')
    .replace(/\b(i|we)\s*(want|need|would like|wanna|am going|'m going|m going|are going)\s*(to)?\b/g, ' ')
    .replace(/\b(help me|can you|could you|please|let'?s|lets|for me|tonight|today|tomorrow|this weekend|for dinner|for breakfast|for lunch|for dessert|from scratch|homemade|at home)\b/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

// The dish named after the recipe verb/ask, or null.
function dishAfter(text) {
  const t = stripLead(text);
  let m = t.match(/\b(?:recipes?|ingredients?)\s+(?:for|to make|of)\s+(.+)$/) ||
          t.match(/\bwhat (?:do )?i need (?:to make|for)\s+(.+)$/) ||
          t.match(/\b(?:stuff|everything|things) (?:for|to make)\s+(.+)$/) ||
          t.match(/\b(?:make|making|bake|baking|cook|cooking|prepare|preparing|whip up)\s+(.+)$/);
  if (!m) return null;
  let d = m[1].replace(/^(a|an|the|some|my|our|homemade)\s+/, '').replace(/\s+(please|now|tonight|today)$/, '').trim();
  return d || null;
}

export function expandRecipe(dish) {
  const w = wordsOf(dish);
  if (!w.length) return null;
  const joined = w.join(' ');
  let family = null, famAt = -1, famLen = 0;
  for (const [fk, key] of FAMILY_KEYS) {
    const i = (' ' + joined + ' ').indexOf(' ' + fk + ' ');
    if (i >= 0) { family = key; famLen = fk.split(' ').length; famAt = joined.slice(0, i).split(' ').filter(Boolean).length; break; }
  }
  if (!family) return null;
  // Named food words in front of the family word ("banana", "chocolate
  // chip", "chicken noodle"): added first, as the cook would buy them.
  const mods = [];
  const before = w.slice(0, famAt);
  const after = w.slice(famAt + famLen);
  const withPart = after[0] === 'with' ? after.slice(1) : [];
  for (const h of lexiconHits(before).concat(lexiconHits(withPart))) {
    // In a dish, a word that may be food is food ("apple" pie).
    if (h.dept !== 'food' && !(h.ambig && h.ambig.includes('food'))) continue;
    let q = SAY.get(h.phrase) || h.phrase;
    // A fruit/veg named once is bought as the fruit ("banana" -> "bananas").
    if (/^(banana|apple|lemon|lime|orange|strawberry|blueberry|raspberry|cherry|peach|pear|carrot|zucchini|pumpkin|avocado|mango|pineapple|tomato|potato|onion)$/.test(q)) q = q === 'cherry' ? 'cherries' : q === 'strawberry' ? 'strawberries' : q === 'blueberry' ? 'blueberries' : q === 'raspberry' ? 'raspberries' : q === 'peach' ? 'peaches' : q === 'tomato' ? 'tomatoes' : q === 'potato' ? 'potatoes' : q + 's';
    if (q === 'chocolate') q = 'chocolate chips';
    mods.push(q);
  }
  // A bread named after a fruit or vegetable is a quick bread (banana bread).
  let base = DISH_FAMILIES[family];
  if (family === 'bread' && mods.length) base = DISH_FAMILIES.quickbread;
  const out = [];
  for (const q of [...mods, ...base]) if (!out.includes(q)) out.push(q);
  return { family, ingredients: out.slice(0, 8) };
}

export function routeIntent(text, opts = {}) {
  const raw = String(text || '').trim();
  const lower = raw.toLowerCase();
  if (!raw) return { intent: 'buy_item' };
  // Projects and occasions first (they name their own verbs).
  for (const p of PROJECTS) {
    if (p.re.test(lower)) {
      return { intent: 'make_recipe', kind: 'project', dish: p.label, items: p.items.map(([q, d]) => ({ query: q, department: d })) };
    }
  }
  // A recipe verb that is part of a product name ("cooking oil", "baking
  // soda", "baking sheet") is a product, not a request to cook.
  const ww = wordsOf(lower);
  const verbInProduct = lexiconHits(ww).some((h) => h.end - h.start > 1 && ww.slice(h.start, h.end).some((x) => /^(make|making|bake|baking|cook|cooking|prepare|preparing)$/.test(x)));
  const asksRecipe = !verbInProduct && (RECIPE_ASK.test(lower) || (RECIPE_VERB.test(lower) && !NOT_DISH.test(lower)));
  if (asksRecipe) {
    const dish = dishAfter(lower);
    if (dish) {
      const ex = expandRecipe(dish);
      if (ex) return { intent: 'make_recipe', kind: 'recipe', dish, family: ex.family, items: ex.ingredients.map((q) => ({ query: q, department: 'food' })), department: 'food' };
      // A dish we have no family for: still food — searched as a food item
      // inside the food department, never anything else.
      const qd = queryDepartment(dish);
      if (qd.dept === 'food' || (qd.depts || []).includes('food')) return { intent: 'make_recipe', kind: 'recipe', dish, family: null, items: [{ query: dish, department: 'food' }], department: 'food' };
    }
  }
  if (QUESTION.test(lower)) return { intent: 'question' };
  if (opts.isBroad && opts.isBroad(raw)) return { intent: 'broad' };
  return { intent: 'buy_item' };
}

// One spoken line for an expansion, said before the per-item results.
export function recipeIntro(route) {
  if (!route || route.intent !== 'make_recipe') return '';
  const n = (route.items || []).length;
  if (route.kind === 'project') return 'For ' + route.dish + ', I looked for ' + n + ' things you may need.';
  // Test 137 (Nati: "speak ingredient list then results"): a recipe names its
  // ingredients first, in plain words, then each one's results follow.
  const names = (route.items || []).map((i) => String((i && i.query) || '').trim()).filter(Boolean);
  if (names.length >= 2) return 'For ' + route.dish + ' you need ' + names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] + '. Here is what I found.';
  return 'For ' + route.dish + ', I looked for the main ingredients.';
}

// Test 137: the AI names a dish's ingredients itself (any dish, any
// language), sent as one list + the dish name. Each ingredient is searched
// in its own department (food unless the word clearly reads otherwise — a
// "cake pan" stays kitchen), up to 8, all at once. Returns a make_recipe
// route like routeIntent's, or null when the list is empty.
export function recipeRouteFrom(dish, items) {
  const d = String(dish || '').replace(/[^\p{L}\p{N}' -]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  const list = [];
  for (const it of (Array.isArray(items) ? items : [])) {
    const q = String(it || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (q && !list.includes(q.toLowerCase())) list.push(q.toLowerCase());
  }
  if (!d || !list.length) return null;
  const out = list.slice(0, 8).map((q) => {
    let dept = 'food';
    try { const qd = queryDepartment(q); if (qd.clear && qd.dept && qd.dept !== 'food') dept = qd.dept; } catch (e) {}
    return { query: q, department: dept };
  });
  return { intent: 'make_recipe', kind: 'recipe', dish: d, family: null, items: out, department: 'food', from: 'ai' };
}

// Test 137 (banana cake video: "Tooth Gel Strawberry Banana" for bananas,
// "After Sun Milk" for milk, a rubber chicken for chicken): one general rule
// for a recipe INGREDIENT — a row that carries a word marking it as
// something you do not cook with (personal care, supplements, pet, toys,
// household, clothing) is dropped, unless the ingredient itself says that
// word. No brand or store list: the marker words describe kinds of product.
// Nothing left -> the caller's thin/whole-web path, never the junk.
const NOT_COOKING = new Set(('tooth,toothpaste,gel,lotion,cleansing,cleanser,shampoo,conditioner,serum,sunscreen,spf,soap,deodorant,lip,balm,mask,scrub,perfume,fragrance,scented,candle,cologne,moisturizer,moisturizing,facial,bath,massage,nail,makeup,cosmetic,' +
  'capsule,capsules,tablet,tablets,softgel,softgels,supplement,supplements,vitamin,vitamins,mg,mcg,probiotic,collagen,joint,cleanse,' +
  'dog,dogs,cat,cats,pet,pets,puppy,kitten,chew,chews,squeaky,litter,' +
  'toy,toys,rubber,plush,costume,squishy,slime,figure,game,novelty,prank,ornament,keychain,sticker,stickers,' +
  'detergent,cleaner,deodorizer,freshener,' +
  'shirt,shirts,socks,hat,mug,poster,print,necklace,earrings,charm,pendant,magic,prank,gag,novelty,replica,fake,collectible,collector,aliens,alien').split(',').map(normalizeWord));
// Two-word markers whose single words are real food words elsewhere ("sun-dried", "angel hair", "skin-on").
const NOT_COOKING_PAIRS = ['after sun', 'body wash', 'body butter', 'lean body', 'hair care', 'face cream', 'hand cream', 'skin care', 'air freshener', 'dish soap'].map((p) => wordsOf(p).join(' '));
export function ingredientGuard(products, ingredient) {
  const list = Array.isArray(products) ? products : [];
  const own = new Set(wordsOf(ingredient));
  const kept = [], dropped = [];
  for (const p of list) {
    const title = String((p && (p.title || p.name)) || '');
    const tw = wordsOf(title);
    const hit = tw.find((w) => NOT_COOKING.has(w) && !own.has(w)) || NOT_COOKING_PAIRS.find((pr) => (' ' + tw.join(' ') + ' ').includes(' ' + pr + ' '));
    if (hit) dropped.push({ title: title.slice(0, 80), marker: hit }); else kept.push(p);
  }
  return { kept, dropped };
}

// The honest nothing-found line (never a list of junk).
export function nothingFoundSay(query) {
  const q = String(query || '').trim().slice(0, 60);
  return q ? 'I couldn\'t find ' + q + '. Try saying it another way.' : 'I couldn\'t find that. Try saying it another way.';
}

// ------------------------------------------------------- phase 2: whole item
// Nati (Dec 22 evening): "Sam Edelman shoes size 10" read wrong items. The
// floor above keeps a product when ANY query word matches, so a Nike running
// shoe ("shoes") or a sock set (same department) passed. General rules:
// - a named brand must match: the brand's words in the product's title, brand,
//   store, short name or description (multi-word brands kept together);
// - the item kind must match when both sides name one (shoes never pass as
//   socks, a dress never passes for "dress shoes"; the LAST kind word of the
//   query is the item);
// - the size is a soft preference: rows that show the size come first, rows
//   that don't say a size stay (most listings don't put the size in the title);
// - nothing left -> the caller's honest nothing-found, never the junk.
const WI = () => globalThis.BAIN_WHOLEITEM || null;
const KINDS = {
  footwear: 'shoe shoes sneaker sneakers boot boots bootie booties sandal sandals heels loafer loafers slipper slippers clog clogs espadrille espadrilles moccasin moccasins cleats footwear stilettos',
  socks: 'sock socks hosiery stockings',
  bag: 'bag bags handbag handbags purse purses backpack backpacks tote totes wallet wallets',
  hat: 'hat hats beanie beanies',
  top: 'shirt shirts tshirt tee tees blouse blouses sweater sweaters hoodie hoodies sweatshirt sweatshirts polo',
  bottom: 'pants jeans trousers shorts leggings skirt skirts',
  dress: 'dress dresses gown gowns',
  outer: 'jacket jackets coat coats parka parkas blazer blazers',
  under: 'underwear bra bras boxers briefs panties',
  // Free order item 3 (Dec 23): the item-kind vocabulary widened past shoes and
  // tops, in every department (a kind is a product type; synonyms share one).
  tie: 'tie ties necktie neckties bowtie bowties',
  suit: 'suit suits tuxedo tuxedos',
  vest: 'vest vests waistcoat waistcoats',
  belt: 'belt belts',
  scarf: 'scarf scarves shawl shawls',
  glove: 'glove gloves mitten mittens',
  swim: 'swimsuit swimsuits bikini bikinis',
  sleep: 'pajamas pyjamas nightgown nightgowns',
  sofa: 'sofa sofas couch couches loveseat loveseats',
  table: 'table tables',
  chair: 'chair chairs stool stools',
  bed: 'bed beds',
  lamp: 'lamp lamps',
  desk: 'desk desks',
  pan: 'pan pans skillet skillets frypan frypans',
  pot: 'pot pots stockpot stockpots',
  knife: 'knife knives',
  plate: 'plate plates',
  bowl: 'bowl bowls',
  mug: 'mug mugs cup cups',
  phone: 'phone phones smartphone smartphones',
  tv: 'tv tvs television televisions',
  audio: 'headphone headphones earbud earbuds earphone earphones headset headsets',
  charger: 'charger chargers',
  cable: 'cable cables cord cords',
  speaker: 'speaker speakers soundbar soundbars',
  camera: 'camera cameras webcam webcams',
  laptop: 'laptop laptops',
  tablet: 'tablet tablets',
  shampoo: 'shampoo shampoos',
  conditioner: 'conditioner conditioners',
  perfume: 'perfume perfumes cologne colognes fragrance fragrances parfum',
  lipstick: 'lipstick lipsticks',
  mascara: 'mascara mascaras',
  doll: 'doll dolls',
  stroller: 'stroller strollers pram prams',
  crib: 'crib cribs bassinet bassinets',
  diaper: 'diaper diapers nappy nappies',
};
const KIND_OF = new Map();
for (const [k, ws] of Object.entries(KINDS)) for (const w of ws.split(' ')) KIND_OF.set(w, k);
function rawWords(t) { return String(t || '').toLowerCase().replace(/[\u2019']/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean); }
// Inside footwear, a named sort must match its sort ("boots" never reads a sandal);
// "shoes" / "footwear" take every sort.
const SUB = { boot: 'boot boots bootie booties', sandal: 'sandal sandals', sneaker: 'sneaker sneakers', slipper: 'slipper slippers', loafer: 'loafer loafers', heels: 'heels stilettos', clog: 'clog clogs' };
const SUB_OF = new Map();
for (const [k, ws] of Object.entries(SUB)) for (const w of ws.split(' ')) SUB_OF.set(w, k);
export function querySub(query) {
  const w = rawWords(query);
  for (let i = w.length - 1; i >= 0; i--) if (KIND_OF.has(w[i])) return SUB_OF.get(w[i]) || null;
  return null;
}
function productSubs(p) { const out = new Set(); for (const w of rawWords((p && (p.title || p.name)) || '')) if (SUB_OF.has(w)) out.add(SUB_OF.get(w)); return out; }
export function queryKind(query) {
  const w = rawWords(query);
  for (let i = w.length - 1; i >= 0; i--) if (KIND_OF.has(w[i])) return KIND_OF.get(w[i]);
  return null;
}
export function productKinds(p) {
  const out = new Set();
  for (const w of rawWords((p && (p.title || p.name)) || '')) if (KIND_OF.has(w)) out.add(KIND_OF.get(w));
  return out;
}
// The item word of the query (its head noun), for the piece-of-set rule.
export function queryHeadWord(query) { try { return parseQueryAttrs(String(query || '')).head || ''; } catch (e) { return ''; } }
export function queryBrand(query) { const w = WI(); return w ? w.brandIn(query) : ''; }
// Test 136 (option 6D, Nati's Dec 27 video 3: "black Nike" alone brought sunglasses):
// a request that is ONLY a brand plus a colour and/or who it is for ("black Nike",
// "red Adidas for men") names no item, so ONE short type question is asked before
// any search (a real doubt — the person can say "any" to search it as said). A
// brand alone ("Nike"), a brand + model ("Nike Air Max") or any item word searches
// at once. Pure; -> {item, options, question} | null.
const BO_GENDER = new Set(['men', 'mens', 'man', 'male', 'women', 'womens', 'woman', 'female', 'ladies', 'lady', 'kids', 'kid', 'boys', 'boy', 'girls', 'girl', 'unisex', 'for', 's']);
const BO_FILLER = new Set(['i', 'need', 'want', 'am', 'looking', 'find', 'me', 'search', 'show', 'get', 'buy', 'some', 'a', 'an', 'the', 'please', 'something', 'in', 'color', 'colour', 'dark', 'light', 'bright']);
export function brandOnlyClarify(query) {
  const raw = String(query || '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!raw || /\b(any|all|options?|whatever|anything)\b/.test(raw)) return null;
  const brand = queryBrand(raw); if (!brand) return null;
  const bwl = rawWords(brand);
  // a brand that is itself an item word ("apple watch", "apple") names the item: search as said
  try { const H = globalThis.BAIN_HEARING; if (H && H.isItem && H.isItem(bwl[bwl.length - 1])) return null; } catch (e) {}
  const bw = new Set(bwl);
  let color = false, gender = false;
  for (const w of raw.split(' ')) {
    if (bw.has(w) || BO_FILLER.has(w)) continue;
    if (COLOR_BASE && Object.prototype.hasOwnProperty.call(COLOR_BASE, w)) { color = true; continue; }
    if (BO_GENDER.has(w)) { if (w !== 'for' && w !== 's') gender = true; continue; }
    return null;   // any other word (an item, a model, a size) = search as said
  }
  if (!color && !gender) return null;   // the brand alone searches
  const item = raw.replace(/\b(i|need|want|am|looking|find|me|search|show|get|buy|some|please|something)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const options = [item + ' shoes', item + ' clothing', item + ' accessories'];
  return { item, options, question: 'What kind of ' + item + ' — shoes, clothing, or accessories?' };
}
export function productHasBrand(p, brand) {
  if (!brand) return true;
  const text = ' ' + rawWords([p.title, p.name, p.brand, p.store, p.seller, p.short_name, p.description, p.snippet].filter((x) => typeof x === 'string').join(' ')).join(' ') + ' ';
  const bw = rawWords(brand).filter((x) => x !== 'the' && x !== 'and');
  if (!bw.length) return true;
  if (text.indexOf(' ' + bw.join(' ') + ' ') >= 0) return true;
  if (text.replace(/ /g, '').indexOf(bw.join('')) >= 0) return true;   // "SamEdelman", "NewBalance"
  return bw.every((x) => text.indexOf(' ' + x + ' ') >= 0);
}
function sizeNum(query) { const w = WI(); const s = w ? w.sizeOf(query) : ''; return s ? s.replace(/^size /, '').split(' ')[0] : ''; }
function showsSize(p, n) {
  if (!n) return false;
  const esc = n.replace('.', '\\.');
  const re = new RegExp('(?:^|[^0-9.])(?:size|sz|us)?\\s*' + esc + '(?![0-9])', 'i');
  const sz = [p.size, Array.isArray(p.sizes) ? p.sizes.join(' ') : p.sizes].filter(Boolean).join(' ');
  return (sz && re.test(' ' + sz)) || new RegExp('\\b(?:size|sz)\\s*' + esc + '(?![0-9])', 'i').test(String(p.title || ''));
}
// ------------------------------------------------ free order item 3: a piece of a set
// Dec 23, 2026. "Mens Slim Fit Suit Blazer Pants Vest Tie" ends in "tie" with
// no "with" and no list word, so the old bundle rule took it as a tie — a $500
// suit read for "tie". General rule, every department, never one item:
// a product title is NOT the asked item when the item is only one piece of it:
//  (A) noun stack: the title ends in the item, and before it stand other
//      product nouns of the SAME department (or a neighbour) that are a
//      DIFFERENT kind — 3 or more, or 2 or more with a set signal (set, kit,
//      bundle, outfit, N piece). "Suit Blazer Pants Vest Tie" (4) is a suit;
//      "Hoodie Sweatshirt Jacket" (2, no set word) stays a jacket; "Dress
//      Shirt" / "Golf Polo Shirt" stay shirts.
//  (B) list part: the title splits on , & + and with / includes / including
//      into parts, the item heads a LATER part (not the first), that part is
//      short (the item with at most one more word, "matching"/colours not
//      counted), and an earlier part is headed by a different-kind product of
//      the same department: "Men's Suit + Matching Tie", "Dress Shirt and
//      Tie", "Suit, Vest, Pants and Tie", "Dining Table and Chair Set".
// Never a piece: the item leads the title ("Necktie and Pocket Square Set" is
// a tie), a closed compound of it ("Silk Necktie" is a tie), flavour or colour
// words in front ("Cookies and Cream Ice Cream", "Black & Decker Drill"), a
// department name ("Kitchen Table") or the same kind ("Running Sneaker Shoe").
const DEPT_NAME_WORDS = new Set('food,grocery,groceries,kitchen,home,furniture,appliance,cleaning,beauty,makeup,health,baby,infant,newborn,toddler,clothing,clothes,apparel,jewelry,electronics,electronic,toy,toys,sports,sport,fitness,gym,workout,tool,tools,garden,gardening,lawn,patio,automotive,car,auto,pet,pets,dog,cat,office,school,party,craft,crafts,decor,storage,outdoor,camping,golf,travel,bath,bathroom,bedroom,dining,wedding,birthday,christmas,halloween,gift'.split(',').map(normalizeWord));
const PIECE_SET_RE = /\b(?:sets?|kits?|bundles?|combos?|outfits?)\b|\b(?:[2-9]|1\d|20)(?!\d)\s*-?\s*(?:piece|pieces|pc|pcs)\b/i;
const PART_FILLER = new Set([...QUERY_SKIP, ...['matching', 'coordinating', 'coordinated', 'included', 'free', 'bonus', 'extra', 'spare', 'set', 'kit', 'bundle', 'combo', 'outfit', 'pair', 'pc', 'pcs', 'piece', 'pieces', 'slim', 'fit', 'classic', 'formal', 'skinny', 'solid'].map(normalizeWord)]);
function headWordMatch(raw, norm, head) {
  if (!head) return false;
  if (norm === head) return true;
  const r = String(raw || '').toLowerCase().replace(/[^a-z]/g, '');
  const h = String(head);
  const hs = [h]; if (/y$/.test(h)) hs.push(h.slice(0, -1) + 'ie');
  return hs.some((x) => x.length >= 3 && (r.endsWith(x) || r.endsWith(x + 's')) && r.length - x.length >= 3 && !/(ring|phone|case|board|light)s?$/.test(r));
}
function kindOfWord(raw, norm) { return KIND_OF.get(String(raw || '').toLowerCase()) || KIND_OF.get(norm) || null; }
// The product nouns in a word list: firm lexicon hits that are a product (not
// a flavour, a department name, a size or a colour).
function productHits(words) {
  return lexiconHits(words).filter((h) => h.dept && !(h.end - h.start === 1 && (DESCRIPTORS.has(h.phrase) || DEPT_NAME_WORDS.has(h.phrase))) && !QUERY_SKIP.has(h.phrase));
}
function deptsFor(head) {
  const d = LEX.get(head) || (AMB.get(head) || [])[0] || null;
  if (!d) return null;
  return new Set([d, ...(NEIGHBORS[d] || [])]);
}
function isPeer(hit, words, raws, head, headKind, allow) {
  if (!allow || !allow.has(hit.dept)) return false;
  for (let i = hit.start; i < hit.end; i++) if (headWordMatch(raws[i], words[i], head)) return false;
  const k = kindOfWord(raws[hit.end - 1], words[hit.end - 1]);
  if (k && headKind && k === headKind) return false;
  const syn = SYN.get(head) || [];
  if (syn.includes(hit.phrase)) return false;
  return true;
}
function partHeadIndex(words) {
  for (let i = words.length - 1; i >= 0; i--) {
    const w = words[i];
    if (!w || /^\d/.test(w) || PART_FILLER.has(w)) continue;
    return i;
  }
  return -1;
}
export function pieceOfSet(title, head) {
  const h = head ? normalizeWord(head) : '';
  if (!h || !title) return false;
  const allow = deptsFor(h);
  if (!allow) return false;   // an item word we cannot place: no rule (stays as before)
  const headKind = KIND_OF.get(h) || KIND_OF.get(String(head).toLowerCase()) || null;
  // the product part of the title: brackets and " - variant" / " | ..." tails dropped
  const s = String(title).replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').split(/\s+[-–—|]\s+|\s*\|\s*/)[0];
  // (B) list parts
  const parts = s.split(/\s*(?:,|&|\s\+\s|\band\b|\bwith\b|\bw\/|\bincludes?\b|\bincluding\b|\bplus\b(?=\s+(?:matching|a|an|free)\b))\s*/i).map((x) => x.trim()).filter(Boolean);
  if (parts.length >= 2) {
    const info = parts.map((p) => { const raws = tokenize(p); const words = raws.map(normalizeWord); return { raws, words, hi: partHeadIndex(words) }; });
    const at = info.findIndex((x) => x.hi >= 0 && headWordMatch(x.raws[x.hi], x.words[x.hi], h));
    const firstMention = info.findIndex((x) => x.words.some((w, i) => headWordMatch(x.raws[i], w, h)));
    if (at > 0 && firstMention === at) {
      const it = info[at];
      const extra = it.words.filter((w, i) => i !== it.hi && w && !/^\d/.test(w) && !PART_FILLER.has(w) && !DESCRIPTORS.has(w)).length;
      if (extra <= 1) {
        for (let k = 0; k < at; k++) {
          const p = info[k];
          if (p.hi < 0) continue;
          const hits = productHits(p.words).filter((x) => x.start <= p.hi && x.end > p.hi);
          if (hits.some((x) => isPeer(x, p.words, p.raws, h, headKind, allow))) return true;
        }
      }
    }
  }
  // (A) noun stack in the segment that ends in the item
  const raws = tokenize(s), words = raws.map(normalizeWord);
  const hi = partHeadIndex(words);
  if (hi < 0 || !headWordMatch(raws[hi], words[hi], h)) return false;
  const before = words.slice(0, hi);
  const hits = productHits(before).filter((x) => isPeer(x, before, raws.slice(0, hi), h, headKind, allow));
  const kinds = new Set(hits.map((x) => kindOfWord(raws[x.end - 1], before[x.end - 1]) || x.phrase));
  if (kinds.size >= 3) return true;
  if (kinds.size >= 2 && PIECE_SET_RE.test(s)) return true;
  return false;
}

export function wholeItemGate(products, query) {
  const list = Array.isArray(products) ? products : [];
  const brand = queryBrand(query), kind = queryKind(query), sub = querySub(query), n = sizeNum(query);
  const qhead = queryHeadWord(query);
  if (!brand && !kind && !n && !qhead) return { kept: list.slice(), dropped: [], brand: '', kind: null, applied: false };
  const kept = [], dropped = [];
  for (const p of list) {
    if (qhead && pieceOfSet((p && (p.title || p.name)) || '', qhead)) { dropped.push({ title: String((p && p.title) || '').slice(0, 80), why: 'piece-of-set' }); continue; }
    if (brand && !productHasBrand(p || {}, brand)) { dropped.push({ title: String((p && p.title) || '').slice(0, 80), why: 'brand' }); continue; }
    if (kind) { const ks = productKinds(p || {}); if (ks.size && !ks.has(kind)) { dropped.push({ title: String((p && p.title) || '').slice(0, 80), why: 'kind' }); continue; } }
    if (sub) { const ss = productSubs(p || {}); if (ss.size && !ss.has(sub)) { dropped.push({ title: String((p && p.title) || '').slice(0, 80), why: 'sort' }); continue; } }
    kept.push(p);
  }
  // size: a soft preference — rows showing the size first, the rest keep their order
  const out = n ? kept.filter((p) => showsSize(p, n)).concat(kept.filter((p) => !showsSize(p, n))) : kept;
  return { kept: out, dropped, brand, kind, size: n, applied: true };
}
// The honest line for a named brand that was not found.
export function nothingFoundBrandSay(query) {
  const b = queryBrand(query);
  const q = String(query || '').trim().slice(0, 60);
  return b ? 'I couldn\'t find ' + q + ' right now. I didn\'t find that brand in the stores I checked. Try another store, or say it another way.' : nothingFoundSay(query);
}

// ------------------------------------------------ free order items 4-5: hearing vocabulary
// The single shopping words the listeners should expect and the sound-alike
// matcher may land on (the same vocabulary the typo repair uses). The web
// hearvocab.js and Android HearingVocab.kt are GENERATED from this
// (ain-shop-shared/tools/make-hearing-vocab.mjs) so every platform hears with
// the same words.
export function hearingWords() {
  const out = new Set();
  for (const forms of TYPO_VOCAB.values()) for (const f of forms) if (/^[a-z]{3,}$/.test(f)) out.add(f);
  for (const ws of Object.values(KINDS)) for (const w of ws.split(' ')) if (/^[a-z]{3,}$/.test(w)) out.add(w);
  return [...out].sort();
}
// The item words worth a recognizer hint (one per kind, the plain plural/singular people say).
export function hintItemWords() { return Object.values(KINDS).map((ws) => ws.split(' ')[1] || ws.split(' ')[0]); }
// Words a shopper says that are not item words (never "corrected", never a sound-alike target).
export function hearingCommonWords() {
  const out = new Set();
  for (const x of [...COMMON_WORDS, ...OPEN_WORDS, ...Object.keys(COLOR_BASE), ...Object.values(COLOR_BASE), ...MATERIALS, ...Object.keys(SIZE_NAMES), ...Object.values(SIZE_NAMES)]) {
    const w = String(x).toLowerCase(); if (/^[a-z]{2,}$/.test(w)) out.add(w);
  }
  for (const x of QUERY_SKIP) if (/^[a-z]{2,}$/.test(x)) out.add(x);
  return [...out].sort();
}

// Free order item 5 (Dec 23): a search query whose brand or item word only
// SOUNDS like one we know ("sam edleman shoes", "addidas", "mens sox") is
// searched with the known words. Same rule as the phones (hearing.js); only
// words we do not know are changed, and only to ONE match.
export function soundFixQuery(query) {
  try { const H = globalThis.BAIN_HEARING; if (!H) return { query: null, changes: [] }; const r = H.soundFix(String(query || '')); return { query: r.changes.length ? r.text : null, changes: r.changes }; } catch (e) { return { query: null, changes: [] }; }
}
