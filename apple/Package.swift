// swift-tools-version: 6.2
import PackageDescription

let package = Package(
    name: "SiteSightApple",
    platforms: [
        .iOS(.v18),
        .macOS(.v15),
    ],
    products: [
        .library(
            name: "SiteSightCore",
            targets: ["SiteSightCore"]
        ),
        .executable(
            name: "SiteSightApp",
            targets: ["SiteSightApp"]
        ),
    ],
    dependencies: [
        .package(url: "https://github.com/firebase/firebase-ios-sdk.git", from: "12.19.0"),
        .package(url: "https://github.com/google/GoogleSignIn-iOS.git", from: "9.1.0"),
    ],
    targets: [
        .target(
            name: "SiteSightCore",
            dependencies: [],
            path: "Sources/SiteSightCore"
        ),
        .executableTarget(
            name: "SiteSightApp",
            dependencies: [
                "SiteSightCore",
                .product(name: "FirebaseCore", package: "firebase-ios-sdk"),
                .product(name: "FirebaseAILogic", package: "firebase-ios-sdk"),
                .product(name: "FirebaseAppCheck", package: "firebase-ios-sdk"),
                .product(name: "FirebaseAuth", package: "firebase-ios-sdk"),
                .product(name: "FirebaseFirestore", package: "firebase-ios-sdk"),
                .product(name: "FirebaseRemoteConfig", package: "firebase-ios-sdk"),
                .product(name: "FirebaseStorage", package: "firebase-ios-sdk"),
                .product(name: "GoogleSignIn", package: "GoogleSignIn-iOS"),
            ],
            path: "Sources/SiteSightApp"
        ),
        .testTarget(
            name: "SiteSightCoreTests",
            dependencies: ["SiteSightCore"],
            path: "Tests/SiteSightCoreTests"
        ),
    ]
)
