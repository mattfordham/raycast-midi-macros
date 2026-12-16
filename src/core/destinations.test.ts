import { describe, expect, it } from "vitest";
import { findOnlyOnlineByPrefix, parseDestinations } from "./destinations";

const pedal = { uniqueId: -961784103, displayName: "Pedal", isOnline: true };

describe("parseDestinations", () => {
  it("returns well-formed destinations unchanged, including negative IDs", () => {
    expect(parseDestinations([pedal])).toEqual([pedal]);
  });

  it("accepts an empty list", () => {
    expect(parseDestinations([])).toEqual([]);
  });

  it("rejects a value that is not a list", () => {
    expect(() => parseDestinations(null)).toThrow("Unexpected destination list from Swift");
  });

  it.each([
    ["a missing ID", { displayName: "Pedal", isOnline: true }],
    ["a fractional ID", { ...pedal, uniqueId: 1.5 }],
    ["a missing name", { uniqueId: 1, isOnline: true }],
    ["a missing online state", { uniqueId: 1, displayName: "Pedal" }],
    ["a null entry", null],
  ])("rejects a list containing %s", (_, entry) => {
    expect(() => parseDestinations([pedal, entry])).toThrow("Unexpected destination list from Swift");
  });
});

describe("findOnlyOnlineByPrefix", () => {
  const monitor = { uniqueId: 5, displayName: "MIDI Monitor (Untitled)", isOnline: true };

  it("returns the online destination whose name starts with the prefix", () => {
    expect(findOnlyOnlineByPrefix([pedal, monitor], "MIDI Monitor")).toEqual(monitor);
  });

  it("reports a missing destination instead of choosing another", () => {
    expect(() => findOnlyOnlineByPrefix([pedal], "MIDI Monitor")).toThrow("MIDI Monitor is not connected");
  });

  it("does not match an offline destination", () => {
    expect(() => findOnlyOnlineByPrefix([{ ...monitor, isOnline: false }], "MIDI Monitor")).toThrow(
      "MIDI Monitor is not connected",
    );
  });

  it("does not match a name that only contains the prefix", () => {
    const other = { ...monitor, displayName: "My MIDI Monitor" };
    expect(() => findOnlyOnlineByPrefix([other], "MIDI Monitor")).toThrow("MIDI Monitor is not connected");
  });

  it("refuses to choose between several matches", () => {
    const second = { ...monitor, uniqueId: 6, displayName: "MIDI Monitor (Second)" };
    expect(() => findOnlyOnlineByPrefix([monitor, second], "MIDI Monitor")).toThrow(
      "2 destinations match MIDI Monitor: MIDI Monitor (Untitled), MIDI Monitor (Second)",
    );
  });

  it("ignores offline matches when one is online", () => {
    const offline = { ...monitor, uniqueId: 6, isOnline: false };
    expect(findOnlyOnlineByPrefix([offline, monitor], "MIDI Monitor")).toEqual(monitor);
  });
});
