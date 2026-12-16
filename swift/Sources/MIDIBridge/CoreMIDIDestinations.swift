import CoreMIDI

/// Lists every MIDI destination macOS knows about, connected or not.
///
/// Reads CoreMIDI only; it never opens a port or sends anything.
public func allDestinations() -> [Destination] {
  mergeDestinations(active: activeEndpoints(), known: knownEndpoints())
}

/// Endpoints that can be sent to now, including virtual ones created by apps.
private func activeEndpoints() -> [Endpoint] {
  (0..<MIDIGetNumberOfDestinations()).compactMap { readEndpoint(MIDIGetDestination($0)) }
}

/// Endpoints that belong to a device. Includes unplugged devices, which
/// `MIDIGetDestination` leaves out, but not virtual endpoints.
private func knownEndpoints() -> [Endpoint] {
  (0..<MIDIGetNumberOfDevices()).map { MIDIGetDevice($0) }.flatMap { device in
    (0..<MIDIDeviceGetNumberOfEntities(device)).map { MIDIDeviceGetEntity(device, $0) }
  }.flatMap { entity in
    (0..<MIDIEntityGetNumberOfDestinations(entity)).compactMap {
      readEndpoint(MIDIEntityGetDestination(entity, $0))
    }
  }
}

/// Returns `nil` if the endpoint has no ID or name, for example because it
/// disappeared while the list was being read.
private func readEndpoint(_ endpoint: MIDIEndpointRef) -> Endpoint? {
  guard
    let uniqueId = integerProperty(kMIDIPropertyUniqueID, of: endpoint),
    let displayName = stringProperty(kMIDIPropertyDisplayName, of: endpoint)
  else { return nil }

  // Virtual endpoints do not define the offline property.
  let isOffline = integerProperty(kMIDIPropertyOffline, of: endpoint) == 1
  return Endpoint(uniqueId: uniqueId, displayName: displayName, isOffline: isOffline)
}

private func integerProperty(_ property: CFString, of object: MIDIObjectRef) -> Int32? {
  var value: Int32 = 0
  return MIDIObjectGetIntegerProperty(object, property, &value) == noErr ? value : nil
}

private func stringProperty(_ property: CFString, of object: MIDIObjectRef) -> String? {
  var value: Unmanaged<CFString>?
  guard MIDIObjectGetStringProperty(object, property, &value) == noErr else { return nil }
  return value?.takeRetainedValue() as String?
}
