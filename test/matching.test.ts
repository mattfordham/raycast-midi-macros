import { describe, expect, it } from "vitest";
import { applyPortRemaps, matchDevicePort, portRemaps } from "../src/core/matching";
import type { Destination } from "../src/core/destinations";
import type { Device, PortRef } from "../src/core/model";

const port: PortRef = { uniqueId: -961784103, displayName: "Pedal" };
const online: Destination = { uniqueId: -961784103, displayName: "Pedal", isOnline: true };

describe("matchDevicePort", () => {
  it("matches an online destination with the same uniqueId, including negative IDs", () => {
    expect(matchDevicePort([online], port)).toEqual({ status: "matched", uniqueId: -961784103, updatedId: false });
  });

  it("prefers the uniqueId match even when a differently-named destination shares the id", () => {
    const renamed: Destination = { uniqueId: -961784103, displayName: "Renamed Pedal", isOnline: true };
    expect(matchDevicePort([renamed], port)).toEqual({ status: "matched", uniqueId: -961784103, updatedId: false });
  });

  it("falls back to the one online destination with the exact same displayName and signals an id update", () => {
    const moved: Destination = { uniqueId: 42, displayName: "Pedal", isOnline: true };
    expect(matchDevicePort([moved], port)).toEqual({ status: "matched", uniqueId: 42, updatedId: true });
  });

  it("does not match on a prefix of the displayName", () => {
    const prefixed: Destination = { uniqueId: 42, displayName: "Pedal (Rear)", isOnline: true };
    expect(matchDevicePort([prefixed], port)).toEqual({ status: "unavailable" });
  });

  it("never guesses when several online destinations share the name", () => {
    const first: Destination = { uniqueId: 42, displayName: "Pedal", isOnline: true };
    const second: Destination = { uniqueId: 43, displayName: "Pedal", isOnline: true };
    expect(matchDevicePort([first, second], port)).toEqual({ status: "unavailable" });
  });

  it("is unavailable when the known destination is present but offline", () => {
    expect(matchDevicePort([{ ...online, isOnline: false }], port)).toEqual({ status: "unavailable" });
  });

  it("is unavailable when the saved id is listed but offline, even if another port has the same name", () => {
    // The saved port still exists, so the gear is just unplugged. A same-name port is some other
    // device, and sending there would play the wrong gear.
    const offlineById: Destination = { ...online, isOnline: false };
    const onlineByName: Destination = { uniqueId: 42, displayName: "Pedal", isOnline: true };
    expect(matchDevicePort([offlineById, onlineByName], port)).toEqual({ status: "unavailable" });
  });

  it("falls back by name only when the saved id is not listed at all", () => {
    const other: Destination = { uniqueId: 7, displayName: "Synth", isOnline: true };
    const renumbered: Destination = { uniqueId: 42, displayName: "Pedal", isOnline: true };
    expect(matchDevicePort([other, renumbered], port)).toEqual({ status: "matched", uniqueId: 42, updatedId: true });
  });

  it("ignores offline duplicates so a single online name match still resolves", () => {
    const offlineDup: Destination = { uniqueId: 43, displayName: "Pedal", isOnline: false };
    const onlineByName: Destination = { uniqueId: 42, displayName: "Pedal", isOnline: true };
    expect(matchDevicePort([offlineDup, onlineByName], port)).toEqual({
      status: "matched",
      uniqueId: 42,
      updatedId: true,
    });
  });

  it("is unavailable with no destinations at all", () => {
    expect(matchDevicePort([], port)).toEqual({ status: "unavailable" });
  });
});

describe("portRemaps", () => {
  const device = (id: string, ref: PortRef): Device => ({
    id,
    name: id,
    port: ref,
    channel: 1,
    programBase: 0,
    bankSelect: "none",
    transport: { type: "none" },
  });

  it("lists only devices found by name at a new id, with that id", () => {
    const pedal = device("pedal", port);
    const synth = device("synth", { uniqueId: 7, displayName: "Synth" });
    const destinations: Destination[] = [
      { uniqueId: 42, displayName: "Pedal", isOnline: true },
      { uniqueId: 7, displayName: "Synth", isOnline: true },
    ];
    expect(portRemaps([pedal, synth], destinations)).toEqual([{ deviceId: "pedal", uniqueId: 42 }]);
  });

  it("lists nothing for an unavailable device", () => {
    expect(portRemaps([device("pedal", port)], [])).toEqual([]);
  });
});

describe("applyPortRemaps", () => {
  const pedal: Device = {
    id: "pedal",
    name: "Pedal",
    port,
    channel: 3,
    programBase: 1,
    bankSelect: "none",
    transport: { type: "none" },
  };

  it("updates the port id of each remapped device and leaves the rest alone", () => {
    const synth: Device = { ...pedal, id: "synth", port: { uniqueId: 7, displayName: "Synth" } };
    expect(applyPortRemaps([pedal, synth], [{ deviceId: "pedal", uniqueId: 42 }])).toEqual([
      { ...pedal, port: { uniqueId: 42, displayName: "Pedal" } },
      synth,
    ]);
  });

  it("ignores a remap for a device that has since been deleted", () => {
    expect(applyPortRemaps([pedal], [{ deviceId: "ghost", uniqueId: 42 }])).toEqual([pedal]);
  });
});
