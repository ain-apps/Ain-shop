// AIN Shop — native Android app module (Kotlin + Jetpack Compose).
// No WebView anywhere: every screen is native Compose.
// No API keys in this app: the server at ain-shop.natimedwed.workers.dev
// holds the OpenAI key; the app only ever sends query text.

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

// ONE source for version / build markers on all three platforms:
// ../ain-shop-shared/config.json (app_version, test_build). The iPhone
// wrappers' CURRENT_PROJECT_VERSION and the web BUILD marker must equal
// test_build too — ain-shop-shared/tools/verify-shared.mjs checks all of it.
val sharedConfig: Map<String, Any?> = run {
    val f = rootProject.file("../ain-shop-shared/config.json")
    if (f.exists()) {
        @Suppress("UNCHECKED_CAST")
        groovy.json.JsonSlurper().parse(f) as Map<String, Any?>
    } else emptyMap()
}
val testBuild: Int = (sharedConfig["test_build"] as? Number)?.toInt() ?: 0
val sharedAppVersion: String = sharedConfig["app_version"] as? String ?: "1.0.1"
// Which server the app talks to. "test" = the same test server the iPhone
// test wrappers load (default, so Nati tests the same thing on both
// phones); "live" = production. Build with -PainServer=live for a
// production release.
val ainServer: String = (findProperty("ainServer") as String?) ?: "test"

android {
    // PLACEHOLDER — confirm against the Google Play listing before release.
    // The live iPhone app's bundle ID is different; the Android applicationId
    // must be the one on the Google Play listing, or Play treats this as a
    // brand-new app. See README.md ("Before release").
    namespace = "com.ainshop.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.ainshop.app"
        minSdk = 24
        targetSdk = 34
        // versionCode must only ever go up on Google Play: 1000 + the shared
        // test build number (test 130 → 1130). versionName = the shared app
        // version + the same "test N" marker the iPhone and web show.
        versionCode = 1000 + testBuild
        versionName = "$sharedAppVersion (test $testBuild)"
        buildConfigField("int", "TEST_BUILD", testBuild.toString())
        buildConfigField("boolean", "USE_TEST_SERVER", (ainServer != "live").toString())
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        // Only arm64 is packaged: the sherpa-onnx Whisper AAR and the
        // on-device models target modern phones; it also keeps the APK small.
        ndk { abiFilters += "arm64-v8a" }
    }

    buildTypes {
        debug {
            // Debug also packages x86_64 so the build installs on a normal
            // Android emulator (release stays arm64-only, for real phones).
            ndk { abiFilters += "x86_64" }
        }
        release {
            isMinifyEnabled = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging {
        resources { excludes += "/META-INF/{AL2.0,LGPL2.1}" }
        jniLibs { pickFirsts += "**/libonnxruntime.so" }
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.09.00")
    implementation(composeBom)
    androidTestImplementation(composeBom)

    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-compose:1.9.2")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.5")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.5")
    implementation("androidx.navigation:navigation-compose:2.7.7")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.datastore:datastore-preferences:1.1.1")
    implementation("androidx.work:work-runtime-ktx:2.9.0")

    // Camera (barcode + "what is this?") — CameraX, no WebView involved.
    implementation("androidx.camera:camera-core:1.3.4")
    implementation("androidx.camera:camera-camera2:1.3.4")
    implementation("androidx.camera:camera-lifecycle:1.3.4")
    implementation("androidx.camera:camera-view:1.3.4")
    // ML Kit barcode scanning — free, on-device, no key needed.
    implementation("com.google.mlkit:barcode-scanning:17.3.0")
    // ZXing — bundled fallback reader for the still photo when the phone's
    // own detector can't read the stripes. No database, no key: reading
    // stripes needs no lookup at all.
    implementation("com.google.zxing:core:3.5.2")
    // One-time coarse location, turned into a ZIP/town only.
    implementation("com.google.android.gms:play-services-location:21.3.0")

    // Networking: plain OkHttp + Gson. The app talks to the AIN Shop
    // server only; it never calls OpenAI or any AI service directly.
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.google.code.gson:gson:2.11.0")
    // Product photos, loaded straight from the store's image server.
    implementation("io.coil-kt:coil-compose:2.7.0")

    // Better live voice (Dec 22, 2026): WebRTC — the same transport as the
    // iPhone/web live call. The AIN Shop server only accepts a WebRTC offer
    // (it opens the OpenAI call with its own key; no key in this app).
    // Google's libwebrtc, prebuilt; Maven Central; no account needed.
    implementation("io.getstream:stream-webrtc-android:1.3.10")

    // On-device Whisper (backup listener for languages the phone's own
    // hearing doesn't cover). sherpa-onnx is NOT on Maven Central: the
    // AAR is vendored in app/libs/ — see app/libs/README.md and
    // scripts/fetch-sherpa-onnx.sh. The build fails with a clear message
    // if the AAR has not been fetched yet (see verifyWhisperLibs below).
    // The code in voice/WhisperFallback.kt only runs when the AAR and a
    // downloaded model are both present; otherwise the app simply
    // reports Whisper as unavailable and keeps using the phone's hearing.
    implementation(fileTree(mapOf("dir" to "libs", "include" to listOf("*.aar"))))

    // Plain JVM unit tests (rules parity with the iPhone/web code, never-rules,
    // buy gate, clarify, greeting, contract). Run: ./gradlew testDebugUnitTest
    testImplementation("junit:junit:4.13.2")

    debugImplementation("androidx.compose.ui:ui-tooling")
    debugImplementation("androidx.compose.ui:ui-test-manifest")
    androidTestImplementation("androidx.compose.ui:ui-test-junit4")
}

// Fail early with a clear instruction when a fresh clone has not fetched
// the vendored sherpa-onnx AAR yet, instead of a cryptic linker error.
tasks.register("verifyWhisperLibs") {
    // scripts/fetch-sherpa-onnx.sh fetches the static-link build
    // (sherpa-onnx-static-link-onnxruntime-1.13.3.aar, ~37 MB); the plain
    // sherpa-onnx-1.13.3.aar works too. Either one satisfies the check.
    val libsDir = layout.projectDirectory.dir("libs").asFile
    doLast {
        val found = libsDir.listFiles()?.any { it.name.startsWith("sherpa-onnx") && it.name.endsWith("-1.13.3.aar") } == true
        if (!found) {
            throw GradleException(
                "Missing vendored sherpa-onnx AAR for on-device Whisper.\n" +
                "Run: bash scripts/fetch-sherpa-onnx.sh\n" +
                "It downloads sherpa-onnx-1.13.3.aar from the k2-fsa/sherpa-onnx\n" +
                "GitHub release into app/libs/ (see app/libs/README.md).\n" +
                "Whisper is the backup listener only — the phone's own speech\n" +
                "recognition works without it."
            )
        }
    }
}
tasks.named("preBuild") { dependsOn("verifyWhisperLibs") }
