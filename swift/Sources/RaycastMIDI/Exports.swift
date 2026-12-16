import Foundation
import MIDIBridge
import RaycastSwiftMacros

@raycast func greet(name: String) -> String {
  greeting(for: name)
}
