// swift-tools-version: 5.9

// Virtual Woodwinds for iPad: the play page (web/play.html) in a web view, with the WARBL's USB MIDI
// passed to it by CoreMIDI, since Safari and WKWebView have no Web MIDI.
// Opens in Swift Playgrounds on the iPad (tap Run) or in Xcode on the Mac.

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
            appCategory: .music
        )
    ],
    targets: [
        .executableTarget(
            name: "AppModule",
            path: ".",
            resources: [
                .copy("Resources/play.html")
            ]
        )
    ]
)
