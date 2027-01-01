// swift-tools-version: 5.9

// Virtual Woodwinds for iPad: the play page (web/play.html) in a web view, with the WARBL's USB MIDI
// passed to it by CoreMIDI, since Safari and WKWebView have no Web MIDI. The whistles can also play through
// VWEngine, the C++ models (dsp/, copied in by ios/sync.py) running natively for a shorter delay.
// Build it in Xcode on the Mac (Swift Playgrounds on the iPad doesn't build C++ targets).

import PackageDescription
import AppleProductTypes

let package = Package(
    name: "Virtual Woodwinds",
    platforms: [
        .iOS("17.0")
    ],
    products: [
        .iOSApplication(
            name: "Virtual Woodwinds",
            targets: ["AppModule"],
            bundleIdentifier: "com.sohl.virtualwoodwinds",
            displayVersion: "0.1",
            bundleVersion: "1",
            appIcon: .asset("AppIcon"),
            supportedDeviceFamilies: [
                .pad,
                .phone
            ],
            supportedInterfaceOrientations: [
                .portrait,
                .landscapeRight,
                .landscapeLeft,
                .portraitUpsideDown(.when(deviceFamilies: [.pad]))
            ],
            capabilities: [
                .microphone(purposeString: "Records your playing beside the WARBL's breath pressure.")
            ],
            appCategory: .music
        )
    ],
    targets: [
        .executableTarget(
            name: "AppModule",
            dependencies: ["VWEngine"],
            path: ".",
            exclude: ["VWEngine"],
            resources: [
                .copy("Resources/play.html")
            ]
        ),
        .target(
            name: "VWEngine",
            path: "VWEngine",
            cxxSettings: [.unsafeFlags(["-O2"])]   // the audio thread needs optimized code, also in Debug runs
        )
    ],
    cxxLanguageStandard: .cxx17
)
