import json, sys
DATE = r"\b(?:\d{5}|today|tonight|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|weekend|jan(?:uary)?|feb(?:ruary)?|march|april|may|june|july|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|\d{1,2}/\d{1,2})\b"
ZIP = r"\b\d{5}\b"
C = []
def cat(id, name, words, rules=None, ask=None, flags=None, not_=None, depts=None):
    c = {"id": id, "name": name, "words": words}
    if not_: c["not"] = not_
    if depts: c["depts"] = depts
    c["rules"] = rules or []
    if ask: c["ask"] = ask
    c["flags"] = flags or []
    C.append(c)
cat("travel", "travel", r"\b(?:hotels?|motels?|flights?|airfare|plane tickets?|airline tickets?|car rentals?|rental cars?|rent a car|cruises?|vacation packages?|book (?:a |my )?(?:room|trip|flight|hotel|vacation))\b",
    rules=[{"say": "cat_travel"}], flags=["no_booking"])
cat("photos", "photos", r"\b(?:photo ?prints?|print (?:my |our )?(?:photos?|pictures?)|upload (?:my |our )?(?:photos?|pictures?)|photo ?books?|photo ?albums?|picture frames?|photo frames?|frames? for (?:photos?|pictures?)|canvas prints?|digital frames?)\b",
    rules=[{"say": "cat_photos"}], flags=["no_upload"])
cat("pet", "pet", r"\b(?:dogs?|cats?|pupp(?:y|ies)|kittens?|pets?|fish tank|aquariums?|bird ?cages?|hamsters?|guinea pigs?|litter|kibble|leash(?:es)?|flea|heartworm|dewormer|cat tree|scratching post)\b",
    not_=r"\b(?:hot ?dogs?|cat ?eye|catsup|dog days|cat ?walk|cat5|cat6|cat ?burglar)\b",
    rules=[{"say": "cat_pet_med", "when": r"\b(?:flea|ticks?|heartworm|dewormer|medicines?|medications?|pills?|supplements?|vitamins?)\b"}], flags=["recall_check"])
cat("wedding", "wedding", r"\b(?:weddings?|bridal|brides?|bridesmaids?|groomsm[ae]n|grooms?|wedding (?:dress|gown|veil|favou?rs?|decorations?|invitations?|cake toppers?|guest books?|signs?)|veils?|engagement party|bachelorette|bachelor party|rehearsal dinner|unity candles?|ring bearer|flower girl)\b",
    not_=r"\b(?:wedding (?:rings?|bands?)|engagement rings?)\b",
    rules=[{"say": "cat_wedding"}], ask={"say": "cat_ask_date_zip", "unless": DATE}, flags=["arrive_by"])
cat("flowers", "live flowers", r"\b(?:flowers?|bouquets?|roses|tulips|lilies|floral arrangements?|corsages?|boutonnieres?|sympathy flowers|get well flowers)\b",
    not_=r"\b(?:seeds?|pots?|planters?|print|printed|pattern|dress|shirt|top|earrings?|necklace|vase|artificial|fake|faux|silk flowers?|dried|flower girl|wall flower|rose gold|rosewater|rose water|tulip skirt)\b",
    rules=[{"say": "cat_flowers"}], ask={"say": "cat_ask_date_zip", "unless": DATE}, flags=["perishable"])
cat("plants", "plants", r"\b(?:plants?|houseplants?|succulents?|cact(?:us|i)|ferns?|bonsai|seedlings?|monstera|pothos|orchids?|fiddle leaf|snake plant|saplings?|fruit trees?|shrubs?|bulbs? to plant)\b",
    not_=r"\b(?:plant[- ]based|power plant|(?:artificial|fake|faux) \w+|artificial|fake|faux|plant stands?|plant pots?|plant food|planters?)\b",
    rules=[{"say": "cat_plants"}], ask={"say": "cat_ask_zip", "unless": ZIP}, flags=["live_shipping"])
cat("judaica", "Judaica", r"\b(?:judaica|menorahs?|hanukkiahs?|mezuzahs?|mezuzot|mezuza|tallit|tallis|tefillin|kippahs?|kippot|yarmulkes?|shabbat|shabbos|kiddush|havdalah|seder|haggadahs?|siddurs?|challah|dreidels?|shofars?|tzitzit|torah|matzah|matzo|hanukkah|chanukah|passover|purim|sukkot|sukkah|etrog|lulav)\b",
    rules=[{"say": "cat_judaica"}], flags=["no_verdict_word"])
cat("lowvision", "aids for blind and low-vision users", r"\b(?:talking (?:watch(?:es)?|clocks?|scales?|thermometers?|calculators?|books?|labels?|glucose)|braille|white canes?|blind canes?|low[- ]vision|large print|magnif(?:ier|iers|ying glass(?:es)?)|tactile|bump dots|voice labels?|for (?:the )?blind|visually impaired|screen readers?)\b",
    rules=[{"say": "cat_lowvision"}], flags=["access_first"])
cat("pharmacy", "pharmacy", r"\b(?:medicines?|medications?|meds|pain relievers?|ibuprofen|acetaminophen|tylenol|advil|motrin|aspirin|naproxen|aleve|allergy (?:pills?|medicine|relief|tablets?)|antihistamines?|claritin|zyrtec|allegra|benadryl|cold medicine|cold and flu|flu medicine|cough (?:syrup|drops|medicine)|antacids?|tums|pepto|laxatives?|stool softeners?|eye drops|nasal sprays?|first aid|band-?aids?|bandages?|hydrocortisone|antibiotic ointment|neosporin|sleep aids?|pharmacy|prescriptions?|rx|antibiotics?|inhalers?|insulin|epipen)\b",
    rules=[{"say": "cat_rx", "when": r"\b(?:prescriptions?|rx|antibiotics?|inhalers?|insulin|epipen)\b"}, {"say": "cat_pharmacy"}], flags=["otc_only", "no_claims"])
cat("vitamins", "vitamins and supplements", r"\b(?:vitamins?|multivitamins?|supplements?|probiotics?|prebiotics?|fish oil|omega[- ]?3s?|collagen|protein powder|melatonin|magnesium|zinc|calcium|iron pills?|b12|biotin|elderberry|turmeric|ashwagandha|electrolytes?|creatine|gummies)\b",
    rules=[{"say": "cat_vitamins"}], flags=["otc_only", "no_claims"])
cat("eyeglasses", "eyeglasses and contacts", r"\b(?:eye ?glass(?:es)?|glasses frames?|frames for glasses|reading glasses|readers|sunglasses|sun glasses|blue light glasses|bifocals?|progressive lenses|contact lens(?:es)?|contacts lens|contact solution|lens solution|eyeglass (?:cases?|chains?|repair kits?)|prescription glasses|safety glasses|swim goggles? prescription)\b",
    not_=r"\b(?:wine glass(?:es)?|drinking glass(?:es)?|magnifying glass(?:es)?|shot glass(?:es)?|glass (?:jars?|bottles?|cups?)|card readers?|e-?readers?|kindle|readers digest)\b",
    rules=[{"say": "cat_eyeglasses"}], ask={"say": "cat_ask_reader_strength", "when": r"\b(?:reading glasses|readers|bifocals?)\b", "unless": r"(?:\+|plus )?\d(?:\.\d{1,2})?\b"}, flags=["no_claims", "rx_needed_for_lenses"])
cat("hearing", "hearing aids and hearing help", r"\b(?:hearing aids?|otc hearing|hearing amplifiers?|personal sound amplifiers?|psap|hearing aid batter(?:y|ies)|tv (?:listening|hearing) (?:devices?|systems?)|amplified (?:phones?|telephones?)|captioned phones?|loud ringers?|vibrating alarm clocks?|bed shaker|hearing protection|ear ?plugs?|earmuffs? for (?:noise|hearing)|ear wax removal|earwax)\b",
    rules=[{"say": "cat_hearing"}], flags=["no_claims", "fit_check"])
cat("mobility", "mobility aids", r"\b(?:walkers?|rollators?|knee (?:walkers?|scooters?)|canes?|quad canes?|wheelchairs?|transport chairs?|mobility scooters?|power chairs?|crutch(?:es)?|lift chairs?|stair ?lifts?|transfer (?:benches?|boards?)|shower chairs?|bath (?:benches?|seats?)|commodes?|raised toilet seats?|bed rails?|reachers?|grabber tools?|ramps? for wheelchairs?|wheelchair ramps?|threshold ramps?)\b",
    not_=r"\b(?:candy canes?|white canes?|blind canes?|baby walkers?|dog walkers?|cane sugar|sugar cane|cane (?:chairs?|furniture|baskets?)|moon walkers?)\b",
    rules=[{"say": "cat_mobility"}], flags=["no_claims", "fit_check", "weight_limit"])
cat("medical", "medical supplies", r"\b(?:blood pressure (?:monitor|cuff)s?|pulse oximeters?|oximeters?|glucose (?:meters?|monitors?)|test strips|knee braces?|back braces?|wrist braces?|ankle braces?|compression (?:socks|stockings|sleeves?)|heating pads?|ice packs?|pill (?:organizers?|boxes?|cases?|dispensers?)|incontinence|adult diapers?|nebulizers?|cpap|tens units?|stethoscopes?|covid tests?|pregnancy tests?|thermometers?|medical (?:supplies|equipment|alert)|gauze|medical tape|splints?|slings?|orthopedic|lancets?|syringes?)\b",
    rules=[{"say": "cat_health"}], flags=["otc_only", "no_claims"])
cat("baby", "baby", r"\b(?:baby|babies|infants?|newborns?|toddlers?|cribs?|bassinets?|car seats?|strollers?|high chairs?|diapers?|baby wipes|pacifiers?|onesies?|bibs?|playpens?|play yards?|baby monitors?|baby gates?|nursing|breast pumps?|formula|teethers?|swaddles?|bouncers?|baby carriers?|sippy cups?)\b",
    rules=[{"say": "cat_baby"}], flags=["recall_check"])
cat("collectibles", "collectibles", r"\b(?:collectibles?|collectable|trading cards?|pok[eé]mon cards?|baseball cards?|football cards?|basketball cards?|sports cards?|magic the gathering|mtg cards?|yu-?gi-?oh|booster (?:box(?:es)?|packs?)|graded cards?|psa \d+|funko(?: pops?)?|figurines?|memorabilia|autographed|signed (?:jersey|baseball|ball|photo|poster)|coin collecting|collectible coins?|silver (?:coins?|bullion|bars?|eagles?)|gold (?:coins?|bullion|bars?)|proof sets?|stamp collecting|postage stamps? collection|die-?cast collectible|limited edition)\b",
    rules=[{"say": "cat_collectibles"}], flags=["authentic_check"])
cat("hobbies", "hobbies", r"\b(?:hobby|hobbies|model (?:kits?|trains?|cars? kits?|airplanes? kits?|ships?|rockets?)|scale models?|train sets?|rc (?:planes?|airplanes?|helicopters?|boats?)|telescopes?|binoculars?|metal detectors?|magic (?:kits?|sets?|tricks?)|calligraphy|astronomy|birdwatching|ant farms?|rock tumblers?|soldering kits?|electronics kits?|lock ?picking sets?|kites?|juggling)\b",
    rules=[{"say": "cat_hobbies"}], flags=["age_check"])
cat("toys", "toys", r"\b(?:toys?|lego|legos|dolls?|action figures?|teddy bears?|plush(?:ies)?|stuffed animals?|puzzles?|jigsaws?|board games?|card games?|toy cars?|building blocks|blocks|playsets?|rc cars?|remote control cars?|kites?|yo-?yos?|slime|play-?doh|nerf|squishmallows?|barbie|hot wheels|dollhouses?)\b",
    rules=[{"say": "cat_toys"}], flags=["recall_check", "age_check"])
cat("auto", "auto", r"\b(?:brake pads?|brake rotors?|rotors|spark plugs?|wiper blades?|wipers|motor oil|engine oil|air filters? for (?:my |a )?car|oil filters?|cabin (?:air )?filters?|car batter(?:y|ies)|tires?|tyres?|headlights?|headlight bulbs?|tail ?lights?|alternators?|radiators?|serpentine belts?|floor mats?|seat covers?|dash ?cams?|jump starters?|tow straps?|trailer hitch(?:es)?|hitch|car parts?|auto parts?|truck parts?|car (?:cover|mirror|charger|wax|vacuum)s?|mufflers?|catalytic converters?|struts?|shocks|car)\b",
    not_=r"\b(?:toys?|car seats?|rc|remote control|hot wheels|matchbox|diecast|cartoon|carpet|card|cart|carry|care|career|carrot)\b",
    rules=[{"say": "cat_auto"}], ask={"say": "cat_ask_vehicle", "unless": r"(?:\b(?:19|20)\d{2}\b.*\b(?:toyota|honda|ford|chevy|chevrolet|nissan|jeep|dodge|ram|gmc|subaru|hyundai|kia|mazda|vw|volkswagen|bmw|mercedes|audi|lexus|tesla|buick|cadillac|chrysler|acura|infiniti|volvo|mitsubishi|lincoln|porsche|mini|camry|civic|corolla|accord|f-?150|silverado|wrangler)\b)|\buniversal\b"}, flags=["fit_check"])
cat("flooring", "flooring", r"\b(?:flooring|floor tiles?|tile flooring|laminate|vinyl plank|luxury vinyl|lvp|lvt|hardwood floors?|engineered wood|bamboo flooring|cork flooring|carpet (?:tiles?|rolls?|squares?)|wall to wall carpet|carpeting|underlayment|floor (?:planks?|boards?)|peel and stick (?:floor|tiles?)|subfloor|baseboards?|quarter round|stair treads?|grout|tile adhesive|thinset|porcelain tiles?|ceramic tiles?)\b",
    not_=r"\b(?:floor (?:lamps?|mats? for (?:my |a )?car|fans?)|laminator|laminating|car floor mats?)\b",
    rules=[{"say": "cat_flooring"}], ask={"say": "cat_ask_sqft", "unless": r"\b\d+ ?(?:sq\.? ?ft|square (?:feet|foot)|sf)\b|\b\d+ ?(?:x|by) ?\d+\b"}, flags=["dimensions"])
cat("paint", "paint", r"\b(?:paints?|primers?|wood stain|deck stain|spray paint|exterior paint|interior paint|paint rollers?|paint brushes?|painters? tape|ceiling paint|chalk paint)\b",
    not_=r"\b(?:paint by numbers?|face paint|nail paint|watercolou?rs?|acrylic paint sets?|paint sets?|kids? paint|finger paint|paintball|painting kit|paint pens?|canvas)\b",
    rules=[{"say": "cat_paint"}], ask={"say": "cat_ask_paint", "unless": r"\b(?:flat|matte|eggshell|satin|semi-?gloss|gloss|high gloss)\b"}, flags=["hazmat_check"])
cat("curtains", "curtains and window", r"\b(?:curtains?|drapes?|draperies|blinds|window shades?|roller shades?|cellular shades?|roman shades?|window treatments?|valances?|curtain rods?|sheers)\b",
    not_=r"\b(?:shower curtains?|lamp ?shades?|sun ?shades?|eye shades?)\b",
    rules=[{"say": "cat_curtains"}], ask={"say": "cat_ask_window", "unless": r"\d+\s*(?:x|by|inch|inches|in\b|\"|wide|long)|\bblackout\b"})
cat("new_home", "new home", r"\b(?:new (?:home|house|apartment|place)|first (?:home|apartment|house)|housewarming|moving (?:boxes|supplies|kit|blankets?)|move-?in essentials|apartment essentials|home essentials list|dorm essentials|college dorm)\b",
    not_=r"\b(?:housewarming gifts?)\b",
    rules=[{"say": "cat_new_home"}], flags=["checklist"])
cat("lighting", "lighting", r"\b(?:light ?bulbs?|bulbs?|led bulbs?|lamps?|chandeliers?|ceiling lights?|ceiling fans? with lights?|pendant lights?|pendants|sconces?|floor lamps?|desk lamps?|table lamps?|light fixtures?|flush mounts?|track lighting|string lights|night lights?|recessed lights?|lighting)\b",
    not_=r"\b(?:headlights?|tail ?lights?|bike lights?|flashlights?|heat lamps?|uv lamps?|ring lights?)\b",
    rules=[{"say": "cat_bulb", "when": r"\bbulbs?\b"}, {"say": "cat_fixture", "when": r"\b(?:chandeliers?|ceiling lights?|ceiling fans?|pendant|pendants|sconces?|flush mounts?|light fixtures?|recessed|track lighting)\b"}])
cat("small_appliances", "small appliances", r"\b(?:microwaves?|toasters?|toaster ovens?|air fryers?|blenders?|coffee (?:makers?|machines?)|espresso machines?|electric kettles?|slow cookers?|crock ?pots?|instant pots?|pressure cookers?|rice cookers?|stand mixers?|hand mixers?|food processors?|juicers?|waffle makers?|vacuums?|vacuum cleaners?|robot vacuums?|steam irons?|irons|hair dryers?|space heaters?|heaters?|fans|humidifiers?|dehumidifiers?|air purifiers?|ice makers?)\b",
    not_=r"\b(?:water heaters?|patio heaters?|outdoor heaters?|pool heaters?|ceiling fans?|sports fans?)\b",
    rules=[{"say": "cat_small_appl"}], flags=["recall_check"])
cat("large_appliances", "large appliances", r"\b(?:refrigerators?|fridges?|freezers?|washers?|washing machines?|dryers?|dishwashers?|ranges?|stoves?|ovens?|wall ovens?|cooktops?|range hoods?|water heaters?|air conditioners?)\b",
    not_=r"\b(?:hair dryers?|toaster ovens?|dutch ovens?|mini fridges?|pressure washers?|camp stoves?|dishwasher (?:pods?|tablets?|detergent|safe)|range of|free range|long range|oven mitts?|stove top espresso|washer fluid|pressure washer|lock washers?|flat washers?)\b",
    rules=[{"say": "cat_large_appl"}], ask={"say": "cat_ask_space", "unless": r"\d+\s*(?:x|by|inch|inches|in\b|\"|cu|cubic)"}, flags=["recall_check"])
cat("furniture", "furniture", r"\b(?:sofas?|couch(?:es)?|loveseats?|sectionals?|recliners?|armchairs?|accent chairs?|dining chairs?|office chairs?|chairs?|dining tables?|coffee tables?|end tables?|side tables?|tables?|desks?|dressers?|nightstands?|bookcases?|bookshelves|bookshelf|bed frames?|beds|headboards?|cabinets?|tv stands?|wardrobes?|armoires?|futons?|ottomans?|benches|bench|bar stools?|stools?|shelves|shelving units?|mattress(?:es)?)\b",
    not_=r"\b(?:weight bench(?:es)?|table ?cloths?|table lamps?|chair mats?|desk lamps?|bed ?sheets?|bedding|table tennis|changing tables?|high chairs?|bed bugs?|pet beds?|dog beds?|cat beds?|tablets?|car seats?|bed skirts?|mattress (?:pads?|toppers?|protectors?)|timetables?|vegetables?|water table|bench (?:vise|grinder)|camping chairs?|camp chairs?|beach chairs?|lawn chairs?|patio (?:chairs?|tables?|furniture)|desk organizers?|desk mats?|outdoor (?:chairs?|tables?))\b",
    rules=[{"say": "cat_furniture"}], flags=["recall_check", "dimensions"])
cat("bedding", "bedding", r"\b(?:sheets?|bed ?sheets?|sheet sets?|comforters?|duvets?|duvet covers?|quilts?|pillowcases?|bedspreads?|mattress (?:pads?|toppers?|protectors?)|bed skirts?|blankets?|throws?|pillows?)\b",
    not_=r"\b(?:baking sheets?|cookie sheets?|sheet masks?|sheet music|sheet pans?|dryer sheets?|data sheets?|throw rugs?|throw pillows?|decorative pillows?|pillow covers?)\b",
    ask={"say": "cat_ask_bed", "unless": r"\b(?:twin|full|double|queen|king|cal(?:ifornia)? king|crib|toddler|blankets?|throws?|pillows?)\b"})
cat("bathroom", "bathroom", r"\b(?:toilets?|toilet seats?|vanity|vanities|bathroom sinks?|shower ?heads?|faucets?|bath ?mats?|bath towels?|towels?|shower curtains?|grab bars?|bath(?:room)? (?:rugs?|accessories|cabinets?|shelf|shelves)|plungers?|bidets?|medicine cabinets?)\b",
    not_=r"\b(?:paper towels?|toilet paper|beach towels? set)\b",
    rules=[{"say": "cat_grabbar", "when": r"\bgrab bars?\b"}, {"say": "cat_toilet", "when": r"\btoilets?\b(?! (?:seat|paper|brush|cleaner|bowl cleaner))"}])
cat("kitchen", "kitchen", r"\b(?:pots?|pans?|frying pans?|skillets?|cookware|knives|knife sets?|chef'?s? knife|cutting boards?|dishes|plates|bowls|mugs?|cups|drinking glasses|utensils?|spatulas?|baking (?:sheets?|pans?|dishes)|dutch ovens?|tea ?kettles?|kettles?|woks?|food storage|storage containers?|dinnerware|flatware|silverware|colanders?|mixing bowls?|measuring cups?)\b",
    not_=r"\b(?:flower ?pots?|plant pots?|pot ?holders?|dog bowls?|cat bowls?|pet bowls?|cups? (?:size|bra)|world cup|bra|party (?:plates|cups)|paper (?:plates|cups)|plastic (?:plates|cups))\b",
    rules=[{"say": "cat_cookware", "when": r"\b(?:pots?|pans?|skillets?|cookware|dutch ovens?|kettles?|woks?)\b"}])
cat("tools", "tools", r"\b(?:drills?|power drills?|saws?|circular saws?|miter saws?|hammers?|screwdrivers?|wrench(?:es)?|pliers|tool ?(?:sets?|kits?|box(?:es)?|chests?|bags?)|sanders?|angle grinders?|nail guns?|impact drivers?|levels?|tape measures?|ladders?|work ?benches|workbench|generators?|welders?|air compressors?|pressure washers?|socket sets?|multimeters?|stud finders?|chainsaws?|jigsaw tool|oscillating tools?)\b",
    rules=[{"say": "cat_tools"}])
cat("backyard", "backyard and lawn", r"\b(?:lawn ?mowers?|mowers?|grass seed|fertili[sz]ers?|weed ?killers?|weed (?:eaters?|whackers?)|string trimmers?|leaf blowers?|garden hoses?|hoses?|sprinklers?|mulch|potting soil|garden soil|top ?soil|compost|pesticides?|insecticides?|herbicides?|lawn|garden tools?|shovels?|rakes?|wheelbarrows?|hedge trimmers?|raised (?:garden )?beds?|bird ?feeders?|bird ?baths?|garden)\b",
    rules=[{"say": "cat_lawn_chem", "when": r"\b(?:fertili[sz]ers?|weed ?killers?|pesticides?|insecticides?|herbicides?|killer|bug spray|grub control)\b"}], ask={"say": "cat_ask_zip", "when": r"\b(?:grass seed|seeds?)\b", "unless": ZIP})
cat("camping", "camping and hiking", r"\b(?:tents?|sleeping bags?|sleeping pads?|camping|camp (?:stoves?|chairs?|cots?|lights?|cookware|kitchens?)|backpacking|hiking (?:poles?|backpacks?|packs?|gear)|trekking poles?|lanterns?|headlamps?|water filters? for (?:camping|hiking)|bear spray|bear canisters?|mess kits?|hydration packs?|air mattress(?:es)? for camping|compass(?:es)?)\b",
    not_=r"\b(?:tent cards?|oxygen tents?|play ?tents? for kids|kids play tents?|party tents?|wedding tents?)\b",
    rules=[{"say": "cat_camping"}], flags=["fit_check"])
cat("fishing", "fishing", r"\b(?:fishing|fish(?:ing)? (?:rods?|reels?|poles?|line|hooks?|lures?|nets?|tackle)|rod and reel|tackle ?box(?:es)?|lures?|fly (?:rods?|reels?|fishing)|bobbers?|sinkers?|waders?|fish finders?|bait|minnow traps?|ice fishing|crankbaits?|soft plastics?)\b",
    not_=r"\b(?:fishing for compliments|bait and switch|clickbait)\b",
    rules=[{"say": "cat_fishing"}], flags=["license_note"])
cat("outdoor", "outdoor", r"\b(?:patio (?:furniture|sets?|umbrellas?|heaters?|chairs?)|grills?|bbq|barbecues?|fire pits?|hammocks?|coolers?|outdoor (?:furniture|rugs?|lights?|chairs?|cushions?|heaters?)|umbrellas?)\b",
    rules=[{"say": "cat_outdoor"}])
cat("cleaning", "cleaning and household", r"\b(?:cleaners?|cleaning|bleach|ammonia|disinfectants?|disinfecting wipes|detergents?|laundry|dish soap|dishwasher (?:pods?|tablets?|detergent)|paper towels?|toilet paper|tissues|trash bags?|garbage bags?|sponges?|mops?|brooms?|degreasers?|air fresheners?|stain removers?|fabric softeners?|dryer sheets?|scrub brush(?:es)?|toilet bowl cleaners?)\b",
    rules=[{"say": "cat_cleaning", "when": r"\b(?:cleaners?|cleaning|bleach|ammonia|disinfect\w*|detergents?|degreasers?|stain removers?|pods?|tablets?|sprays?|toilet bowl)\b"}], flags=["hazard_words"])
cat("beauty", "beauty and personal care", r"\b(?:makeup|make-up|lipsticks?|lip gloss|mascara|foundation|concealer|eyeshadows?|eyeliners?|blush|bronzer|makeup highlighter|nail polish|perfumes?|colognes?|fragrances?|shampoos?|conditioners?|lotions?|moisturi[sz]ers?|sunscreen|serums?|face wash|cleansers?|hair dye|hair color|skin ?care|lip balm|deodorants?|razors?|shaving cream|body wash|toothpaste|toothbrush(?:es)?|mouthwash|dry shampoo|hair spray|hairspray)\b",
    rules=[{"say": "cat_beauty"}], flags=["allergy_readout"])
cat("watches", "watches", r"\b(?:watch(?:es)?|wristwatch(?:es)?|smart ?watch(?:es)?|apple watch|g-?shock|chronographs?|watch bands?|watch straps?)\b",
    not_=r"\b(?:baby monitors?|watch ?list|watching|watch (?:tv|movies?|out))\b",
    rules=[{"say": "cat_watch"}], flags=["material_truth"])
cat("jewelry", "jewelry", r"\b(?:rings?|necklaces?|bracelets?|earrings?|pendants?|chains?|jewelry|jewellery|anklets?|brooch(?:es)?|charms?|studs|hoops)\b",
    not_=r"\b(?:key ?rings?|onion rings?|ring lights?|ring doorbell|doorbell|chain ?saws?|bike chains?|snow chains?|tire chains?|teething rings?|o-?rings?|shower rings?|curtain rings?|boxing ring|ring binder|napkin rings?|ring toss|lucky charms|cereal|chain ?link|tire studs|wall studs?|stud finders?|basketball hoops?|hula hoops?)\b",
    rules=[{"say": "cat_material"}], ask={"say": "cat_ask_ring", "when": r"\brings?\b", "unless": r"\bsize\b|\bsize \d|\b\d{1,2}(?:\.5)?\b"}, flags=["material_truth"])
cat("luggage", "luggage", r"\b(?:luggage|suitcases?|carry-?ons?|carry on bags?|checked bags?|travel bags?|garment bags?|rolling bags?|spinner (?:bags?|luggage|suitcases?)|luggage sets?|smart luggage|weekender bags?)\b",
    rules=[{"say": "cat_luggage"}], flags=["battery_rule"])
cat("bags", "bags", r"\b(?:bags?|handbags?|purses?|totes?|tote bags?|backpacks?|crossbody|cross-?body bags?|clutch(?:es)?|wallets?|messenger bags?|duffel bags?|duffle bags?|gym bags?|laptop bags?|belt bags?|fanny packs?|satchels?)\b",
    not_=r"\b(?:trash bags?|garbage bags?|sleeping bags?|bean ?bags?|tea ?bags?|zip(?:lock|loc|per)? bags?|freezer bags?|vacuum bags?|bag clips?|punching bags?|ice bags?|gift bags?|paper bags?|bags? of|sandwich bags?|storage bags?|lunch bags?|diaper bags?|body bags?|heat sealer)\b",
    rules=[{"say": "cat_bag"}])
cat("shoes", "shoes", r"\b(?:shoes?|sneakers?|boots?|sandals?|heels|high heels|pumps|loafers?|slippers?|flip[- ]?flops?|clogs?|flats|oxfords?|cleats?|running shoes?|work boots?|trainers|moccasins?|mules|wedges)\b",
    not_=r"\b(?:shoe (?:racks?|horns?|polish|laces?|trees?|cabinets?|organizers?|benches?|covers?|stretchers?)|boot (?:trays?|jacks?|dryers?)|car boot|boot camp|bootcut|reboot|flats? (?:sheets?|screen|iron)|horse ?shoes?|brake shoes?|pumps? (?:for|water|air|breast|bike|pool))\b",
    ask={"say": "cat_ask_shoe_size", "unless": r"\bsize\b|\b\d{1,2}(?:\.5)?\b|\b(?:wide|narrow)\b"})
cat("clothing", "clothing", r"\b(?:shirts?|t-?shirts?|tees?|blouses?|polos?|pants|jeans|trousers|shorts|dress(?:es)?|skirts?|jackets?|coats?|sweaters?|hoodies?|sweatshirts?|cardigans?|socks|underwear|bras?|leggings|pajamas|pyjamas|ties|neckties?|tie|hats?|beanies?|caps?|gloves|mittens|belts?|scarves|scarf|suits?|blazers?|vests?|swimsuits?|bathing suits?|uniforms?|joggers|overalls)\b",
    not_=r"\b(?:zip ties?|cable ties?|tie ?downs?|hair ties?|bottle caps?|hub ?caps?|cap(?:s)? lock|dress shoes?|socket|press(?:es)?|work gloves?|nitrile|exam gloves?|seat belts?|drive belts?|timing belts?|conveyor|tool belts?)\b",
    ask={"say": "cat_ask_size", "unless": r"\b(?:ties?|neckties?|bow ties?|hats?|beanies?|caps?|scarf|scarves|gloves|mittens|socks|belts?|xx?s|xx?l|xxxl|[0-9]?x|small|medium|large|size|petite|plus|tall|big|\d{1,2})\b"})
cat("school", "school", r"\b(?:school supplies|back to school|school|crayons?|glue sticks?|pencil (?:cases?|box(?:es)?|sharpeners?|pouch(?:es)?)|lunch ?box(?:es)?|calculators?|graphing calculators?|composition notebooks?|wide rule[d]?|college rule[d]?|construction paper|flash ?cards|protractors?|rulers?)\b",
    ask={"say": "cat_ask_grade", "when": r"\bschool supplies\b|\bback to school\b", "unless": r"\b(?:grade|kindergarten|pre-?k|preschool|\d(?:st|nd|rd|th)|middle school|high school|college)\b"})
cat("office", "office", r"\b(?:office supplies|printer paper|copy paper|pens?|pencils?|markers?|highlighters?|notebooks?|notepads?|sticky notes|post-?its?|staplers?|staples|paper ?clips?|binder clips?|binders?|folders?|file folders?|envelopes?|label makers?|labels|packing tape|scotch tape|tape|scissors|desk organizers?|whiteboards?|dry erase|toner|ink cartridges?|printers?|paper shredders?|shredders?|planners?|calendars?|rubber bands?|hole punch(?:es)?|index cards?)\b",
    not_=r"\b(?:pen ?drives?|pig ?pens?|play ?pens?|dog pens?|duct tape|staples center|advent calendars?)\b")
cat("books", "books", r"\b(?:books?|novels?|cookbooks?|textbooks?|bibles?|dictionar(?:y|ies)|atlas(?:es)?|comics?|comic books?|graphic novels?|manga|colou?ring books?|picture books?|board books?|paperbacks?|hardcovers?|audiobooks?|ebooks?|e-books?|journals?|biograph(?:y|ies)|memoirs?|thesaurus|encyclopedias?|workbooks?|almanacs?|hymnals?|prayer books?)\b",
    not_=r"\b(?:book ?shel(?:f|ves)|bookcases?|book ?ends?|book ?lights?|book ?bags?|facebook|macbook|chromebook|notebooks?|book (?:a|my|me|flights?|hotels?)|bookmarks?|book stands?|book covers?)\b",
    rules=[{"say": "cat_books"}], flags=["physical_first"])
cat("crafts", "crafts", r"\b(?:yarn|knitting|crochet|sewing|sewing machines?|fabric|beads|crafts?|craft (?:kits?|supplies)|scrapbook\w*|glue guns?|hot glue|felt|embroidery|cross[- ]stitch|paint by numbers?|watercolou?rs?|acrylic paints?|canvas(?:es)?|origami|clay|polymer clay|stickers?|rubber stamps?|ribbons?|pipe cleaners?|pom poms?)\b",
    rules=[{"say": "cat_crafts"}], flags=["age_check"])
cat("party", "party", r"\b(?:party (?:supplies|decorations?|favou?rs?|plates|hats|cups|napkins)|balloons?|birthday (?:decorations?|banners?|candles?|party)|streamers?|piñatas?|pinatas?|confetti|tablecloths?|party)\b",
    ask={"say": "cat_ask_party", "unless": DATE})
cat("seasonal", "seasonal and holiday", r"\b(?:christmas|xmas|halloween|easter|thanksgiving|valentine'?s?|fourth of july|4th of july|new year'?s?|holiday decorations?|ornaments?|wreaths?|christmas stockings?|advent calendars?|costumes?|christmas trees?)\b",
    rules=[{"say": "cat_seasonal"}], flags=["arrive_by"])
cat("gifts", "gifts", r"\b(?:gifts?|presents?|gift baskets?|gift sets?|gift cards?|stocking stuffers?)\b",
    ask={"say": "cat_ask_date_zip", "unless": DATE}, flags=["arrive_by"])
cat("fitness", "fitness", r"\b(?:treadmills?|exercise bikes?|stationary bikes?|spin bikes?|indoor (?:bikes?|cycles?)|ellipticals?|rowing machines?|rowers?|home gyms?|weight bench(?:es)?|squat racks?|power racks?|pull[- ]?up bars?|dumbbells?|barbells?|weight plates?|kettlebells?|weights|resistance bands?|yoga (?:mats?|blocks?)|pilates|foam rollers?|ab (?:rollers?|wheels?)|jump ropes?|exercise (?:balls?|mats?|equipment)|fitness|workout|gym (?:bags?|equipment|gloves?)|vibration plates?|walking pads?)\b",
    rules=[{"say": "cat_fitness"}], flags=["weight_limit", "dimensions"])
cat("bikes", "bikes", r"\b(?:bikes?|bicycles?|e-?bikes?|electric bikes?|mountain bikes?|road bikes?|bmx|tricycles?|trikes?|balance bikes?|kids bikes?|bike (?:helmets?|locks?|pumps?|lights?|racks?|seats?|tires?|tubes?|trailers?|baskets?|bells?|shorts|gloves?)|training wheels|cycling)\b",
    not_=r"\b(?:exercise bikes?|stationary bikes?|spin bikes?|indoor bikes?|dirt bike (?:parts?)|motor ?bikes?|bike shorts for women)\b",
    rules=[{"say": "cat_bike"}, {"say": "cat_helmet", "when": r"\bhelmets?\b"}], ask={"say": "cat_ask_rider", "when": r"\b(?:bikes?|bicycles?|e-?bikes?|tricycles?|trikes?|bmx)\b", "unless": r"\b(?:\d{1,2} ?(?:inch|in|\"|cm)|\d ?(?:ft|foot|feet)|(?:small|medium|large|xl|xs) frame|helmets?|locks?|pumps?|lights?|racks?|seats?|tires?|tubes?|trailers?|baskets?|bells?|gloves?)\b"}, flags=["recall_check", "fit_check"])
cat("sports", "sports", r"\b(?:basketballs?|footballs?|soccer balls?|volleyballs?|baseballs?|softballs?|baseball (?:bats?|gloves?|mitts?)|golf (?:balls?|clubs?|bags?)|golf|tennis (?:rackets?|racquets?|balls?)|tennis|helmets?|skateboards?|scooters?|hockey (?:sticks?|skates?)|lacrosse|shin guards?|boxing gloves?|punching bags?|swim goggles?|ice skates?|roller skates?|sports?)\b",
    rules=[{"say": "cat_helmet", "when": r"\bhelmets?\b"}], flags=["recall_check"])
cat("music", "music", r"\b(?:guitars?|ukuleles?|violins?|violas?|cellos?|pianos?|digital pianos?|keyboard piano|drums?|drum sets?|flutes?|clarinets?|saxophones?|trumpets?|trombones?|harmonicas?|microphones?|guitar amps?|amplifiers?|guitar strings|vinyl records?|records|cds|music)\b",
    ask={"say": "cat_ask_instrument", "when": r"\b(?:guitars?|violins?|violas?|cellos?|ukuleles?|drum sets?)\b", "unless": r"\b(?:1/2|3/4|4/4|1/4|half size|full size|beginner|intermediate|advanced|left|right|kids?|adult)\b"})
cat("home", "home decor", r"\b(?:home decor|decor|wall (?:art|decor|mirrors?|clocks?|shelves|hooks?)|mirrors?|vases?|candles?|candle holders?|throw pillows?|decorative pillows?|pillow covers?|area rugs?|rugs?|runner rugs?|doormats?|door mats?|storage (?:bins?|baskets?|boxes|ottomans?)|baskets?|wall clocks?|clocks?|artificial (?:plants?|flowers?)|faux (?:plants?|flowers?)|picture ledges?|bookends?|coasters?|centerpieces?|diffusers?|wreaths? for (?:front )?door|home fragrance|key holders?|shoe racks?|coat racks?|closet organizers?|hangers?)\b",
    not_=r"\b(?:car mirrors?|side mirrors?|rear ?view mirrors?|compact mirrors?|makeup mirrors?|alarm clocks? for (?:kids|deaf)|vibrating alarm clocks?)\b",
    rules=[{"say": "cat_home"}], flags=["dimensions"])
cat("electronics", "electronics", r"\b(?:phones?|iphones?|android|smartphones?|tablets?|ipads?|laptops?|computers?|monitors?|tvs?|televisions?|headphones?|earbuds?|airpods|speakers?|chargers?|charging cables?|cables?|batter(?:y|ies)|cameras?|webcams?|routers?|keyboards?|mouse|mice|usb|hdmi|flash drives?|hard drives?|ssds?|projectors?|power banks?|adapters?|phone cases?|screen protectors?|smart speakers?|echo dot|kindle)\b",
    rules=[{"say": "cat_fit_device", "when": r"\b(?:chargers?|charging|cables?|batter(?:y|ies)|adapters?|cases?|screen protectors?|power banks?|for (?:my |an? )?(?:iphone|phone|ipad|laptop|galaxy|pixel|macbook))\b"}], flags=["fit_check"])
cat("groceries", "groceries", r"\b(?:milk|eggs?|bread|cheese|butter|yogh?urt|rice|pasta|cereal|flour|sugar|coffee|tea|juice|apples?|bananas?|oranges?|fruits?|vegetables?|meat|chicken|beef|pork|fish|salmon|tuna|snacks?|chips|cookies|crackers|groceries|grocery|soda|oatmeal|beans|soup|peanut butter|jelly|jam|honey|salt|pepper|spices?|olive oil|cooking oil|water|tofu|lettuce|tomatoes?|potatoes?|onions?|garlic|carrots?)\b",
    not_=r"\b(?:coffee (?:makers?|machines?|tables?|grinders?|mugs?)|tea ?kettles?|fish ?tanks?|milk frothers?|bread ?makers?|rice cookers?|water (?:bottles?|filters?|heaters?|guns?|shoes?)|juicers?|fish(?:ing)? (?:rods?|reels?|poles?)|salt lamps?|pepper spray|chips? (?:clip|bag clip)|potato (?:masher|peeler))\b",
    flags=["unit_price"])
assert len({c['id'] for c in C}) == len(C)
sys.path.insert(0, __import__('os').path.dirname(__import__('os').path.abspath(__file__)))
from subs143 import SUBS
import re as _re
def _alt(w):
    w = w.strip()
    return w + '(?:s|es)?' if _re.search(r'[a-z]$', w) else w
for c in C:
    subs = []
    for line in SUBS[c['id']]:
        sid, words = line.split(':', 1)
        subs.append({"id": sid, "words": r"\b(?:" + "|".join(_alt(w) for w in words.split('|')) + r")\b"})
    c["subs"] = subs
out = {"note": "Test 143 (Dec 29, Nati 'Okay. Do it.'): the ONE category-rules table for web / iPhone (categoryrules.js) and Android (rules/CategoryRules.kt), both GENERATED by tools/make-category-rules.mjs (never edit them by hand). A request is matched to the FIRST category whose words match and whose not does not (case-insensitive, same regex on both platforms). Each rule says a shared spoken line (lines/spoken-lines.json, cat_* ids) — always, or only when its own when matches the request. ask = the one question for a missing fit fact (vehicle, date + ZIP, size ...), said unless the request already has it. flags = server-side list rules (otc_only drops listings that say prescription only; access_first puts talking / tactile / braille / large-print listings first; physical_first is the general format rule in globalrules.js). No travel booking, no photo upload, Judaica never a verdict word, pharmacy OTC only with no health claims. Shopping-store tree (Amazon / Walmart / Target style) A to Z; Nati added watches, bags, shoes, luggage, vitamins Dec 29; eyeglasses, hearing, mobility, medical, fitness, bikes, camping, fishing, hobbies, collectibles, wedding, new home, flooring, home Dec 29 (items 9-10). subs = the subcategory layer (item 11): the first sub whose words match the request (after the category's not) names the aisle; modelled on the big stores' aisle trees, written from general knowledge, not scraped.",
       "rx_only": r"\b(?:rx only|rx-only|prescription (?:only|required|needed|drug|medication)|requires (?:a )?prescription|by prescription|veterinary prescription|vet prescription required)\b",
       "access_words": r"\b(?:talking|talks|speaks|speaking|voice|audible|tactile|braille|large print|large-print|big button|large button|high contrast|magnif\w*)\b",
       "categories": C}
json.dump(out, open(sys.argv[1], 'w'), indent=1, ensure_ascii=False)
open(sys.argv[1], 'a').write('\n')
print(len(C), 'categories')
