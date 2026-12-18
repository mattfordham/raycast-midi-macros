// swift-tools-version: 6.0

// Swift unit tests for ../../swift. They live here, outside the extension's own package, so they
// stay out of the Raycast Store submission (see the root .gitignore). Run with `swift test` from
// this folder.

import PackageDescription

let package = Package(
  name: "MIDIMacrosTests",
  platforms: [
    .macOS(.v13)
  ],
  dependencies: [
    .package(path: "../../swift")
  ],
  targets: [
    .testTarget(
      name: "MIDIBridgeTests",
      dependencies: [.product(name: "MIDIBridge", package: "swift")]
    )
  ]
)
