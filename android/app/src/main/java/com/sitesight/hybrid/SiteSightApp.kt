package com.sitesight.hybrid

import android.app.Application
import android.util.Log
import com.google.firebase.Firebase
import com.google.firebase.FirebaseApp
import com.google.firebase.appcheck.appCheck
import com.google.firebase.appcheck.debug.DebugAppCheckProviderFactory
import com.google.firebase.appcheck.playintegrity.PlayIntegrityAppCheckProviderFactory
import com.google.firebase.firestore.PersistentCacheSettings
import com.google.firebase.firestore.firestore
import com.google.firebase.firestore.firestoreSettings
import com.google.firebase.remoteconfig.remoteConfig
import com.google.firebase.remoteconfig.remoteConfigSettings
import com.sitesight.hybrid.ai.OnDeviceModelMonitor

class SiteSightApp : Application() {

    override fun onCreate() {
        super.onCreate()

        try {
            if (FirebaseApp.getApps(this).isEmpty()) {
                FirebaseApp.initializeApp(this)
            }
            if (FirebaseApp.getApps(this).isEmpty()) {
                Log.w(TAG, "FirebaseApp not initialized; provide app/google-services.json")
                return
            }

            configureAppCheck()
            configureFirestorePersistence()
            configureRemoteConfig()
            OnDeviceModelMonitor.start()
        } catch (t: Throwable) {
            Log.e(TAG, "Firebase startup warning: ${t.message}", t)
        }
    }

    private fun configureAppCheck() {
        val installer = runCatching {
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.R) {
                packageManager.getInstallSourceInfo(packageName).installingPackageName
            } else {
                @Suppress("DEPRECATION")
                packageManager.getInstallerPackageName(packageName)
            }
        }.getOrNull()
        val providerFactory = if (BuildConfig.DEBUG || installer != "com.android.vending") {
            DebugAppCheckProviderFactory.getInstance()
        } else {
            PlayIntegrityAppCheckProviderFactory.getInstance()
        }
        Firebase.appCheck.installAppCheckProviderFactory(providerFactory)
    }

    private fun configureFirestorePersistence() {
        val db = Firebase.firestore
        db.firestoreSettings = firestoreSettings {
            setLocalCacheSettings(
                PersistentCacheSettings.newBuilder()
                    .setSizeBytes(100L * 1024L * 1024L)
                    .build(),
            )
        }
        db.persistentCacheIndexManager?.enableIndexAutoCreation()
    }

    private fun configureRemoteConfig() {
        val rc = Firebase.remoteConfig
        rc.setConfigSettingsAsync(
            remoteConfigSettings {
                minimumFetchIntervalInSeconds = if (BuildConfig.DEBUG) 60L else 3600L
            },
        )
        rc.setDefaultsAsync(
            mapOf(
                RC_HYBRID_DEFAULT_MODE to "prefer_on_device",
                RC_CLOUD_FAST_MODEL to "gemini-3.5-flash-lite",
                RC_CLOUD_VISION_MODEL to "gemini-3.5-flash",
                RC_LIVE_VOICE_MODEL to "gemini-2.5-flash-native-audio-preview-12-2025",
                RC_LIVE_VOICE_NAME to "Aoede",
                RC_PRIVACY_SCRUB_ON_DEVICE to true,
                RC_COMPLEX_PROMPT_CHAR_THRESHOLD to 1200L,
            ),
        )
        rc.fetchAndActivate()
    }

    companion object {
        private const val TAG = "SiteSightApp"
        const val RC_HYBRID_DEFAULT_MODE = "hybrid_default_mode"
        const val RC_CLOUD_FAST_MODEL = "cloud_fast_model"
        const val RC_CLOUD_VISION_MODEL = "cloud_vision_model"
        const val RC_LIVE_VOICE_MODEL = "live_voice_model"
        const val RC_LIVE_VOICE_NAME = "live_voice_name"
        const val RC_PRIVACY_SCRUB_ON_DEVICE = "privacy_scrub_on_device"
        const val RC_COMPLEX_PROMPT_CHAR_THRESHOLD = "complex_prompt_char_threshold"
    }
}
