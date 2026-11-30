import FirebaseCore
import Foundation
#if canImport(GoogleSignIn)
@preconcurrency import GoogleSignIn
#endif
#if os(iOS)
import UIKit
#elseif os(macOS)
import AppKit
#endif

struct GoogleIdTokens: Sendable {
    let idToken: String
    let accessToken: String
}

enum GoogleSignInCoordinatorError: Error {
    case cancelled
    case unavailable
    case noPresenter
    case missingToken
}

/// Bridges GoogleSignIn to Firebase Auth using the CLIENT_ID from the bundled Firebase options.
@MainActor
enum GoogleSignInCoordinator {
    static let unavailableMessage = "Google sign-in isn't enabled for this build yet."

    static var configuredClientID: String? {
        guard let raw = FirebaseApp.app()?.options.clientID else { return nil }
        let clientID = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clientID.isEmpty, !clientID.contains("REPLACE_WITH") else { return nil }
        let reversed = clientID.split(separator: ".").reversed().joined(separator: ".").lowercased()
        guard registeredURLSchemes.contains(reversed) else { return nil }
        return clientID
    }

    static var isAvailable: Bool {
        #if canImport(GoogleSignIn)
        return configuredClientID != nil
        #else
        return false
        #endif
    }

    private static var registeredURLSchemes: Set<String> {
        let types = Bundle.main.object(forInfoDictionaryKey: "CFBundleURLTypes") as? [[String: Any]] ?? []
        let schemes = types.flatMap { $0["CFBundleURLSchemes"] as? [String] ?? [] }
        return Set(schemes.map { $0.lowercased() })
    }

    static func signIn() async throws -> GoogleIdTokens {
        #if canImport(GoogleSignIn)
        guard let clientID = configuredClientID else { throw GoogleSignInCoordinatorError.unavailable }
        GIDSignIn.sharedInstance.configuration = GIDConfiguration(clientID: clientID)
        #if os(iOS)
        guard let presenter = topViewController() else { throw GoogleSignInCoordinatorError.noPresenter }
        return try await withCheckedThrowingContinuation { continuation in
            GIDSignIn.sharedInstance.signIn(withPresenting: presenter) { result, error in
                continuation.resume(with: tokens(from: result, error: error))
            }
        }
        #elseif os(macOS)
        guard let window = NSApplication.shared.keyWindow ?? NSApplication.shared.windows.first else {
            throw GoogleSignInCoordinatorError.noPresenter
        }
        return try await withCheckedThrowingContinuation { continuation in
            GIDSignIn.sharedInstance.signIn(withPresenting: window) { result, error in
                continuation.resume(with: tokens(from: result, error: error))
            }
        }
        #else
        throw GoogleSignInCoordinatorError.unavailable
        #endif
        #else
        throw GoogleSignInCoordinatorError.unavailable
        #endif
    }

    static func signOut() {
        #if canImport(GoogleSignIn)
        GIDSignIn.sharedInstance.signOut()
        #endif
    }

    @discardableResult
    static func handle(_ url: URL) -> Bool {
        #if canImport(GoogleSignIn)
        return GIDSignIn.sharedInstance.handle(url)
        #else
        return false
        #endif
    }

    #if canImport(GoogleSignIn)
    private nonisolated static func tokens(from result: GIDSignInResult?, error: Error?) -> Result<GoogleIdTokens, Error> {
        if let error {
            if (error as NSError).code == GIDSignInError.canceled.rawValue {
                return .failure(GoogleSignInCoordinatorError.cancelled)
            }
            return .failure(error)
        }
        guard let user = result?.user, let idToken = user.idToken?.tokenString else {
            return .failure(GoogleSignInCoordinatorError.missingToken)
        }
        return .success(GoogleIdTokens(idToken: idToken, accessToken: user.accessToken.tokenString))
    }
    #endif

    #if os(iOS)
    private static func topViewController() -> UIViewController? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let windows = scenes.flatMap(\.windows)
        var top = (windows.first(where: \.isKeyWindow) ?? windows.first)?.rootViewController
        while let presented = top?.presentedViewController {
            top = presented
        }
        return top
    }
    #endif
}
