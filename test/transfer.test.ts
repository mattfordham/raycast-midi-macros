import { describe, expect, it } from "vitest";
import type { Device, Preset } from "../src/core/model";
import type { Store } from "../src/core/storage";
import {
  exportFileName,
  importStore,
  mergeStores,
  parseImport,
  serializeExport,
  upsertById,
} from "../src/core/transfer";

const synth: Device = {
  id: "synth",
  name: "Synth",
  port: { uniqueId: 10, displayName: "Synth Out" },
  channel: 1,
  programBase: 0,
  bankSelect: "cc0",
  transport: { type: "realtime" },
};

const pedal: Device = {
  id: "pedal",
  name: "Pedal",
  port: { uniqueId: -961784103, displayName: "Pedal" },
  channel: 3,
  programBase: 1,
  bankSelect: "none",
  transport: {
    type: "custom",
    actions: { play: { type: "cc", controller: 80, value: 127 } },
  },
};

const verse: Preset = {
  id: "verse",
  name: "Verse",
  tags: ["set"],
  pinned: true,
  steps: [
    { type: "message", deviceId: "synth", message: { type: "program", program: 12 } },
    { type: "transport", deviceId: "pedal", action: "play" },
    { type: "wait", ms: 100 },
    { type: "raw", deviceId: "synth", hex: "F0 7F 7F 06 02 F7" },
  ],
};

const store: Store = { schemaVersion: 1, devices: [synth, pedal], presets: [verse] };

function roundTrip(s: Store): Store {
  return parseImport(serializeExport(s));
}

describe("serializeExport", () => {
  it("writes the store envelope with a format marker and exportedAt", () => {
    const parsed = JSON.parse(serializeExport(store));
    expect(parsed.format).toBe("midi-macros");
    expect(typeof parsed.exportedAt).toBe("string");
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.devices).toHaveLength(2);
    expect(parsed.presets).toHaveLength(1);
  });
});

describe("exportFileName", () => {
  // Built from local parts, so the name matches the clock the user sees.
  const date = new Date(2026, 0, 5, 9, 7, 3);

  it("names the first attempt with the local date and time", () => {
    expect(exportFileName(date, 1)).toBe("midi-macros-2026-01-05-090703.json");
  });

  it("adds a numbered suffix to later attempts so a clash never overwrites a backup", () => {
    expect(exportFileName(date, 2)).toBe("midi-macros-2026-01-05-090703-2.json");
    expect(exportFileName(date, 3)).toBe("midi-macros-2026-01-05-090703-3.json");
  });
});

describe("parseImport", () => {
  it("round-trips a store through serializeExport unchanged", () => {
    expect(roundTrip(store)).toEqual(store);
  });

  it("rejects JSON that is not an export (missing format marker)", () => {
    const raw = JSON.stringify({ schemaVersion: 1, devices: [], presets: [] });
    expect(() => parseImport(raw)).toThrow(/format/i);
  });

  it("rejects a wrong format marker", () => {
    const raw = JSON.stringify({ format: "something-else", schemaVersion: 1, devices: [], presets: [] });
    expect(() => parseImport(raw)).toThrow(/format/i);
  });

  it("rejects malformed JSON", () => {
    expect(() => parseImport("{not json")).toThrow();
  });

  it("rejects an unknown schema version", () => {
    const raw = JSON.stringify({ format: "midi-macros", schemaVersion: 99, devices: [], presets: [] });
    expect(() => parseImport(raw)).toThrow(/schemaVersion/);
  });

  it("accepts an empty store", () => {
    const raw = serializeExport({ schemaVersion: 1, devices: [], presets: [] });
    expect(parseImport(raw)).toEqual({ schemaVersion: 1, devices: [], presets: [] });
  });

  describe("device validation", () => {
    function importWithDevice(device: unknown) {
      const raw = JSON.stringify({ format: "midi-macros", schemaVersion: 1, devices: [device], presets: [] });
      return () => parseImport(raw);
    }

    it("rejects a non-string id", () => {
      expect(importWithDevice({ ...synth, id: 5 })).toThrow();
    });

    it("rejects a non-string name", () => {
      expect(importWithDevice({ ...synth, name: 5 })).toThrow();
    });

    it("rejects a non-integer port uniqueId", () => {
      expect(importWithDevice({ ...synth, port: { uniqueId: 1.5, displayName: "x" } })).toThrow();
    });

    it("rejects a channel outside 1-16", () => {
      expect(importWithDevice({ ...synth, channel: 17 })).toThrow();
      expect(importWithDevice({ ...synth, channel: 0 })).toThrow();
    });

    it("rejects a programBase that is not 0 or 1", () => {
      expect(importWithDevice({ ...synth, programBase: 2 })).toThrow();
    });

    it("rejects an unknown bankSelect", () => {
      expect(importWithDevice({ ...synth, bankSelect: "cc99" })).toThrow();
    });

    it("rejects an unknown transport type", () => {
      expect(importWithDevice({ ...synth, transport: { type: "wobble" } })).toThrow();
    });

    it("rejects a custom transport with an invalid channel message", () => {
      expect(
        importWithDevice({
          ...pedal,
          transport: { type: "custom", actions: { play: { type: "cc", controller: 200, value: 0 } } },
        }),
      ).toThrow();
    });

    it("accepts a custom transport Program action at program 0, which uses base-0 encoding", () => {
      // encodeTransport encodes custom actions with programBase 0, so Program 0 is valid even on a
      // device whose own programBase is 1 (where 0 - 1 = -1 would otherwise be rejected).
      const raw = JSON.stringify({
        format: "midi-macros",
        schemaVersion: 1,
        devices: [{ ...pedal, transport: { type: "custom", actions: { play: { type: "program", program: 0 } } } }],
        presets: [],
      });
      expect(parseImport(raw).devices).toHaveLength(1);
    });

    it("rejects a custom transport action with program: null", () => {
      expect(
        importWithDevice({
          ...pedal,
          transport: { type: "custom", actions: { play: { type: "program", program: null } } },
        }),
      ).toThrow(/custom transport "play": program must be a whole number/);
    });

    it("rejects a custom transport with no actions object", () => {
      expect(importWithDevice({ ...pedal, transport: { type: "custom" } })).toThrow();
    });

    it("rejects a custom transport action with an unknown message type", () => {
      expect(
        importWithDevice({
          ...pedal,
          transport: { type: "custom", actions: { play: { type: "sysex", data: [1, 2] } } },
        }),
      ).toThrow();
    });

    it("accepts valid devices of every transport type", () => {
      const devices = [
        synth,
        pedal,
        { ...synth, id: "mmc", transport: { type: "mmc", deviceId: 127 } },
        { ...synth, id: "none", transport: { type: "none" } },
      ];
      const raw = JSON.stringify({ format: "midi-macros", schemaVersion: 1, devices, presets: [] });
      expect(parseImport(raw).devices).toHaveLength(4);
    });
  });

  describe("preset/step validation", () => {
    function importWithPreset(preset: unknown, devices: Device[] = [synth, pedal]) {
      const raw = JSON.stringify({ format: "midi-macros", schemaVersion: 1, devices, presets: [preset] });
      return () => parseImport(raw);
    }

    it("rejects a step with an invalid channel message", () => {
      const bad: Preset = {
        ...verse,
        steps: [{ type: "message", deviceId: "synth", message: { type: "cc", controller: 999, value: 0 } }],
      };
      expect(importWithPreset(bad)).toThrow();
    });

    it("accepts a step whose deviceId resolves to nothing (a backup made after the device was deleted)", () => {
      // An export taken after a device was deleted must round-trip through import without throwing;
      // the step becomes unavailable ("Missing device") at fire time rather than blocking the restore.
      const orphaned: Preset = {
        ...verse,
        steps: [{ type: "transport", deviceId: "ghost", action: "play" }],
      };
      const raw = JSON.stringify({ format: "midi-macros", schemaVersion: 1, devices: [], presets: [orphaned] });
      expect(parseImport(raw).presets).toEqual([orphaned]);
    });

    describe("a step whose device is missing still has its contents checked", () => {
      function importOrphan(step: unknown) {
        const raw = JSON.stringify({
          format: "midi-macros",
          schemaVersion: 1,
          devices: [],
          presets: [{ ...verse, steps: [step] }],
        });
        return () => parseImport(raw);
      }

      it("rejects a message step with no message", () => {
        expect(importOrphan({ type: "message", deviceId: "ghost" })).toThrow(/step 1/);
      });

      it("rejects a message step with an out-of-range value", () => {
        expect(
          importOrphan({ type: "message", deviceId: "ghost", message: { type: "cc", controller: 999, value: 0 } }),
        ).toThrow(/step 1/);
      });

      it("rejects a message step with an unknown message type", () => {
        expect(importOrphan({ type: "message", deviceId: "ghost", message: { type: "sysex" } })).toThrow(/step 1/);
      });

      it("rejects a raw step whose hex is not a string", () => {
        expect(importOrphan({ type: "raw", deviceId: "ghost", hex: 42 })).toThrow(/step 1/);
      });

      it("rejects a raw step with malformed hex", () => {
        expect(importOrphan({ type: "raw", deviceId: "ghost", hex: "ZZ" })).toThrow(/step 1/);
      });

      it("rejects a transport step with an unknown action", () => {
        expect(importOrphan({ type: "transport", deviceId: "ghost", action: "rewind" })).toThrow(/step 1/);
      });

      it("rejects a step whose deviceId is not a string", () => {
        expect(importOrphan({ type: "transport", deviceId: 7, action: "play" })).toThrow(/step 1/);
      });

      it("accepts a program that is only valid on a base-1 device", () => {
        // The device is gone, so its program numbering is unknown: accept anything valid on either base.
        const step = { type: "message", deviceId: "ghost", message: { type: "program", program: 128 } };
        expect(importOrphan(step)).not.toThrow();
      });

      it("accepts well-formed message, raw and note steps", () => {
        for (const step of [
          { type: "message", deviceId: "ghost", message: { type: "cc", controller: 7, value: 100 } },
          { type: "message", deviceId: "ghost", message: { type: "note", note: 60, velocity: 90, durationMs: 200 } },
          { type: "raw", deviceId: "ghost", hex: "F0 7F 7F 06 02 F7" },
        ]) {
          expect(importOrphan(step)).not.toThrow();
        }
      });
    });

    it("names the problem a macro, the user-facing term, in its error", () => {
      expect(importWithPreset({ ...verse, id: "" })).toThrow(/^Macro has a missing or invalid id/);
    });

    describe("a step whose device exists has its field types checked before encoding", () => {
      function importStep(step: unknown) {
        return importWithPreset({ ...verse, steps: [step] });
      }

      it("rejects a transport action that is not a string", () => {
        expect(importStep({ type: "transport", deviceId: "synth", action: 5 })).toThrow(/step 1/);
      });

      it("rejects an unknown transport action name, even one the object prototype has", () => {
        // On a custom device, `actions["toString"]` would resolve to a function and crash the encoder.
        expect(importStep({ type: "transport", deviceId: "pedal", action: "toString" })).toThrow(/step 1/);
      });

      it("rejects program: null, which the encoder would read as program 0", () => {
        expect(
          importStep({ type: "message", deviceId: "synth", message: { type: "program", program: null } }),
        ).toThrow(/step 1: program must be a whole number/);
      });

      it("rejects a bank that is present but not a whole number", () => {
        const bankless: Device = { ...synth, bankSelect: "none" };
        const step = { type: "message", deviceId: "synth", message: { type: "program", program: 1, bank: null } };
        expect(importWithPreset({ ...verse, steps: [step] }, [bankless])).toThrow(/step 1: bank/);
      });

      it("rejects numbers stored as strings in a cc or note message", () => {
        expect(
          importStep({ type: "message", deviceId: "synth", message: { type: "cc", controller: "7", value: 1 } }),
        ).toThrow(/step 1: controller/);
        expect(
          importStep({
            type: "message",
            deviceId: "synth",
            message: { type: "note", note: 60, velocity: 90, durationMs: "200" },
          }),
        ).toThrow(/step 1: durationMs/);
      });

      it("rejects a wait whose ms is not a number", () => {
        expect(importStep({ type: "wait", ms: "100" })).toThrow(/step 1/);
      });

      it("rejects a message step with no message object", () => {
        expect(importStep({ type: "message", deviceId: "synth" })).toThrow(/step 1/);
      });
    });

    it("names the macro and step when an existing device cannot send a step", () => {
      const bad = { ...verse, steps: [{ type: "transport", deviceId: "synth", action: "record" }] };
      expect(importWithPreset(bad)).toThrow('Macro "Verse": step 1: Realtime transport does not support "record"');
    });

    it("accepts a step whose deviceId resolves to an existing (not imported) device", () => {
      // The preset references `synth`, which is not in the imported device list but is passed as existing.
      const preset: Preset = {
        ...verse,
        steps: [{ type: "transport", deviceId: "synth", action: "play" }],
      };
      const raw = JSON.stringify({ format: "midi-macros", schemaVersion: 1, devices: [], presets: [preset] });
      expect(parseImport(raw, [synth]).presets).toHaveLength(1);
    });
  });
});

describe("upsertById", () => {
  it("appends when no id matches", () => {
    expect(upsertById([synth], pedal)).toEqual([synth, pedal]);
  });

  it("replaces in place when an id matches", () => {
    const renamed = { ...synth, name: "Synth 2" };
    expect(upsertById([synth, pedal], renamed)).toEqual([renamed, pedal]);
  });
});

describe("mergeStores", () => {
  it("merges by upserting ids and returns counts", () => {
    const current: Store = { schemaVersion: 1, devices: [synth], presets: [] };
    const incoming: Store = { schemaVersion: 1, devices: [pedal], presets: [verse] };
    const result = mergeStores(current, incoming, "merge");
    expect(result.store.devices).toEqual([synth, pedal]);
    expect(result.store.presets).toEqual([verse]);
    expect(result.counts).toEqual({ devices: 1, presets: 1 });
  });

  it("merge is idempotent", () => {
    const once = mergeStores(store, store, "merge").store;
    const twice = mergeStores(once, store, "merge").store;
    expect(twice).toEqual(store);
  });

  it("merge replaces an existing id rather than duplicating it", () => {
    const current: Store = { schemaVersion: 1, devices: [synth], presets: [] };
    const renamed = { ...synth, name: "Renamed" };
    const incoming: Store = { schemaVersion: 1, devices: [renamed], presets: [] };
    const result = mergeStores(current, incoming, "merge");
    expect(result.store.devices).toEqual([renamed]);
    expect(result.counts.devices).toBe(1);
  });

  it("replace swaps everything and counts the incoming store", () => {
    const current: Store = { schemaVersion: 1, devices: [synth, pedal], presets: [verse] };
    const incoming: Store = { schemaVersion: 1, devices: [pedal], presets: [] };
    const result = mergeStores(current, incoming, "replace");
    expect(result.store).toEqual(incoming);
    expect(result.counts).toEqual({ devices: 1, presets: 0 });
  });
});

describe("importStore", () => {
  // A file that carries only a macro, whose step targets a device that exists only locally.
  const usesSavedSynth: Preset = {
    id: "solo",
    name: "Solo",
    tags: [],
    pinned: false,
    steps: [{ type: "message", deviceId: "synth", message: { type: "cc", controller: 1, value: 2 } }],
  };
  const file = serializeExport({ schemaVersion: 1, devices: [], presets: [usesSavedSynth] });
  const current: Store = { schemaVersion: 1, devices: [synth], presets: [] };

  it("lets a merged macro use a device that is already saved", () => {
    const { store: merged, counts } = importStore(file, current, "merge");
    expect(merged.devices).toEqual([synth]);
    expect(merged.presets).toEqual([usesSavedSynth]);
    expect(counts).toEqual({ devices: 0, presets: 1 });
  });

  it("rejects a merge whose incoming device would break a macro that is already saved", () => {
    // The saved macro plays the saved synth's realtime transport; the file updates that synth to have
    // no transport. Each half is valid alone, so only the merged store shows the break.
    const playsSynth: Preset = {
      id: "intro",
      name: "Intro",
      tags: [],
      pinned: false,
      steps: [{ type: "transport", deviceId: "synth", action: "play" }],
    };
    const saved: Store = { schemaVersion: 1, devices: [synth], presets: [playsSynth] };
    const update = serializeExport({
      schemaVersion: 1,
      devices: [{ ...synth, transport: { type: "none" } }],
      presets: [],
    });
    expect(() => importStore(update, saved, "merge")).toThrow('Macro "Intro": step 1: Device has no transport');
  });

  it("checks the merged store's macro length, not each half's", () => {
    const long = (id: string): Preset => ({
      id,
      name: id,
      tags: [],
      pinned: false,
      steps: [{ type: "wait", ms: 400_000 }],
    });
    // Different ids, so both survive the merge; neither alone is over ten minutes, and length is
    // per macro, so this merge is fine.
    const saved: Store = { schemaVersion: 1, devices: [], presets: [long("a")] };
    const file = serializeExport({ schemaVersion: 1, devices: [], presets: [long("b")] });
    expect(importStore(file, saved, "merge").store.presets).toHaveLength(2);
  });

  it("accepts a replace whose macros reference a device the replace drops, leaving it unavailable at fire time", () => {
    // Favouring restorable backups: a step pointing at a now-absent device is tolerated on import
    // (it reports as a missing device when fired) rather than blocking the whole restore.
    const { store: replaced, counts } = importStore(file, current, "replace");
    expect(replaced.devices).toEqual([]);
    expect(replaced.presets).toEqual([usesSavedSynth]);
    expect(counts).toEqual({ devices: 0, presets: 1 });
  });
});

describe("parseImport step and macro shapes", () => {
  function withPreset(preset: unknown): string {
    return JSON.stringify({ format: "midi-macros", schemaVersion: 1, devices: [synth], presets: [preset] });
  }

  it("names an unknown step type instead of failing obscurely", () => {
    const raw = withPreset({ ...verse, steps: [{ type: "teleport", deviceId: "synth" }] });
    expect(() => parseImport(raw)).toThrow('Macro "Verse": step 1 has unknown type "teleport"');
  });

  it("rejects tags that are not all strings", () => {
    expect(() => parseImport(withPreset({ ...verse, steps: [], tags: ["ok", 3] }))).toThrow(
      'Macro "Verse": tags must be strings',
    );
  });

  it("rejects a pinned flag that is not a boolean", () => {
    expect(() => parseImport(withPreset({ ...verse, steps: [], pinned: "yes" }))).toThrow(
      'Macro "Verse": pinned must be true or false',
    );
  });
});
