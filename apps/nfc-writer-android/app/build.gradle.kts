import java.net.URI

plugins {
    id("com.android.application")
    kotlin("android")
    kotlin("kapt")
    id("org.jetbrains.kotlin.plugin.compose")
}
val releaseKeys = listOf("NFC_SIGNING_STORE_FILE", "NFC_SIGNING_STORE_PASSWORD", "NFC_SIGNING_KEY_ALIAS", "NFC_SIGNING_KEY_PASSWORD")
val releaseSigning = releaseKeys.associateWith(System::getenv)
val hasReleaseSigning = releaseSigning.values.all { !it.isNullOrBlank() }
check(hasReleaseSigning || releaseSigning.values.none { !it.isNullOrBlank() }) { "请提供完整的 Android 正式签名配置" }
val privacyPolicyUrl = providers.environmentVariable("NFC_PRIVACY_POLICY_URL").orNull?.trim()
    ?.takeIf { it.isNotEmpty() } ?: "https://nfccard.hxd.red/admin/nfc-link-privacy.html"
val privacyPolicyUri = URI(privacyPolicyUrl)
require(privacyPolicyUri.scheme == "https" &&
    !privacyPolicyUri.host.isNullOrBlank() && privacyPolicyUri.rawUserInfo == null) {
    "NFC_PRIVACY_POLICY_URL 必须是公开的 HTTPS 隐私政策链接"
}

android {
    namespace = "com.autopraise.nfcwriter"
    compileSdk = 35
    defaultConfig {
        applicationId = "com.autopraise.nfcwriter"
        minSdk = 29
        targetSdk = 35
        versionCode = 16
        versionName = "0.4.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        buildConfigField("String", "PRIVACY_POLICY_URL", "\"${privacyPolicyUri.toASCIIString()}\"")
    }
    buildTypes {
        debug {
            applicationIdSuffix = ".validation"
            buildConfigField("boolean", "LOCAL_VALIDATION", "true")
        }
        release {
            isMinifyEnabled = false
            buildConfigField("boolean", "LOCAL_VALIDATION", "false")
        }
    }
    buildFeatures { compose = true; buildConfig = true }
    signingConfigs.getByName("debug") { storeFile = rootProject.file("../../.tooling/android-user/debug.keystore") }
    if (hasReleaseSigning) {
        val signing = signingConfigs.create("release") {
            storeFile = file(releaseSigning.getValue("NFC_SIGNING_STORE_FILE")!!)
            storePassword = releaseSigning.getValue("NFC_SIGNING_STORE_PASSWORD")
            keyAlias = releaseSigning.getValue("NFC_SIGNING_KEY_ALIAS")
            keyPassword = releaseSigning.getValue("NFC_SIGNING_KEY_PASSWORD")
        }
        buildTypes.getByName("release").signingConfig = signing
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
    testOptions { unitTests.isIncludeAndroidResources = true }
    sourceSets.getByName("test").resources.srcDir(rootProject.file("../../plan/stage-a"))
}
dependencies {
    implementation("androidx.work:work-runtime-ktx:2.10.1")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation(project(":core"))
    implementation(platform("androidx.compose:compose-bom:2025.04.01"))
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui-tooling-preview")
    debugImplementation("androidx.compose.ui:ui-tooling")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.9.0")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.9.0")
    implementation("androidx.room:room-runtime:2.7.1")
    kapt("androidx.room:room-compiler:2.7.1")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.14.1")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
    androidTestImplementation("androidx.test:runner:1.6.2")
    androidTestImplementation("androidx.test.uiautomator:uiautomator:2.3.0")
}
kapt { arguments { arg("room.schemaLocation", "$projectDir/schemas") } }
