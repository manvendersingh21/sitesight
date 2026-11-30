import Foundation
import FirebaseAppCheck
import FirebaseCore
import FirebaseFirestore
import FirebaseRemoteConfig
import Observation
import SiteSightCore

/// Live Remote Config values synchronized with `remoteconfig.template.json`.
public struct RemoteConfigSnapshot: Equatable, Sendable {
    public var hybridDefaultMode: HybridInferenceMode
    public var cloudFastModel: String
    public var cloudVisionModel: String
    public var liveVoiceModel: String
    public var liveVoiceName: String
    public var privacyScrubOnDevice: Bool
    public var complexPromptCharThreshold: Int

    public static let defaults = RemoteConfigSnapshot(
        hybridDefaultMode: .preferOnDevice,
        cloudFastModel: "gemini-3.5-flash-lite",
        cloudVisionModel: "gemini-3.5-flash",
        liveVoiceModel: "gemini-2.5-flash-native-audio-preview-12-2025",
        liveVoiceName: "Aoede",
        privacyScrubOnDevice: true,
        complexPromptCharThreshold: 1200
    )
}

/// Centralized Firebase initialization for App Check, Firestore offline persistence, and Remote Config.
@MainActor
@Observable
public final class FirebaseBootstrap {
    public private(set) var isConfigured: Bool = false
    public private(set) var appCheckProviderName: String = "Unconfigured"
    public private(set) var remoteConfig: RemoteConfigSnapshot = .defaults
    public private(set) var lastRemoteConfigFetch: Date?
    public private(set) var configurationMessage: String?

    private var didAttemptConfigure = false

    public init() {}

    /// Configures App Check, FirebaseApp, Firestore PersistentCacheSettings, and Remote Config defaults.
    public func configureIfNeeded() {
        guard !didAttemptConfigure else { return }
        didAttemptConfigure = true

        let plistPath =
            Bundle.main.path(forResource: "GoogleService-Info", ofType: "plist")
            ?? ["SiteSight/GoogleService-Info.plist", "apple/SiteSight/GoogleService-Info.plist"]
                .first(where: { FileManager.default.fileExists(atPath: $0) })

        guard let resolvedPlistPath = plistPath else {
            isConfigured = false
            appCheckProviderName = "Preview Mode (Missing GoogleService-Info.plist)"
            configurationMessage = "Add SiteSight/GoogleService-Info.plist from GoogleService-Info.example.plist to connect to Firebase project sitesight-51fe4."
            return
        }

        let enableAppAttest = Bundle.main.object(forInfoDictionaryKey: "SITESIGHT_USE_APP_ATTEST") as? Bool == true
        #if DEBUG
        let useDebugProvider = true
        #else
        let useDebugProvider = !enableAppAttest
        #endif
        if useDebugProvider {
            AppCheck.setAppCheckProviderFactory(AppCheckDebugProviderFactory())
            appCheckProviderName = "AppCheckDebugProviderFactory"
        } else {
            AppCheck.setAppCheckProviderFactory(AppAttestProviderFactory())
            appCheckProviderName = "AppAttestProviderFactory"
        }

        if FirebaseApp.app() == nil {
            if let options = FirebaseOptions(contentsOfFile: resolvedPlistPath) {
                FirebaseApp.configure(options: options)
            } else {
                FirebaseApp.configure()
            }
        }

        let firestore = Firestore.firestore()
        let settings = firestore.settings
        settings.cacheSettings = PersistentCacheSettings(
            sizeBytes: FirestoreCacheSizeUnlimited as NSNumber
        )
        firestore.settings = settings

        configureRemoteConfigDefaults()
        isConfigured = true
        configurationMessage = nil

        Task {
            await refreshRemoteConfig()
        }
    }

    private func configureRemoteConfigDefaults() {
        let rc = RemoteConfig.remoteConfig()
        let rcSettings = RemoteConfigSettings()
        #if DEBUG
        rcSettings.minimumFetchInterval = 0
        #else
        rcSettings.minimumFetchInterval = 300
        #endif
        rc.configSettings = rcSettings

        rc.setDefaults([
            "hybrid_default_mode": RemoteConfigSnapshot.defaults.hybridDefaultMode.rawValue as NSObject,
            "cloud_fast_model": RemoteConfigSnapshot.defaults.cloudFastModel as NSObject,
            "cloud_vision_model": RemoteConfigSnapshot.defaults.cloudVisionModel as NSObject,
            "live_voice_model": RemoteConfigSnapshot.defaults.liveVoiceModel as NSObject,
            "live_voice_name": RemoteConfigSnapshot.defaults.liveVoiceName as NSObject,
            "privacy_scrub_on_device": RemoteConfigSnapshot.defaults.privacyScrubOnDevice as NSObject,
            "complex_prompt_char_threshold": RemoteConfigSnapshot.defaults.complexPromptCharThreshold as NSObject,
        ])
        applyRemoteConfig(rc)
    }

    /// Fetches and activates the latest Firebase Remote Config parameters.
    public func refreshRemoteConfig() async {
        guard isConfigured else { return }
        let rc = RemoteConfig.remoteConfig()
        do {
            _ = try await rc.fetchAndActivate()
            applyRemoteConfig(rc)
            lastRemoteConfigFetch = Date()
        } catch {
            configurationMessage = "Remote Config fetch used cached defaults: \(error.localizedDescription)"
        }
    }

    private func applyRemoteConfig(_ rc: RemoteConfig) {
        let modeString = rc.configValue(forKey: "hybrid_default_mode").stringValue
        let mode = HybridInferenceMode(rawValue: modeString) ?? RemoteConfigSnapshot.defaults.hybridDefaultMode

        let fastModel = nonEmpty(rc.configValue(forKey: "cloud_fast_model").stringValue)
            ?? RemoteConfigSnapshot.defaults.cloudFastModel
        let visionModel = nonEmpty(rc.configValue(forKey: "cloud_vision_model").stringValue)
            ?? RemoteConfigSnapshot.defaults.cloudVisionModel
        let liveModel = nonEmpty(rc.configValue(forKey: "live_voice_model").stringValue)
            ?? RemoteConfigSnapshot.defaults.liveVoiceModel
        let voiceName = nonEmpty(rc.configValue(forKey: "live_voice_name").stringValue)
            ?? RemoteConfigSnapshot.defaults.liveVoiceName
        let scrub = rc.configValue(forKey: "privacy_scrub_on_device").boolValue
        let threshold = rc.configValue(forKey: "complex_prompt_char_threshold").numberValue.intValue

        remoteConfig = RemoteConfigSnapshot(
            hybridDefaultMode: mode,
            cloudFastModel: fastModel,
            cloudVisionModel: visionModel,
            liveVoiceModel: liveModel,
            liveVoiceName: voiceName,
            privacyScrubOnDevice: scrub,
            complexPromptCharThreshold: threshold > 0 ? threshold : RemoteConfigSnapshot.defaults.complexPromptCharThreshold
        )
    }

    private func nonEmpty(_ value: String) -> String? {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }
}
