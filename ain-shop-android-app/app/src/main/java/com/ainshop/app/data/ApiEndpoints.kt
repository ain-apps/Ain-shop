package com.ainshop.app.data

// GENERATED — DO NOT EDIT BY HAND.
// Generated from ain-shop-shared/config.json + api-contract.json by
// ain-shop-shared/tools/generate-android-api.mjs. To change an address
// or an endpoint, change the shared files and re-run the generator.
// Generated: 2026-12-30

/** One address and one endpoint list for the whole app, from the shared contract. */
object ApiEndpoints {
    /** The live server (production). */
    const val LIVE_BASE_URL = "https://ain-shop.natimedwed.workers.dev"
    /** The test server — the same one the iPhone test wrappers load. */
    const val TEST_BASE_URL = "https://test-ain-shop.natimedwed.workers.dev"
    /** Kept for older code: the live address. AinShopApi picks live or test by BuildConfig. */
    const val BASE_URL = LIVE_BASE_URL
    /** The test build number every platform shows ("AIN Shop test N"). */
    const val TEST_BUILD = 148
    const val APP_VERSION = "1.0.1"
    const val AI_INTENT = "/api/ai/intent"
    const val SHOP_SEARCH = "/api/shop/search"
    const val SHOP_STORE = "/api/shop/store"
    const val SHOP_DETAILS = "/api/shop/details"
    const val SHOP_IDENTIFY = "/api/shop/identify"
    const val SHOP_BARCODE = "/api/shop/barcode"
    const val SHOP_NEARBY = "/api/shop/nearby"
    const val OWNER_LOGIN = "/api/owner/login"
    const val OWNER_LOGOUT = "/api/owner/logout"
    const val OWNER_USAGE = "/api/owner/usage"
    const val MEMORY_LOOKUP = "/api/memory/lookup" // DRIFT: server does not have this path yet (see api-contract.json)
    const val MEMORY_TEACH = "/api/memory/teach" // DRIFT: server does not have this path yet (see api-contract.json)
    const val HEARING_FIXES = "/api/hearing-fixes"
    const val LIMITS = "/api/limits"
    const val TEST_TRACE = "/api/test/trace"
}
