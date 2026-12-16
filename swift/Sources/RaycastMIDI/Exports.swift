import Foundation
import MIDIBridge
import RaycastSwiftMacros

@raycast func listDestinations() throws -> [Destination] {
  allDestinations()
}
