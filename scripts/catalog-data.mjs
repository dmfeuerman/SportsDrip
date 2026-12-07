/**
 * The catalog, as data. Imported by seed-catalog.mjs and by the functions
 * test suite (every item must resolve to a bundled 3D template).
 *
 * Fields:
 *   slot        hat | top | outerwear | bottom | shoes | eyewear | accessory
 *   model       garment template in artifacts/mobile/assets/avatar/<model>.glb.
 *               One template serves any number of items — `color` and
 *               `secondaryColor` tint it.
 *   excludes    slots this item can't be worn with; null = template default
 *               (e.g. headphones rule out hats)
 *   assetUrl    remote GLB on the sd_rig_v1 skeleton, overrides `model`
 *   rarity      common | uncommon | rare | epic | legendary
 *   available   soft-delete / seasonal switch, read by purchaseItem
 *   releaseAt   epoch ms; purchaseItem rejects anything not yet dropped
 *   levelRequired  optional; purchaseItem refuses below this player level
 *   levelReward    optional; never sold — granted free on reaching this level
 *                  (functions/src/lib/xp.ts). Price 0.
 *   pattern     optional procedural print on the main fabric, drawn by the
 *               renderer (artifacts/mobile/lib/avatar3d/patterns.ts):
 *               { type, color?, color2?, scale?, angle? }. type is one of
 *               stripes pinstripe check plaid dots camo digicamo tiedye flames
 *               fade marble galaxy tortoise chevron stars splatter heather
 *               leopard argyle lightning glitter scales. `color` defaults to
 *               secondaryColor; `color2` is an optional third colour.
 *   metalColor  optional tint for the template's metal (chain links, watch
 *               case, crown). Default silver.
 */
/** Prices are the real listed credit prices (already include the 2026-11 coin upgrade). */
const item = (id, name, slot, model, price, rarity, color, secondaryColor, description, extra = {}) => ({
  id,
  name,
  slot,
  model,
  price,
  rarity,
  color,
  secondaryColor: secondaryColor ?? null,
  description,
  thumbnailUrl: null,
  assetUrl: null,
  excludes: null,
  available: true,
  releaseAt: null,
  // Explicit nulls so a re-seed (merge) clears a pattern or metal that was removed here.
  pattern: null,
  metalColor: null,
  ...extra,
});
const pat = (type, o = {}) => ({ pattern: { type, ...o } });

/**
 * Prices are set against the prize boxes (functions/src/lib/economy.ts): a gold
 * box pays 4,000–20,000 credits, so one box buys at most a common item. Bands by
 * rarity — common 9,000–20,000, uncommon 28,000–48,000, rare 65,000–95,000,
 * epic 140,000–200,000, legendary 320,000–600,000. Entry commons sit at 7,500
 * so a new player's 10,000 starting balance buys a first piece of drip on day one.
 */
const BASE = [
  // Starter kit — granted free by createProfile, price 0 so it can never be
  // bought twice or resold into the economy.
  item("tee_basic_white", "Basic Tee", "top", "top_tee", 0, "common", "#F5F5F5", "#D9D9D9", "Standard issue."),
  item("shorts_basic_navy", "Basic Shorts", "bottom", "bottom_shorts", 0, "common", "#1A237E", "#FFFFFF", "Standard issue."),
  item("shoes_basic_white", "Basic Trainers", "shoes", "shoes_sneaker", 0, "common", "#FAFAFA", "#BDBDBD", "Standard issue."),

  // ── Hats ──
  item("hat_champion_snapback", "Champion Snapback", "hat", "hat_cap", 15000, "common", "#CC0000", "#FFFFFF", "Red fitted cap, classic blocked style."),
  item("hat_midnight_cap", "Midnight Cap", "hat", "hat_cap", 7500, "common", "#111111", null, "All-black stealth cap."),
  item("hat_ocean_wave", "Ocean Wave Cap", "hat", "hat_cap", 32000, "uncommon", "#00BFA5", "#004D40", "Teal colorblock snapback."),
  item("hat_courtside_beanie", "Courtside Beanie", "hat", "hat_beanie", 14000, "common", "#C62828", "#FFFFFF", "Ribbed knit with a contrast cuff."),
  item("hat_sand_bucket", "Sand Bucket Hat", "hat", "hat_bucket", 29000, "uncommon", "#C8B68E", "#8D7B55", "Washed canvas bucket."),
  item("hat_game_helmet", "Game Helmet", "hat", "hat_helmet", 75000, "rare", "#0D47A1", "#FFFFFF", "Padded game-day helmet with a short visor."),
  item("hat_gold_crown", "Champion's Crown", "hat", "hat_crown", 500000, "legendary", "#FFD54F", "#D32F2F", "Gold crown for the season's winner."),
  item("hat_royal_snapback", "Royal Snapback", "hat", "hat_cap", 16000, "common", "#1E3A8A", "#FFFFFF", "Royal blue with a white panel."),
  item("hat_forest_cap", "Forest Dad Cap", "hat", "hat_cap", 13000, "common", "#2E7D32", null, "Soft green unstructured cap."),
  item("hat_sunset_cap", "Sunset Fade Cap", "hat", "hat_cap", 34000, "uncommon", "#FF7043", "#7E57C2", "Orange crown, purple brim."),
  item("hat_bubblegum_beanie", "Bubblegum Beanie", "hat", "hat_beanie", 15000, "common", "#F48FB1", "#FFFFFF", "Pink knit, white cuff."),
  item("hat_arctic_beanie", "Arctic Beanie", "hat", "hat_beanie", 30000, "uncommon", "#ECEFF1", "#4FC3F7", "Frost white with an ice-blue cuff."),
  item("hat_safari_bucket", "Safari Bucket", "hat", "hat_bucket", 31000, "uncommon", "#6D4C41", "#D7CCC8", "Brown canvas, cream band."),
  item("hat_neon_bucket", "Neon Bucket", "hat", "hat_bucket", 65000, "rare", "#C6FF00", "#212121", "Volt bucket you can see from the nosebleeds."),
  item("hat_storm_helmet", "Storm Helmet", "hat", "hat_helmet", 80000, "rare", "#37474F", "#FFEB3B", "Slate shell with a lightning-yellow visor."),
  item("hat_chrome_helmet", "Chrome Helmet", "hat", "hat_helmet", 150000, "epic", "#B0BEC5", "#263238", "Mirror-finish shell."),
  item("hat_platinum_crown", "Platinum Crown", "hat", "hat_crown", 600000, "legendary", "#E0E0E0", "#1E88E5", "Platinum with sapphire inlays."),

  // ── Tops ──
  item("top_mvp_jersey", "MVP Jersey", "top", "top_jersey", 38000, "uncommon", "#1565C0", "#FFFFFF", "Championship blue jersey."),
  item("top_flame_jersey", "Flame Jersey", "top", "top_jersey", 42000, "uncommon", "#E65100", "#FFD54F", "Fiery orange statement jersey."),
  item("top_stealth_hoodie", "Stealth Hoodie", "top", "top_hoodie", 70000, "rare", "#212121", "#424242", "All-black premium hoodie."),
  item("top_warmup_longsleeve", "Warm-up Long Sleeve", "top", "top_longsleeve", 18000, "common", "#37474F", "#FF6F00", "Pre-game shooting shirt."),
  item("top_graphite_tee", "Graphite Tee", "top", "top_tee", 12000, "common", "#455A64", "#90A4AE", "Heavyweight charcoal tee."),
  item("top_sky_tee", "Sky Tee", "top", "top_tee", 7500, "common", "#81D4FA", "#FFFFFF", "Light blue everyday tee."),
  item("top_volt_tee", "Volt Tee", "top", "top_tee", 28000, "uncommon", "#C6FF00", "#1B1B1B", "Hi-vis training tee."),
  item("top_navy_longsleeve", "Navy Long Sleeve", "top", "top_longsleeve", 17000, "common", "#0D47A1", "#FFFFFF", "Clean navy long sleeve."),
  item("top_hometown_jersey", "Hometown Jersey", "top", "top_jersey", 40000, "uncommon", "#2E7D32", "#FFFFFF", "Green and white home kit."),
  item("top_heather_hoodie", "Heather Hoodie", "top", "top_hoodie", 36000, "uncommon", "#9E9E9E", "#616161", "Grey marl fleece hoodie."),
  item("top_retro_jersey", "Retro Throwback Jersey", "top", "top_jersey", 75000, "rare", "#6A1B9A", "#FFC107", "Purple and gold, straight from the 90s."),
  item("top_sunrise_hoodie", "Sunrise Hoodie", "top", "top_hoodie", 85000, "rare", "#FF8A65", "#FFF176", "Coral hoodie with sunny trim."),
  item("top_allstar_jersey", "All-Star Jersey", "top", "top_jersey", 160000, "epic", "#B71C1C", "#FFD700", "Red and gold All-Star edition."),
  item("top_aurora_hoodie", "Aurora Hoodie", "top", "top_hoodie", 190000, "epic", "#00BFA5", "#7C4DFF", "Teal fleece with violet trim."),

  // ── Bottoms ──
  item("bottom_court_shorts", "Court Shorts", "bottom", "bottom_shorts", 16000, "common", "#1A237E", "#FFFFFF", "Classic navy basketball shorts."),
  item("bottom_camo_shorts", "Camo Shorts", "bottom", "bottom_shorts", 32000, "uncommon", "#558B2F", "#33691E", "Tactical camo shorts."),
  item("bottom_whiteout", "White Out Shorts", "bottom", "bottom_shorts", 15000, "common", "#EEEEEE", "#BDBDBD", "Clean white game shorts."),
  item("bottom_track_joggers", "Track Joggers", "bottom", "bottom_joggers", 35000, "uncommon", "#263238", "#FFFFFF", "Tapered joggers with side stripes."),
  item("bottom_cargo_pants", "Cargo Pants", "bottom", "bottom_pants", 38000, "uncommon", "#5D4037", "#3E2723", "Relaxed straight-leg cargos."),
  item("bottom_blackout_shorts", "Blackout Shorts", "bottom", "bottom_shorts", 15000, "common", "#111111", "#424242", "All-black mesh shorts."),
  item("bottom_heather_joggers", "Heather Joggers", "bottom", "bottom_joggers", 18000, "common", "#9E9E9E", "#FFFFFF", "Grey marl joggers."),
  item("bottom_khaki_chinos", "Khaki Chinos", "bottom", "bottom_pants", 19000, "common", "#C3B091", "#8D7B55", "Off-duty khakis."),
  item("bottom_sunset_shorts", "Sunset Mesh Shorts", "bottom", "bottom_shorts", 30000, "uncommon", "#FF7043", "#FFFFFF", "Orange mesh with white piping."),
  item("bottom_crimson_joggers", "Crimson Joggers", "bottom", "bottom_joggers", 36000, "uncommon", "#B71C1C", "#212121", "Deep red joggers, black stripes."),
  item("bottom_black_cargos", "Black Cargos", "bottom", "bottom_pants", 39000, "uncommon", "#212121", "#000000", "Utility cargos in black."),
  item("bottom_raw_denim", "Raw Denim", "bottom", "bottom_pants", 68000, "rare", "#1A237E", "#3949AB", "Dark indigo selvedge."),
  item("bottom_icy_joggers", "Icy Joggers", "bottom", "bottom_joggers", 70000, "rare", "#B3E5FC", "#0277BD", "Ice-blue joggers, cobalt stripes."),
  item("bottom_galaxy_shorts", "Galaxy Shorts", "bottom", "bottom_shorts", 140000, "epic", "#311B92", "#00E5FF", "Deep space with cyan trim."),
  item("bottom_champion_joggers", "Champion Joggers", "bottom", "bottom_joggers", 320000, "legendary", "#FFD700", "#111111", "Gold joggers for a title run."),

  // ── Shoes ──
  item("shoes_fresh_kicks", "Fresh Kicks", "shoes", "shoes_sneaker", 80000, "rare", "#00E676", "#FFFFFF", "Green signature sneakers."),
  item("shoes_fire_reds", "Fire Reds", "shoes", "shoes_hightop", 90000, "rare", "#D50000", "#FFFFFF", "Red and white high-tops."),
  item("shoes_midnight_force", "Midnight Force", "shoes", "shoes_sneaker", 45000, "uncommon", "#212121", "#424242", "All-black stealth sneakers."),
  item("shoes_cloud_runners", "Cloud Runners", "shoes", "shoes_sneaker", 16000, "common", "#ECEFF1", "#90A4AE", "Soft grey everyday runners."),
  item("shoes_court_classics", "Court Classics", "shoes", "shoes_sneaker", 18000, "common", "#FFFFFF", "#1B5E20", "White leather with a green heel."),
  item("shoes_volt_runners", "Volt Runners", "shoes", "shoes_sneaker", 40000, "uncommon", "#C6FF00", "#212121", "Hi-vis speed runners."),
  item("shoes_royal_highs", "Royal Highs", "shoes", "shoes_hightop", 44000, "uncommon", "#1565C0", "#FFFFFF", "Royal blue high-tops."),
  item("shoes_shadow_highs", "Shadow Highs", "shoes", "shoes_hightop", 42000, "uncommon", "#212121", "#D50000", "Black high-tops with red accents."),
  item("shoes_cotton_candy", "Cotton Candy Kicks", "shoes", "shoes_sneaker", 70000, "rare", "#F8BBD0", "#81D4FA", "Pink and baby blue."),
  item("shoes_mocha_highs", "Mocha Highs", "shoes", "shoes_hightop", 85000, "rare", "#6D4C41", "#EFEBE9", "Brown suede with cream soles."),
  item("shoes_infrared_highs", "Infrared Highs", "shoes", "shoes_hightop", 150000, "epic", "#FF1744", "#212121", "Infrared and black colourway."),
  item("shoes_aurora_runners", "Aurora Runners", "shoes", "shoes_sneaker", 170000, "epic", "#00BFA5", "#7C4DFF", "Teal to violet."),
  item("shoes_gold_highs", "24K Highs", "shoes", "shoes_hightop", 450000, "legendary", "#FFD700", "#FFFFFF", "Solid gold high-tops."),

  // ── Outerwear ──
  item("outerwear_letterman", "Letterman Jacket", "outerwear", "outerwear_varsity", 160000, "epic", "#4A148C", "#FFD700", "Purple varsity jacket with gold trim."),
  item("outerwear_bomber", "Bomber Jacket", "outerwear", "outerwear_bomber", 85000, "rare", "#558B2F", "#33691E", "Olive green military-inspired bomber."),
  item("outerwear_denim", "Denim Jacket", "outerwear", "outerwear_bomber", 75000, "rare", "#1565C0", "#1976D2", "Washed blue denim jacket."),
  item("outerwear_ice_puffer", "Ice Puffer", "outerwear", "outerwear_puffer", 180000, "epic", "#E3F2FD", "#90CAF9", "Quilted puffer, built for cold arenas."),
  item("outerwear_desert_bomber", "Desert Bomber", "outerwear", "outerwear_bomber", 40000, "uncommon", "#C8B68E", "#6D4C41", "Sand bomber with brown ribbing."),
  item("outerwear_night_bomber", "Night Bomber", "outerwear", "outerwear_bomber", 45000, "uncommon", "#212121", "#FF6F00", "Black bomber, orange lining."),
  item("outerwear_forest_puffer", "Forest Puffer", "outerwear", "outerwear_puffer", 48000, "uncommon", "#2E7D32", "#1B5E20", "Deep green quilted puffer."),
  item("outerwear_classic_varsity", "Classic Varsity", "outerwear", "outerwear_varsity", 80000, "rare", "#0D47A1", "#FFFFFF", "Blue body, white sleeves."),
  item("outerwear_red_puffer", "Red Alert Puffer", "outerwear", "outerwear_puffer", 88000, "rare", "#D50000", "#212121", "Loud red puffer."),
  item("outerwear_satin_bomber", "Satin Tour Bomber", "outerwear", "outerwear_bomber", 90000, "rare", "#880E4F", "#F8BBD0", "Plum satin tour jacket."),
  item("outerwear_crimson_varsity", "Crimson Varsity", "outerwear", "outerwear_varsity", 95000, "rare", "#B71C1C", "#F5F5F5", "Crimson and cream."),
  item("outerwear_black_gold_varsity", "Black & Gold Varsity", "outerwear", "outerwear_varsity", 180000, "epic", "#111111", "#FFD700", "Black wool, gold leather sleeves."),
  item("outerwear_galaxy_puffer", "Galaxy Puffer", "outerwear", "outerwear_puffer", 190000, "epic", "#311B92", "#00E5FF", "Deep space quilted puffer."),
  item("outerwear_open_bomber", "Open Bomber", "outerwear", "outerwear_bomber_open", 80000, "rare", "#37474F", "#FF7043", "Black-olive bomber, worn unzipped to show your top."),
  item("outerwear_open_tan_bomber", "Open Tan Bomber", "outerwear", "outerwear_bomber_open", 50000, "uncommon", "#B08D57", "#4E342E", "Tan bomber with brown ribbing, worn open."),
  item("outerwear_open_varsity", "Open Varsity", "outerwear", "outerwear_varsity_open", 110000, "rare", "#1B5E20", "#FFFFFF", "Green varsity jacket, snaps undone."),
  item("outerwear_mvp_puffer", "MVP Gold Puffer", "outerwear", "outerwear_puffer", 550000, "legendary", "#FFD700", "#FFF8E1", "Only for the season MVP. Or the very rich."),

  // ── Eyewear ──
  item("eyewear_shades_black", "Blackout Shades", "eyewear", "eyewear_shades", 30000, "uncommon", "#0A0A0A", null, "Matte black wraparounds."),
  item("eyewear_shades_red", "Red Line Shades", "eyewear", "eyewear_shades", 16000, "common", "#D50000", null, "Red frames."),
  item("eyewear_shades_white", "Whiteout Shades", "eyewear", "eyewear_shades", 18000, "common", "#FAFAFA", null, "Glossy white frames."),
  item("eyewear_shades_tortoise", "Tortoise Shades", "eyewear", "eyewear_shades", 28000, "uncommon", "#6D4C41", "#A1887F", "Classic tortoiseshell."),
  item("eyewear_shades_ice", "Ice Blue Shades", "eyewear", "eyewear_shades", 32000, "uncommon", "#4FC3F7", null, "Cool blue frames."),
  item("eyewear_shades_crystal", "Crystal Shades", "eyewear", "eyewear_shades", 34000, "uncommon", "#E1F5FE", null, "Clear frosted frames."),
  item("eyewear_shades_neon", "Neon Shades", "eyewear", "eyewear_shades", 65000, "rare", "#C6FF00", null, "Volt frames."),
  item("eyewear_shades_amethyst", "Amethyst Shades", "eyewear", "eyewear_shades", 70000, "rare", "#7E57C2", null, "Violet frames."),
  item("eyewear_shades_chrome", "Chrome Shades", "eyewear", "eyewear_shades", 140000, "epic", "#B0BEC5", null, "Polished chrome frames."),
  item("eyewear_shades_rose", "Rose Gold Shades", "eyewear", "eyewear_shades", 160000, "epic", "#E8A598", null, "Rose gold frames."),
  item("eyewear_shades_gold", "Gold Frame Shades", "eyewear", "eyewear_shades", 380000, "legendary", "#FFD700", null, "Solid gold frames."),

  // ── Accessories ──
  item("accessory_gold_chain", "Gold Chain", "accessory", "acc_chain", 400000, "legendary", "#FFD700", "#FFC107", "Heavy rope chain."),
  item("accessory_sport_watch", "Sport Watch", "accessory", "acc_watch", 38000, "uncommon", "#212121", "#9E9E9E", "Rubber strap, steel case."),
  item("accessory_studio_headphones", "Studio Headphones", "accessory", "acc_headphones", 90000, "rare", "#FAFAFA", "#212121", "Over-ears. Can't be worn with a hat."),
  item("accessory_navy_watch", "Navy Field Watch", "accessory", "acc_watch", 7500, "common", "#1A237E", "#ECEFF1", "Navy canvas strap."),
  item("accessory_court_watch", "Court Watch", "accessory", "acc_watch", 18000, "common", "#FAFAFA", "#BDBDBD", "White silicone strap."),
  item("accessory_redzone_watch", "Red Zone Watch", "accessory", "acc_watch", 32000, "uncommon", "#D50000", "#212121", "Red strap, black case."),
  item("accessory_teal_headphones", "Teal Headphones", "accessory", "acc_headphones", 42000, "uncommon", "#00BFA5", "#ECEFF1", "Teal over-ears. Can't be worn with a hat."),
  item("accessory_blackout_headphones", "Blackout Headphones", "accessory", "acc_headphones", 45000, "uncommon", "#111111", "#424242", "Matte black over-ears. Can't be worn with a hat."),
  item("accessory_red_headphones", "Red Studio Headphones", "accessory", "acc_headphones", 75000, "rare", "#D50000", "#FAFAFA", "Red over-ears. Can't be worn with a hat."),
  item("accessory_silver_chain", "Silver Chain", "accessory", "acc_chain", 80000, "rare", "#CFD8DC", "#90A4AE", "Sterling rope chain."),
  item("accessory_gold_watch", "Gold Watch", "accessory", "acc_watch", 150000, "epic", "#FFD700", "#B8860B", "Gold case and bracelet."),
  item("accessory_rose_chain", "Rose Gold Chain", "accessory", "acc_chain", 160000, "epic", "#E8A598", "#D48A7A", "Rose gold rope chain."),
  item("accessory_iced_chain", "Iced-Out Chain", "accessory", "acc_chain", 600000, "legendary", "#E3F2FD", "#B3E5FC", "Fully iced. The flex of the season."),

  // ── Level exclusives ── never sold; granted on reaching the level.
  item("hat_rookie_cap", "Rookie Cap", "hat", "hat_cap", 0, "uncommon", "#2FE38A", "#0E0F11", "Earned, not bought. Reach level 3.", { levelReward: 3 }),
  item("top_level_up_tee", "Level Up Tee", "top", "top_tee", 0, "rare", "#4C9BFF", "#FFFFFF", "Proof you put in the reps. Reach level 7.", { levelReward: 7 }),
  item("outerwear_veteran_varsity", "Veteran Varsity", "outerwear", "outerwear_varsity", 0, "epic", "#0E0F11", "#FFC23D", "Black and gold for the long haul. Reach level 12.", { levelReward: 12 }),
  item("accessory_hall_of_fame_chain", "Hall of Fame Chain", "accessory", "acc_chain", 0, "legendary", "#FFC23D", "#FFF3C4", "Only the dedicated wear this. Reach level 20.", { levelReward: 20 }),
  item("hat_dynasty_crown", "Dynasty Crown", "hat", "hat_crown", 0, "legendary", "#B07BFF", "#FFC23D", "A crown for a dynasty. Reach level 30.", { levelReward: 30 }),

  // ── Level-gated ── in the store, but only buyable at the level.
  item("shoes_pro_highs", "Pro Hightops", "shoes", "shoes_hightop", 78000, "rare", "#111111", "#2FE38A", "Pro-tier hightops. Level 5 and up.", { levelRequired: 5 }),
  item("top_elite_hoodie", "Elite Hoodie", "top", "top_hoodie", 170000, "epic", "#1B1B2F", "#B07BFF", "For players who've been around. Level 10 and up.", { levelRequired: 10 }),
  item("eyewear_shades_diamond", "Diamond Shades", "eyewear", "eyewear_shades", 450000, "legendary", "#E3F2FD", "#FFFFFF", "Cut like the real thing. Level 15 and up.", { levelRequired: 15 }),
];

/*
 * Distinct designs for items that used to differ only by colour: a pattern,
 * a pendant, or a metal finish. Applied over BASE by id.
 */
const GOLD = "#E2B43F";
const ROSE = "#E0A08E";
const ICE = "#DDEFFC";
const BLACK_METAL = "#2A2A2E";
const REWORK = {
  // Tops
  top_mvp_jersey: pat("pinstripe", { color: "#FFFFFF" }),
  top_flame_jersey: { color: "#161616", ...pat("flames", { color: "#FF6D00", color2: "#FFD54F" }), description: "Black mesh with flames licking up from the hem." },
  top_stealth_hoodie: { ...pat("digicamo", { color: "#2C2C2C", color2: "#3A3A3A" }), description: "Blackout digital camo. You see it up close or not at all." },
  top_graphite_tee: pat("heather", { color: "#78909C", color2: "#263238" }),
  top_navy_longsleeve: { name: "Breton Long Sleeve", ...pat("stripes", { color: "#FFFFFF", scale: 0.55 }), description: "Navy and white sailor stripes." },
  top_heather_hoodie: { color: "#B0B0B0", ...pat("heather", { color: "#E0E0E0", color2: "#757575" }) },
  top_retro_jersey: { ...pat("lightning", { color: "#FFC107", color2: "#00BCD4" }), description: "Purple with gold zig-zags, straight from the 90s." },
  top_sunrise_hoodie: { ...pat("fade", { color: "#FFF176" }), description: "Coral at the shoulders, fading to sunshine at the hem." },
  top_allstar_jersey: { ...pat("stars", { color: "#FFD700", scale: 0.8 }), description: "Red with a field of gold stars." },
  top_aurora_hoodie: { ...pat("tiedye", { color: "#7C4DFF", color2: "#E1F5FE" }), description: "Teal, violet and ice spiral-dyed fleece." },
  top_elite_hoodie: { ...pat("galaxy", { color: "#B07BFF", color2: "#FFFFFF" }), description: "A nebula you can wear. Level 10 and up." },
  top_level_up_tee: pat("check", { color: "#7FB8FF", scale: 1.2 }),
  // Bottoms
  bottom_camo_shorts: { color: "#7C8B4E", ...pat("camo", { color: "#33691E", color2: "#4E342E" }), description: "Woodland camo cargo shorts." },
  bottom_raw_denim: pat("heather", { color: "#3949AB", color2: "#0D1442", scale: 0.6 }),
  bottom_heather_joggers: pat("heather", { color: "#D6D6D6", color2: "#6E6E6E" }),
  bottom_sunset_shorts: { ...pat("fade", { color: "#7E57C2" }), description: "Orange to purple, like the last quarter at dusk." },
  bottom_icy_joggers: { ...pat("marble", { color: "#E1F5FE", color2: "#0277BD" }), description: "Ice-blue marble with cobalt veins." },
  bottom_galaxy_shorts: { ...pat("galaxy", { color: "#00E5FF", color2: "#FFFFFF" }), description: "Deep space, cyan nebula, real stars." },
  bottom_champion_joggers: pat("glitter", { color: "#FFF3B0", color2: "#FFFFFF" }),
  // Outerwear
  outerwear_denim: pat("heather", { color: "#64B5F6", color2: "#0D47A1", scale: 0.6 }),
  outerwear_forest_puffer: { ...pat("camo", { color: "#1B5E20", color2: "#3E2723" }), description: "Woodland camo quilted puffer." },
  outerwear_galaxy_puffer: pat("galaxy", { color: "#00E5FF", color2: "#FFFFFF" }),
  outerwear_satin_bomber: pat("marble", { color: "#AD1457", color2: "#F8BBD0", scale: 1.4 }),
  outerwear_mvp_puffer: pat("glitter", { color: "#FFF8E1", color2: "#FFFFFF" }),
  // Hats
  hat_ocean_wave: { ...pat("chevron", { color: "#004D40", scale: 0.6 }), description: "Teal snapback with rolling waves." },
  hat_sunset_cap: pat("fade", { color: "#7E57C2" }),
  hat_courtside_beanie: pat("stripes", { color: "#FFFFFF", scale: 0.5 }),
  hat_arctic_beanie: { color: "#4FC3F7", ...pat("dots", { color: "#FFFFFF", scale: 0.5 }), description: "Ice-blue knit with snowflake dots." },
  hat_safari_bucket: { color: "#D7B98E", ...pat("leopard", { color: "#3E2723", color2: "#8D6E63" }), description: "Leopard-print canvas bucket." },
  hat_neon_bucket: { ...pat("splatter", { color: "#212121", color2: "#FF4081" }), description: "Volt bucket with black and pink paint splatter." },
  hat_storm_helmet: pat("lightning", { color: "#FFEB3B", color2: "#FFFFFF" }),
  hat_gold_crown: { metalColor: GOLD },
  hat_dynasty_crown: { metalColor: "#9C7BEA" },
  // Shoes
  shoes_cotton_candy: pat("tiedye", { color: "#81D4FA", color2: "#FFFFFF", scale: 0.5 }),
  shoes_aurora_runners: pat("fade", { color: "#7C4DFF" }),
  shoes_infrared_highs: pat("splatter", { color: "#212121", color2: "#FFFFFF", scale: 0.7 }),
  shoes_gold_highs: pat("glitter", { color: "#FFF3B0", color2: "#FFFFFF" }),
  // Eyewear
  eyewear_shades_tortoise: { color: "#A1662F", ...pat("tortoise", { color: "#3E2723", color2: "#E0B070" }) },
  eyewear_shades_crystal: pat("marble", { color: "#FFFFFF", color2: "#B3E5FC", scale: 0.3 }),
  // Accessories
  accessory_gold_chain: { name: "Gold Cuban Link", model: "acc_chain_cuban", metalColor: GOLD, description: "Heavy flat Cuban links in solid gold." },
  accessory_silver_chain: { name: "Silver Medallion", description: "Sterling chain with a struck star medallion." },
  accessory_rose_chain: { name: "Rose Gold Heart", model: "acc_chain_heart", metalColor: ROSE, description: "Rose gold chain with a heart pendant." },
  accessory_iced_chain: { model: "acc_chain_diamond", metalColor: ICE, description: "Iced links and a cut diamond. The flex of the season." },
  accessory_hall_of_fame_chain: { model: "acc_chain_trophy", metalColor: GOLD, description: "Gold trophy pendant. Only the dedicated wear this. Reach level 20." },
  accessory_gold_watch: { metalColor: GOLD },
  accessory_redzone_watch: { metalColor: BLACK_METAL },
  accessory_sport_watch: { metalColor: "#9E9E9E" },
};

const NEW = [
  // ── Tops ──
  item("top_woodland_tee", "Woodland Camo Tee", "top", "top_tee", 32000, "uncommon", "#7C8B4E", "#33691E", "Classic woodland camo.", pat("camo", { color2: "#4E342E" })),
  item("top_polka_tee", "Polka Dot Tee", "top", "top_tee", 19000, "common", "#FAFAFA", "#111111", "Black dots on white.", pat("dots")),
  item("top_tiedye_tee", "Tie-Dye Tee", "top", "top_tee", 30000, "uncommon", "#FF4081", "#FFEB3B", "Hand-spun spiral dye.", pat("tiedye", { color2: "#00B0FF" })),
  item("top_marble_tee", "Marble Tee", "top", "top_tee", 66000, "rare", "#F5F5F5", "#9E9E9E", "White marble with grey veins.", pat("marble", { color2: "#424242" })),
  item("top_leopard_tee", "Leopard Tee", "top", "top_tee", 68000, "rare", "#E0B16A", "#2B1A10", "Leopard print. Loud on purpose.", pat("leopard", { color2: "#8D5A2B" })),
  item("top_cosmos_tee", "Cosmos Tee", "top", "top_tee", 150000, "epic", "#0B0B2B", "#FF4FD8", "Pink nebula, real stars.", pat("galaxy", { color2: "#FFFFFF" })),
  item("top_flannel_longsleeve", "Buffalo Check Flannel", "top", "top_longsleeve", 34000, "uncommon", "#B71C1C", "#111111", "Red and black buffalo check.", pat("check", { scale: 1.6 })),
  item("top_argyle_longsleeve", "Clubhouse Argyle", "top", "top_longsleeve", 42000, "uncommon", "#1B5E20", "#81C784", "Green argyle with cream lines.", pat("argyle", { color2: "#FFF8E1" })),
  item("top_chevron_jersey", "Throwback Chevron Jersey", "top", "top_jersey", 45000, "uncommon", "#0D47A1", "#FFC107", "Blue with gold chevrons.", pat("chevron")),
  item("top_digi_jersey", "Desert Digi Jersey", "top", "top_jersey", 82000, "rare", "#C8B68E", "#8D7B55", "Desert digital camo.", pat("digicamo", { color2: "#5D4037" })),
  item("top_tartan_hoodie", "Tartan Hoodie", "top", "top_hoodie", 72000, "rare", "#1B3A2A", "#0D1B3E", "Black Watch tartan fleece.", pat("plaid", { color2: "#C62828" })),
  item("top_splatter_hoodie", "Paint Splatter Hoodie", "top", "top_hoodie", 78000, "rare", "#212121", "#00E5FF", "Black fleece hit with cyan and pink.", pat("splatter", { color2: "#FF4081" })),
  item("top_thunder_hoodie", "Thunder Hoodie", "top", "top_hoodie", 185000, "epic", "#1A1A2E", "#FFEB3B", "Storm-black with lightning bolts.", pat("lightning", { color2: "#FFFFFF" })),

  // ── Bottoms ──
  item("bottom_gingham_shorts", "Gingham Shorts", "bottom", "bottom_shorts", 19000, "common", "#FFFFFF", "#4FC3F7", "Picnic-blanket blue check.", pat("check")),
  item("bottom_tiedye_shorts", "Tie-Dye Shorts", "bottom", "bottom_shorts", 33000, "uncommon", "#7C4DFF", "#00E5FF", "Purple and cyan spiral dye.", pat("tiedye", { color2: "#FFFFFF" })),
  item("bottom_flame_shorts", "Flame Shorts", "bottom", "bottom_shorts", 74000, "rare", "#111111", "#FF3D00", "Hot from the hem up.", pat("flames", { color2: "#FFD600" })),
  item("bottom_tartan_pants", "Tartan Trousers", "bottom", "bottom_pants", 43000, "uncommon", "#8E1B1B", "#1A237E", "Royal Stewart tartan.", pat("plaid", { color2: "#FFD54F" })),
  item("bottom_digi_joggers", "Urban Digi Joggers", "bottom", "bottom_joggers", 72000, "rare", "#9E9E9E", "#616161", "Grey digital camo.", pat("digicamo", { color2: "#212121" })),
  item("bottom_leopard_joggers", "Snow Leopard Joggers", "bottom", "bottom_joggers", 155000, "epic", "#ECEFF1", "#263238", "White leopard print.", pat("leopard", { color2: "#90A4AE" })),

  // ── Outerwear ──
  item("outerwear_camo_bomber", "Camo Bomber", "outerwear", "outerwear_bomber", 88000, "rare", "#7C8B4E", "#33691E", "Woodland camo flight jacket.", pat("camo", { color2: "#3E2723" })),
  item("outerwear_tiedye_puffer", "Tie-Dye Puffer", "outerwear", "outerwear_puffer", 92000, "rare", "#FF6E40", "#FFEB3B", "Sunset spiral-dyed puffer.", pat("tiedye", { color2: "#E040FB" })),
  item("outerwear_arctic_puffer", "Arctic Digi Puffer", "outerwear", "outerwear_puffer", 165000, "epic", "#ECEFF1", "#B0BEC5", "Snow digital camo.", pat("digicamo", { color2: "#607D8B" })),
  item("outerwear_flame_varsity", "Flame Varsity", "outerwear", "outerwear_varsity", 175000, "epic", "#111111", "#FF3D00", "Black wool with flames up the body.", pat("flames", { color2: "#FFD600" })),
  item("outerwear_leopard_bomber", "Leopard Bomber", "outerwear", "outerwear_bomber", 195000, "epic", "#D9A35B", "#2B1A10", "Leopard satin bomber.", pat("leopard", { color2: "#7A4A22" })),

  // ── Hats ──
  item("hat_camo_cap", "Camo Cap", "hat", "hat_cap", 29000, "uncommon", "#7C8B4E", "#33691E", "Woodland camo snapback.", pat("camo", { color2: "#4E342E" })),
  item("hat_stars_beanie", "Star Beanie", "hat", "hat_beanie", 31000, "uncommon", "#0D1B3E", "#FFFFFF", "Navy knit covered in stars.", pat("stars", { scale: 0.6 })),
  item("hat_plaid_bucket", "Plaid Bucket", "hat", "hat_bucket", 33000, "uncommon", "#B71C1C", "#111111", "Red tartan bucket.", pat("plaid", { color2: "#FFD54F", scale: 0.7 })),
  item("hat_flame_cap", "Flame Cap", "hat", "hat_cap", 68000, "rare", "#111111", "#FF3D00", "Flames off the brim.", pat("flames", { color2: "#FFD600" })),
  item("hat_leopard_bucket", "Leopard Bucket", "hat", "hat_bucket", 72000, "rare", "#E0B16A", "#2B1A10", "Leopard print bucket.", pat("leopard", { color2: "#8D5A2B" })),
  item("hat_galaxy_helmet", "Galaxy Helmet", "hat", "hat_helmet", 170000, "epic", "#0B0B2B", "#7C4DFF", "Deep-space shell with a violet visor.", pat("galaxy", { color: "#FF4FD8", color2: "#FFFFFF" })),

  // ── Shoes ──
  item("shoes_camo_runners", "Camo Runners", "shoes", "shoes_sneaker", 43000, "uncommon", "#7C8B4E", "#FFFFFF", "Woodland camo uppers.", pat("camo", { color: "#33691E", color2: "#4E342E" })),
  item("shoes_splatter_kicks", "Splatter Kicks", "shoes", "shoes_sneaker", 76000, "rare", "#FAFAFA", "#212121", "White canvas, paint everywhere.", pat("splatter", { color2: "#FF1744" })),
  item("shoes_python_highs", "Python Highs", "shoes", "shoes_hightop", 160000, "epic", "#C9B27C", "#FFFFFF", "Snakeskin high-tops.", pat("scales", { color: "#3E2F1C", color2: "#6B5634" })),

  // ── Eyewear ──
  item("eyewear_shades_marble", "Marble Shades", "eyewear", "eyewear_shades", 36000, "uncommon", "#F5F5F5", null, "White marble frames.", pat("marble", { color: "#9E9E9E", color2: "#424242", scale: 0.3 })),
  item("eyewear_shades_leopard", "Leopard Shades", "eyewear", "eyewear_shades", 68000, "rare", "#E0B16A", null, "Leopard print frames.", pat("leopard", { color: "#2B1A10", color2: "#8D5A2B", scale: 0.4 })),
  item("eyewear_shades_galaxy", "Galaxy Shades", "eyewear", "eyewear_shades", 150000, "epic", "#0B0B2B", null, "Nebula frames.", pat("galaxy", { color: "#FF4FD8", color2: "#FFFFFF", scale: 0.3 })),

  // ── Chains: a pendant each ──
  item("accessory_dogtag_chain", "Dog Tag Chain", "accessory", "acc_chain_dogtag", 42000, "uncommon", "#B0BEC5", "#CFD8DC", "Stamped steel tag on a ball chain."),
  item("accessory_star_chain", "Star Chain", "accessory", "acc_chain_star", 85000, "rare", "#E0E0E0", "#ECEFF1", "Silver chain, bevelled star."),
  item("accessory_cuban_silver", "Silver Cuban Link", "accessory", "acc_chain_cuban", 88000, "rare", "#CFD8DC", "#B0BEC5", "Heavy flat Cuban links in sterling."),
  item("accessory_hoops_chain", "Hoops Chain", "accessory", "acc_chain_ball", 90000, "rare", "#FF7A1A", "#FF7A1A", "Gold chain with a basketball.", { metalColor: GOLD }),
  item("accessory_gridiron_chain", "Gridiron Chain", "accessory", "acc_chain_football", 90000, "rare", "#7B4A2A", "#7B4A2A", "Gold chain with a football.", { metalColor: GOLD }),
  item("accessory_bolt_chain", "Lightning Chain", "accessory", "acc_chain_bolt", 155000, "epic", "#FFD600", "#FFD600", "A gold lightning bolt.", { metalColor: GOLD }),
  item("accessory_blackout_cuban", "Blackout Cuban", "accessory", "acc_chain_cuban", 165000, "epic", "#2A2A2E", "#2A2A2E", "Black-plated Cuban links.", { metalColor: BLACK_METAL }),
  item("accessory_number_one_chain", "Number One Chain", "accessory", "acc_chain_number", 170000, "epic", "#FFD54F", "#FFD54F", "A gold #1. Say less.", { metalColor: GOLD }),
  item("accessory_kings_chain", "King's Chain", "accessory", "acc_chain_crown", 420000, "legendary", "#FFD54F", "#FFD54F", "Gold links, gold crown, jewels and all.", { metalColor: GOLD }),

  // ── Watches / headphones ──
  item("accessory_camo_watch", "Camo Field Watch", "accessory", "acc_watch", 36000, "uncommon", "#7C8B4E", "#33691E", "Camo strap, gunmetal case.", { metalColor: "#5F6368", ...pat("camo", { color2: "#4E342E", scale: 0.3 }) }),
  item("accessory_galaxy_headphones", "Galaxy Headphones", "accessory", "acc_headphones", 155000, "epic", "#0B0B2B", "#7C4DFF", "Nebula band, violet cups. Can't be worn with a hat.", pat("galaxy", { color: "#FF4FD8", color2: "#FFFFFF", scale: 0.4 })),

  // ── Open-front jackets: worn over the top, so your fit shows ──
  item("outerwear_open_puffer", "Open Puffer", "outerwear", "outerwear_puffer_open", 92000, "rare", "#212121", "#E53935", "Black quilted puffer worn open over your top."),
  item("outerwear_open_sky_puffer", "Sky Puffer, Open", "outerwear", "outerwear_puffer_open", 46000, "uncommon", "#90CAF9", "#1565C0", "Ice-blue puffer, unzipped."),
  item("outerwear_open_galaxy_puffer", "Open Galaxy Puffer", "outerwear", "outerwear_puffer_open", 195000, "epic", "#311B92", "#00E5FF", "Deep space puffer, worn open.", pat("galaxy", { color: "#00E5FF", color2: "#FFFFFF" })),
  item("outerwear_open_letterman", "Open Letterman", "outerwear", "outerwear_varsity_open", 165000, "epic", "#4A148C", "#FFD700", "The letterman jacket, snaps undone."),
  item("outerwear_open_satin_bomber", "Open Satin Bomber", "outerwear", "outerwear_bomber_open", 84000, "rare", "#880E4F", "#F8BBD0", "Plum satin bomber, worn open."),

  // ── Headbands ──
  item("hat_white_headband", "White Headband", "hat", "hat_headband", 9000, "common", "#FAFAFA", "#D32F2F", "Classic white sweatband."),
  item("hat_black_headband", "Black Headband", "hat", "hat_headband", 9000, "common", "#212121", "#FAFAFA", "Blackout sweatband."),
  item("hat_team_headband", "Team Headband", "hat", "hat_headband", 30000, "uncommon", "#1565C0", "#FFD700", "Blue and gold game-day band."),
  item("hat_tiedye_headband", "Tie-Dye Headband", "hat", "hat_headband", 38000, "uncommon", "#FF6E40", "#FFEB3B", "Sunset spiral band.", pat("tiedye", { color2: "#E040FB", scale: 0.4 })),

  // ── Wristbands ──
  item("accessory_game_band", "Game Band", "accessory", "acc_bracelet", 7500, "common", "#00C853", "#111111", "Rubber wristband for game day."),
  item("accessory_ice_band", "Ice Band", "accessory", "acc_bracelet", 32000, "uncommon", "#E3F2FD", "#90CAF9", "Frosted blue wristband."),
  item("accessory_lightning_band", "Lightning Band", "accessory", "acc_bracelet", 60000, "rare", "#212121", "#FFD600", "Black band, bolt energy.", pat("lightning", { scale: 0.3 })),

  // ── More drip ──
  item("top_scales_jersey", "Dragonscale Jersey", "top", "top_jersey", 82000, "rare", "#00695C", "#A7FFEB", "Iridescent scaled mesh.", pat("scales", { color2: "#004D40" })),
  item("top_argyle_longsleeve", "Argyle Longsleeve", "top", "top_longsleeve", 44000, "uncommon", "#263238", "#FFB300", "Club argyle knit.", pat("argyle", { color2: "#ECEFF1" })),
  item("bottom_lightning_joggers", "Storm Joggers", "bottom", "bottom_joggers", 78000, "rare", "#1A1A2E", "#FFD600", "Charged-up joggers.", pat("lightning", { color2: "#7C4DFF" })),
  item("outerwear_leopard_puffer", "Leopard Puffer", "outerwear", "outerwear_puffer", 185000, "epic", "#E0B16A", "#2B1A10", "Wild quilted puffer.", pat("leopard", { color2: "#8D5A2B" })),
  item("shoes_volt_highs", "Volt Highs", "shoes", "shoes_hightop", 72000, "rare", "#CCFF00", "#111111", "Electric volt high-tops."),
  item("hat_heather_beanie", "Heather Beanie", "hat", "hat_beanie", 14000, "common", "#9E9E9E", "#616161", "Everyday heather knit.", pat("heather", { color2: "#BDBDBD" })),
];

/*
 * New frame and case styles, each in the same run of colourways as the
 * originals: one template per style, `color` / `secondaryColor` / pattern /
 * metal make each one its own item.
 *
 * Eyewear: `color` is the frame, `secondaryColor` the rivets / studs
 * (wayfarer, cat-eye). Watches: `color` is the strap (and the rugged case),
 * `secondaryColor` the accent part of each case — the digital's case, the
 * diver's bezel, the chrono's sub-dials, the dress watch's dial, the rugged's
 * bezel — and `metalColor` the steel.
 */
const EYEWEAR_STYLES = [
  { model: "eyewear_aviator", key: "aviator", name: "Aviators", blurb: "Teardrop lenses, wire frame, double bridge." },
  { model: "eyewear_round", key: "round", name: "Round Specs", blurb: "Perfectly round lenses on a thin wire frame." },
  { model: "eyewear_wayfarer", key: "wayfarer", name: "Wayfarers", blurb: "Thick square frames with corner rivets." },
  { model: "eyewear_shield", key: "shield", name: "Shield Visor", blurb: "One wraparound lens, brow bar on top." },
  { model: "eyewear_cateye", key: "cateye", name: "Cat-Eyes", blurb: "Upswept wings with studded corners." },
];
const EYEWEAR_COLOURS = [
  { key: "black", name: "Blackout", price: 30000, rarity: "uncommon", color: "#0A0A0A", secondary: "#C0C0C0", note: "Matte black." },
  { key: "red", name: "Red Line", price: 16000, rarity: "common", color: "#D50000", secondary: "#FFFFFF", note: "Red." },
  { key: "white", name: "Whiteout", price: 18000, rarity: "common", color: "#FAFAFA", secondary: "#212121", note: "Glossy white." },
  { key: "tortoise", name: "Tortoise", price: 28000, rarity: "uncommon", color: "#A1662F", secondary: "#E0B070", note: "Classic tortoiseshell.", extra: pat("tortoise", { color: "#3E2723", color2: "#E0B070" }) },
  { key: "ice", name: "Ice Blue", price: 32000, rarity: "uncommon", color: "#4FC3F7", secondary: "#FFFFFF", note: "Cool blue." },
  { key: "neon", name: "Neon", price: 65000, rarity: "rare", color: "#C6FF00", secondary: "#111111", note: "Volt." },
  { key: "amethyst", name: "Amethyst", price: 70000, rarity: "rare", color: "#7E57C2", secondary: "#E1BEE7", note: "Violet." },
  { key: "chrome", name: "Chrome", price: 140000, rarity: "epic", color: "#B0BEC5", secondary: "#FFFFFF", note: "Polished chrome." },
  { key: "rose", name: "Rose Gold", price: 160000, rarity: "epic", color: "#E8A598", secondary: "#FFF3E0", note: "Rose gold." },
  { key: "gold", name: "Gold", price: 380000, rarity: "legendary", color: "#FFD700", secondary: "#FFFFFF", note: "Solid gold, diamond studs." },
];

const WATCH_STYLES = [
  { model: "acc_watch_digital", key: "digital", name: "Digital Watch", blurb: "Square sports digital with steel pushers." },
  { model: "acc_watch_diver", key: "diver", name: "Diver Watch", blurb: "Big steel case, notched dive bezel." },
  { model: "acc_watch_chrono", key: "chrono", name: "Chronograph", blurb: "Three sub-dials, pushers by the crown." },
  { model: "acc_watch_dress", key: "dress", name: "Dress Watch", blurb: "Slim case, clean dial, thin strap." },
  { model: "acc_watch_rugged", key: "rugged", name: "Rugged Watch", blurb: "Chunky octagonal case with steel studs." },
];
const WATCH_COLOURS = [
  { key: "navy", name: "Navy", price: 9000, rarity: "common", color: "#1A237E", secondary: "#ECEFF1", note: "Navy strap, white accents." },
  { key: "court", name: "Court", price: 18000, rarity: "common", color: "#FAFAFA", secondary: "#424242", note: "White strap, charcoal accents." },
  { key: "stealth", name: "Stealth", price: 38000, rarity: "uncommon", color: "#212121", secondary: "#9E9E9E", note: "All black, grey accents.", extra: { metalColor: "#9E9E9E" } },
  { key: "redzone", name: "Red Zone", price: 32000, rarity: "uncommon", color: "#D50000", secondary: "#212121", note: "Red strap, black steel.", extra: { metalColor: BLACK_METAL } },
  { key: "camo", name: "Camo", price: 36000, rarity: "uncommon", color: "#7C8B4E", secondary: "#33691E", note: "Woodland camo, gunmetal.", extra: { metalColor: "#5F6368", ...pat("camo", { color2: "#4E342E", scale: 0.3 }) } },
  { key: "ice", name: "Ice", price: 34000, rarity: "uncommon", color: "#4FC3F7", secondary: "#FFFFFF", note: "Ice-blue strap, white accents." },
  { key: "volt", name: "Volt", price: 66000, rarity: "rare", color: "#C6FF00", secondary: "#111111", note: "Volt strap, black accents." },
  { key: "royal", name: "Royal", price: 72000, rarity: "rare", color: "#7E57C2", secondary: "#FFD700", note: "Purple strap, gold accents.", extra: { metalColor: GOLD } },
  { key: "rose", name: "Rose Gold", price: 150000, rarity: "epic", color: "#E8A598", secondary: "#FFF3E0", note: "Blush strap, rose gold case.", extra: { metalColor: ROSE } },
  { key: "gold", name: "Solid Gold", price: 360000, rarity: "legendary", color: "#FFD700", secondary: "#111111", note: "Gold everything, black accents.", extra: { metalColor: GOLD } },
];

/** Rarity for a price, by the bands above. */
const rarityFor = (price) => (price < 25000 ? "common" : price < 60000 ? "uncommon" : price < 120000 ? "rare" : price < 260000 ? "epic" : "legendary");

/**
 * Shop order for a style × colourway grid, and a price for each place in it.
 * The shop lists by price, so the price decides the order: colourways climb
 * from cheapest to dearest, but each one is spread over a stretch of the
 * list (key = colour rank + 1.1 × its nth style), and the styles are dealt so
 * no two neighbours share a colour or a style. The price then rises
 * smoothly with the position, `from` → `to`.
 */
function shopRun(styles, colours, { from, to }) {
  const ranked = [...colours].sort((a, b) => a.price - b.price);
  const slots = [];
  ranked.forEach((c, ci) => styles.forEach((_, j) => slots.push({ c, ci, key: ci + 1.1 * j })));
  slots.sort((a, b) => a.key - b.key);
  // Deal styles: each colourway gets every style once; a style never repeats within three places.
  const used = ranked.map(() => new Set());
  const pick = new Array(slots.length);
  const deal = (i) => {
    if (i === slots.length) return true;
    for (let k = 0; k < styles.length; k++) {
      const st = (k + i * 2) % styles.length;
      if (used[slots[i].ci].has(st) || pick[i - 1] === st || pick[i - 2] === st) continue;
      used[slots[i].ci].add(st);
      pick[i] = st;
      if (deal(i + 1)) return true;
      used[slots[i].ci].delete(st);
    }
    return false;
  };
  if (!deal(0)) throw new Error("shopRun: no arrangement");
  const max = slots[slots.length - 1].key;
  let last = 0;
  return slots.map((x, i) => {
    let price = from * Math.pow(to / from, x.key / max);
    price = Math.round(price / (price >= 100000 ? 1000 : 500)) * (price >= 100000 ? 1000 : 500);
    if (price <= last) price = last + (last >= 100000 ? 1000 : 500);
    last = price;
    return { style: styles[pick[i]], colour: x.c, price, rarity: rarityFor(price) };
  });
}

const STYLED = [
  ...shopRun(EYEWEAR_STYLES, EYEWEAR_COLOURS, { from: 12000, to: 420000 }).map(({ style: st, colour: c, price, rarity }) =>
    item(`eyewear_${st.key}_${c.key}`, `${c.name} ${st.name}`, "eyewear", st.model, price, rarity, c.color, c.secondary, `${st.blurb} ${c.note}`, c.extra ?? {})
  ),
  ...shopRun(WATCH_STYLES, WATCH_COLOURS, { from: 9000, to: 400000 }).map(({ style: st, colour: c, price, rarity }) =>
    item(`accessory_${st.key}_watch_${c.key}`, `${c.name} ${st.name}`, "accessory", st.model, price, rarity, c.color, c.secondary, `${st.blurb} ${c.note}`, c.extra ?? {})
  ),
];

/* New chains: two link styles without a pendant (rope, tennis) and four lucky pendants. */
const CHAINS = [
  item("accessory_clover_chain", "Four-Leaf Chain", "accessory", "acc_chain_clover", 42000, "uncommon", "#2E7D32", "#2E7D32", "Gold chain, green four-leaf clover.", { metalColor: GOLD }),
  item("accessory_horseshoe_chain", "Lucky Horseshoe Chain", "accessory", "acc_chain_horseshoe", 46000, "uncommon", "#B0BEC5", "#B0BEC5", "Steel horseshoe, open end up to hold the luck."),
  item("accessory_lucky_dice_chain", "Lucky Dice Chain", "accessory", "acc_chain_dice", 78000, "rare", "#FAFAFA", "#FAFAFA", "A white die on a silver chain. Always rolls a five."),
  item("accessory_rope_silver", "Silver Rope Chain", "accessory", "acc_chain_rope", 85000, "rare", "#CFD8DC", "#CFD8DC", "Twisted sterling rope."),
  item("accessory_house_chip_chain", "House Chip Chain", "accessory", "acc_chain_chip", 92000, "rare", "#C62828", "#C62828", "A red house chip on a gold chain.", { metalColor: GOLD }),
  item("accessory_high_roller_chain", "High Roller Chain", "accessory", "acc_chain_chip", 160000, "epic", "#151515", "#151515", "A black high-roller chip on gold.", { metalColor: GOLD }),
  item("accessory_tennis_emerald", "Emerald Tennis Chain", "accessory", "acc_chain_tennis", 175000, "epic", "#00C853", "#00C853", "A line of emeralds set in silver."),
  item("accessory_rope_gold", "Gold Rope Chain", "accessory", "acc_chain_rope", 180000, "epic", "#FFD54F", "#FFD54F", "Thick twisted gold rope.", { metalColor: GOLD }),
  item("accessory_tennis_ruby", "Ruby Tennis Chain", "accessory", "acc_chain_tennis", 195000, "epic", "#D50000", "#D50000", "Rubies set in gold, stone to stone.", { metalColor: GOLD }),
  item("accessory_tennis_iced", "Iced Tennis Chain", "accessory", "acc_chain_tennis", 480000, "legendary", "#FFFFFF", "#FFFFFF", "Diamonds all the way round. The quiet flex.", { metalColor: ICE }),
];

export const CATALOG = [...BASE.map((it) => (REWORK[it.id] ? { ...it, ...REWORK[it.id] } : it)), ...NEW, ...STYLED, ...CHAINS];
