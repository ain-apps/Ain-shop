package com.ainshop.app.data

import com.google.gson.annotations.SerializedName

// AIN Shop — data models.
// These mirror the server's answers at https://ain-shop.natimedwed.workers.dev
// (see the website reference in ../ain-shop-android-test/site/_worker.js).
// The app never calls OpenAI or any AI service directly; the server holds
// the keys and the app only ever sends query text.

// ---- search ----

data class SearchRequest(
    val query: String,
    val stores: List<String> = emptyList(),
    @SerializedName("min_price") val minPrice: Double? = null,
    @SerializedName("max_price") val maxPrice: Double? = null,
    val near: String = "",
    @SerializedName("near_me") val nearMe: Boolean = false,
    val country: String = "US",
    val currency: String = "USD",
    /** "delivery" or "pickup" — fastest delivery / pickup near me. */
    val fast: String? = null,
    /** true = skip the server cache entirely (price-drop checks, deals). */
    val fresh: Boolean = false,
    val zip: String = "",
    val loc: LocPayload? = null,
    /** true ONLY after the "which kind?" question was asked and answered
     *  any / I don't know / show me — the server then searches the broad
     *  item instead of asking again (same as the iPhone, build 121/Dec 22).
     *  null = not sent (Gson skips nulls). */
    @SerializedName("broad_ok") val broadOk: Boolean? = null,
    /** Test 137: RECIPE — the dish they want to make; query then holds its
     *  ingredients joined by "and" (all searched at once, grocery stores). null = not sent. */
    @SerializedName("recipe") val recipe: String? = null,
    /** Test 138 (Rule 4, kosher): a symbol was asked — the query holds the item only; every result comes back with symbol_line. null = not sent. */
    @SerializedName("symbol_report") val symbolReport: Boolean? = null,
)

/** The server's "which kind?" question for a vague item. */
data class ClarifyPayload(
    val item: String = "",
    val options: List<String> = emptyList(),
    val queries: List<String>? = null,
)

/** One written review the store itself published (worker reads up to 6). */
data class ReviewTextItem(
    val text: String = "",
    val rating: Double? = null,
)

data class LocPayload(
    val city: String = "",
    val region: String = "",
    val country: String = "US",
)

data class Product(
    /** Test 138: "shows OU" / "no symbol listed" — from the listing only, never a verdict (symbol_report searches). */
    @SerializedName("symbol_line") val symbolLine: String? = null,
    /** Test 138: labelled closest — the asked word this item does NOT have ("Snoopy"). */
    @SerializedName("closest_missing") val closestMissing: String? = null,
    /** Test 139 (R4): the name the listing says when it was matched only by SOUND ("Bluey" for "Bluee"); labelled. */
    @SerializedName("named_closest") val namedClosest: String? = null,
    /** Test 139 (R5): the closest kind this item is ("headphones" when earbuds were asked); labelled. */
    @SerializedName("closest_kind") val closestKind: String? = null,
    val title: String = "",
    val price: Double? = null,
    val currency: String = "USD",
    val store: String = "",
    val url: String = "",
    val image: String? = null,
    val rating: Double? = null,
    val reviews: Int? = null,
    @SerializedName("in_stock") val inStock: Boolean? = null,
    val brand: String? = null,
    val color: String? = null,
    /** Delivery time in the store page's own words — never guessed. */
    val delivery: String? = null,
    /** "store_page" | "store_api" | "search" */
    @SerializedName("price_source") val priceSource: String? = null,
    @SerializedName("checked_at") val checkedAt: Long? = null,
    /** Higher old price, when the page says one — this is what makes a deal. */
    @SerializedName("was_price") val wasPrice: Double? = null,
    val local: String? = null,
    /** The server's short spoken name, when it sends one. */
    @SerializedName("short_name") val shortName: String? = null,
    /** Dec 25 audit: a paid (sponsored) placement — always said "Sponsored: …" (see spokenName). */
    val sponsored: Boolean? = null,
    val seller: String? = null,
    /** Returns policy — a string or an object on different stores, so it is
     *  read loosely (see Product.returnsText()). Never invented. */
    val returns: com.google.gson.JsonElement? = null,
    /** Size/option — a string or an object, read loosely. */
    val variant: com.google.gson.JsonElement? = null,
    val size: String? = null,
    @SerializedName("price_confirmed") val priceConfirmed: Boolean? = null,
    @SerializedName("checkout_url") val checkoutUrl: String? = null,
    @SerializedName("reviews_text") val reviewsText: List<ReviewTextItem>? = null,
) {
    /** Dec 25 audit (= web textkit.js shortName): the spoken name — the server's short name when it
     *  sends one, else the title — and a sponsored item ALWAYS starts "Sponsored: " (the short name
     *  used to drop the server's title prefix, so paid placement went unsaid). */
    fun spokenName(max: Int = 60): String {
        val spon = Regex("^\\s*sponsored\\s*:\\s*", RegexOption.IGNORE_CASE)
        val isSpon = sponsored == true || spon.containsMatchIn(title)
        val base = (shortName?.takeIf { it.isNotBlank() } ?: title).replace(spon, "").trim().take(max).ifBlank { "item" }
        return if (isSpon) "Sponsored: $base" else base
    }
    /** Plain text of the returns field, or "" when the listing does not say. */
    fun returnsText(): String = looseText(returns, listOf("text", "summary"))
    /** Plain text of the variant/size/option, or "". */
    fun optionText(): String = looseText(variant, listOf("name", "title", "text", "value")).ifEmpty { size.orEmpty() }

    private fun looseText(e: com.google.gson.JsonElement?, keys: List<String>): String {
        if (e == null || e.isJsonNull) return ""
        if (e.isJsonPrimitive) return e.asString.trim()
        if (e.isJsonObject) {
            val o = e.asJsonObject
            for (k in keys) { val v = o.get(k); if (v != null && v.isJsonPrimitive) return v.asString.trim() }
        }
        return ""
    }
}

data class SearchResponse(
    /** The server sends the query back as plain text (`query: q`). It was
     *  typed as an object before Dec 22, 2026, which made Gson throw on
     *  EVERY search answer — Android search could never have worked. */
    val query: String? = null,
    val products: List<Product> = emptyList(),
    /** The server's true count of good matches (before the top-3 cut). */
    val total: Int = 0,
    /** true = first answer came back early; the rest are still being checked. */
    val partial: Boolean = false,
    @SerializedName("searched_at") val searchedAt: Long = 0,
    val source: String? = null,
    val error: String? = null,
    /** "clarify" when the server asks which kind first (vague item). */
    val command: String? = null,
    @SerializedName("needs_type") val needsType: Boolean? = null,
    val clarify: ClarifyPayload? = null,
    /** The spoken question that goes with clarify. */
    val say: String? = null,
    /** Dec 23 parity: "make_recipe" when the server turned a dish into its ingredients. */
    val intent: String? = null,
    /** Recipe to cart (= web buywalk setPendingRecipe): the dish and one group per ingredient. */
    val recipe: RecipeInfo? = null,
    val results: List<SearchGroup>? = null,
    /** Test 137 round 2: the server's search-limit facts on every answer (left, limit, warn_at, reset_at…). */
    val limits: com.google.gson.JsonObject? = null,
    /** Test 138 (Rule 3): {missing:[...], what} when only labelled closest items came back; say then holds the closest line. */
    val closest: com.google.gson.JsonObject? = null,
    /** Test 138 (Rule 3): nothing kept every must (kind / audience / colour); say holds the honest line. */
    /** test 139: the server sends WHICH must is missing ("kind" / "audience" / "color" / "named") — a string, so it is read as one
     *  (as a Boolean it always read false and must_say never reached the Android live voice). */
    @SerializedName("must_missing") val mustMissing: String? = null,
    /** Test 139 (R4): {heard:[...], matched:[...]} — a named word matched only by sound; say holds the labelled line. */
    @SerializedName("named_heard") val namedHeard: com.google.gson.JsonObject? = null,
    /** Test 139 (R5): {asked, kind} — nothing of the asked kind, the closest kind kept labelled; say holds the line. */
    @SerializedName("kind_closest") val kindClosest: com.google.gson.JsonObject? = null,
    @SerializedName("weak_top") val weakTop: List<String>? = null,   // test 140 (rule f): the early list's top 3 are weak (kind / stock / store / price)
    @SerializedName("symbol_report") val symbolReport: Boolean? = null,
)

data class RecipeInfo(val dish: String = "", val ingredients: List<String> = emptyList())
data class SearchGroup(val query: String = "", val products: List<Product> = emptyList())

/** A store's own site, read by the server ("open Walmart"). */
data class StoreResponse(
    val store: String = "",
    val url: String = "",
    val partner: Boolean = false,
    val readable: Boolean = false,
    val products: List<Product> = emptyList(),
    val total: Int = 0,
    @SerializedName("on_sale") val onSale: List<Product> = emptyList(),
    val note: String = "",
    val error: String? = null,
)

/** What a product looks like, from its photo description — plus everything
 *  the server could read from the store's own page just now.
 *  NOTE: there is no review TEXT here. The server returns a star rating
 *  and a review count, plus the page's description and highlights. Full
 *  buyer words need a server-side review reader (see README.md); the app
 *  never invents review text. `page_read` is false when the store does
 *  not allow its pages to be read automatically. */
data class DetailsResponse(
    val url: String = "",
    val store: String = "",
    @SerializedName("page_read") val pageRead: Boolean = false,
    @SerializedName("page_note") val pageNote: String? = null,
    val title: String? = null,
    val price: Double? = null,
    @SerializedName("was_price") val wasPrice: Double? = null,
    val currency: String? = null,
    @SerializedName("checked_at") val checkedAt: Long? = null,
    val rating: Double? = null,
    val reviews: Int? = null,
    val brand: String? = null,
    val color: String? = null,
    @SerializedName("in_stock") val inStock: Boolean? = null,
    val seller: String? = null,
    val description: String? = null,
    val specs: List<String> = emptyList(),
    val highlights: List<String> = emptyList(),
    val looks: String? = null,
    val image: String? = null,
    val error: String? = null,
    /** Written reviews the store published (the worker reads up to 6). */
    @SerializedName("reviews_text") val reviewsText: List<ReviewTextItem>? = null,
    val returns: com.google.gson.JsonElement? = null,
)

/** One price the app itself has seen, on this phone only.
 *  Recorded every time a search brings a product back, and from the
 *  watchlist's first/last prices. This is the ONLY price history the
 *  app may ever quote — it never guesses a past price. */
data class PriceSighting(
    val key: String,
    val title: String,
    val store: String,
    val price: Double,
    val currency: String = "USD",
    val at: Long = System.currentTimeMillis(),
)

/** The shopper's clothing sizes, on this phone only, set by voice.
 *  Men's clothing first (shirt, pants, shoes). A size is never guessed:
 *  if a size isn't saved, the app asks instead of searching in the
 *  wrong size. */
data class MySizes(
    val shirt: String = "",
    val pantsWaist: String = "",
    val pantsLength: String = "",
    val shoe: String = "",
) {
    fun isEmpty(): Boolean = shirt.isBlank() && pantsWaist.isBlank() && shoe.isBlank()
}

/** Something that was out of stock when the shopper looked at it, and
 *  they asked to be told when it comes back. Checked with the same
 *  fresh searches as the price watchlist. */
data class StockWatch(
    val title: String,
    val query: String,
    val store: String = "",
    val url: String = "",
    val lastPrice: Double? = null,
    val currency: String = "USD",
    val addedAt: Long = System.currentTimeMillis(),
)

/** A barcode the shopper taught the app ("this barcode is..."), on this
 *  phone only. Checked BEFORE any network lookup, so a taught barcode
 *  is answered at once and never re-asked. */
data class BarcodeTeaching(
    val code: String,
    val name: String,
    val brand: String = "",
    val at: Long = System.currentTimeMillis(),
)

// ---- barcode ----

data class BarcodeProduct(
    val name: String? = null,
    val title: String? = null,
    val brand: String? = null,
    val image: String? = null,
    val source: String? = null,
    /** Food / beauty / pet facts from the open databases (Open Food Facts
     *  family): these are what shared memory keeps for food — allergens
     *  and ingredients are item facts, never personal. */
    val quantity: String? = null,
    val category: String? = null,
    val ingredients: String? = null,
    val allergens: List<String> = emptyList(),
    val traces: List<String> = emptyList(),
    val labels: List<String> = emptyList(),
    @SerializedName("serving_size") val servingSize: String? = null,
)

data class BarcodeResponse(
    val found: Boolean = false,
    val code: String = "",
    val gtin: String = "",
    val product: BarcodeProduct? = null,
    @SerializedName("search_query") val searchQuery: String = "",
    val note: String = "",
    @SerializedName("sources_tried") val sourcesTried: List<String> = emptyList(),
    val error: String? = null,
)

// ---- camera: "what is this?" ----

data class IdentifyResponse(
    val identified: Boolean = false,
    @SerializedName("barcode_ok") val barcodeOk: Boolean = false,
    val description: String = "",
    val brand: String = "",
    val product: String = "",
    @SerializedName("model_or_size") val modelOrSize: String = "",
    val color: String = "",
    val barcode: String = "",
    @SerializedName("search_query") val searchQuery: String = "",
    val confidence: String = "low",
    val tip: String = "",
    val error: String? = null,
    val note: String? = null,
    /** Dec 23 parity ("read my receipt"): the server reads a receipt photo with the same prompt. */
    val receipt: com.ainshop.app.features.Extras.Receipt? = null,
)

// ---- stores near you ----

/** Stores near a place, as the server returns them (see site/_worker.js
 *  parseNearby). Hours, pickup and same-day delivery come only as the store
 *  pages say them — null / empty means the page does not say, never a
 *  guess. `place` is the ZIP or town that was searched near. */
data class NearbyStore(
    val name: String = "",
    val address: String? = null,
    @SerializedName("hours_today") val hoursToday: String? = null,
    val pickup: Boolean? = null,
    @SerializedName("same_day_delivery") val sameDayDelivery: Boolean? = null,
    val url: String? = null,
)

data class NearbyResponse(
    val place: String? = null,
    val stores: List<NearbyStore> = emptyList(),
    @SerializedName("searched_at") val searchedAt: Long? = null,
    val note: String? = null,
    val error: String? = null,
)

// ---- natural-language commands the local parser doesn't know ----

data class IntentResponse(
    val command: String? = null,
    val query: String? = null,
    val answer: String? = null,
    val error: String? = null,
)

// ---- on this phone only (never sent anywhere) ----

data class ListItem(
    val title: String,
    val price: Double? = null,
    val currency: String = "USD",
    val store: String = "",
    val url: String = "",
    val image: String? = null,
    val qty: Int = 1,
    val addedAt: Long = System.currentTimeMillis(),
)

data class WatchItem(
    val title: String,
    val query: String,
    val store: String = "",
    val url: String = "",
    val firstPrice: Double? = null,
    val currency: String = "USD",
    val targetPrice: Double? = null,
    val lastPrice: Double? = null,
    val lastCheckedAt: Long = 0,
    val addedAt: Long = System.currentTimeMillis(),
    /** Dec 25 audit: the price the background notification last told him (null = never). rules/AlertLimit. */
    val alertedPrice: Double? = null,
)

data class HistoryEntry(
    val title: String,
    val price: Double? = null,
    val currency: String = "USD",
    val store: String = "",
    val url: String = "",
    val image: String? = null,
    val at: Long = System.currentTimeMillis(),
)

/** "That was helpful / not helpful" — kept on this phone only, max 200.
 *  Used only as a tiny ranking nudge (never more than ±0.05, and never
 *  enough to reorder two items whose relevance is more than 0.10 apart). */
data class FeedbackEvent(
    val title: String,
    val store: String,
    val url: String,
    val query: String,
    /** "helpful" | "not_helpful" | "wrong" */
    val verdict: String,
    val at: Long = System.currentTimeMillis(),
)

/** A reported mistake — a teaching record, on this phone only.
 *  Nothing is sent anywhere. A person reviews it before any fix is made.
 *  The slippers rule is NOT in here: it was proposed but is still waiting
 *  for his yes/no, so no record may ever become that rule. */
data class TeachingRecord(
    val query: String,
    val wrongTitle: String,
    val wrongStore: String = "",
    val whatWasWrong: String = "",
    val status: String = "pending-review",
    val at: Long = System.currentTimeMillis(),
)

/** The saved place: ZIP/town only — never coordinates, never an address. */
data class SavedPlace(
    val zip: String = "",
    val city: String = "",
    val region: String = "",
    val country: String = "US",
    /** "phone" | "typed" | "approx" */
    val how: String = "typed",
    val at: Long = System.currentTimeMillis(),
)

data class OpenStore(
    val key: String,
    val name: String,
    val site: String = "",
    val lastQuery: String = "",
    val at: Long = System.currentTimeMillis(),
)

enum class ResponseSpeed(val rate: Float) {
    FAST(1.15f), NORMAL(1.0f), SLOW(0.85f)
}
