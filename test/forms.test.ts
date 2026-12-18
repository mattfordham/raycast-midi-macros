import { describe, expect, it } from "vitest";
import type { Step } from "../src/core/model";
import {
  describeStep,
  deviceChoiceError,
  nameError,
  nameFieldValue,
  parseDataByte,
  parseWholeNumber,
  replaceStep,
  saveStatus,
  resolveDeviceId,
  mergeTags,
  stepItem,
  tagChoices,
  UNTITLED_MACRO,
} from "../src/core/forms";

const first = { id: "dev-1" };
const second = { id: "dev-2" };

describe("resolveDeviceId", () => {
  it("keeps the selected id when it is one of the devices", () => {
    expect(resolveDeviceId("dev-2", [first, second], true)).toBe("dev-2");
    expect(resolveDeviceId("dev-2", [first, second], false)).toBe("dev-2");
  });

  it("falls back to the first device when nothing is selected yet on a new step", () => {
    expect(resolveDeviceId("", [first, second], true)).toBe("dev-1");
  });

  it("falls back to the first device when a new step's selected id is not in the list", () => {
    expect(resolveDeviceId("deleted-device", [first, second], true)).toBe("dev-1");
  });

  it("keeps an edited step's missing selection visible rather than silently retargeting it", () => {
    // Editing a step whose device was deleted must not quietly point at the first device; the user
    // has to choose again. The missing id is returned so the dropdown shows no valid device.
    expect(resolveDeviceId("deleted-device", [first, second], false)).toBe("deleted-device");
  });

  it("returns an empty id when there are no devices", () => {
    expect(resolveDeviceId("", [], true)).toBe("");
    expect(resolveDeviceId("dev-1", [], true)).toBe("");
    expect(resolveDeviceId("", [], false)).toBe("");
  });
});

describe("deviceChoiceError", () => {
  it("passes when the selection is one of the devices", () => {
    expect(deviceChoiceError("dev-2", [first, second], false)).toBeUndefined();
  });

  it("passes for a new step with nothing selected yet, since it falls back to the first device", () => {
    expect(deviceChoiceError("", [first, second], true)).toBeUndefined();
  });

  it("rejects an edited step whose device was deleted until another is chosen", () => {
    expect(deviceChoiceError("deleted-device", [first, second], false)).toMatch(/deleted/);
  });

  it("rejects when there are no devices at all", () => {
    expect(deviceChoiceError("", [], true)).toBe("Choose a device");
    expect(deviceChoiceError("deleted-device", [], false)).toBe("Choose a device");
  });
});

describe("nameError", () => {
  it("passes a name with visible characters", () => {
    expect(nameError(" Verse ", "macro")).toBeUndefined();
  });

  it("rejects an empty or whitespace-only name, since it is saved trimmed", () => {
    expect(nameError("", "macro")).toBe("Give the macro a name");
    expect(nameError("   ", "device")).toBe("Give the device a name");
    expect(nameError(undefined, "device")).toBe("Give the device a name");
  });
});

const locate: Step = { type: "raw", deviceId: "daw", hex: "F0 7F 7F 06 44 06 01 01 00 00 00 00 F7" };
const pause: Step = { type: "wait", ms: 50 };
const play: Step = { type: "transport", deviceId: "daw", action: "play" };

describe("describeStep", () => {
  it("summarises each kind of step on one line", () => {
    expect(describeStep(locate)).toBe("Raw F0 7F 7F 06 44 06 01 01 00 00 00 00 F7");
    expect(describeStep(pause)).toBe("Wait 50 ms");
    expect(describeStep(play)).toBe("Transport Play");
    expect(describeStep({ type: "message", deviceId: "d", message: { type: "cc", controller: 7, value: 100 } })).toBe(
      "CC 7 = 100",
    );
    expect(
      describeStep({
        type: "message",
        deviceId: "d",
        message: { type: "note", note: 60, velocity: 90, durationMs: 250 },
      }),
    ).toBe("Note 60 vel 90 for 250 ms");
    expect(describeStep({ type: "message", deviceId: "d", message: { type: "program", program: 5, bank: 2 } })).toBe(
      "Program 5 bank 2",
    );
  });
});

describe("stepItem", () => {
  const devices = [{ id: "daw", name: "Logic Pro" }];

  it("names the step's device so the row can show it as a pill", () => {
    expect(stepItem(locate, devices)).toEqual({
      kind: "raw",
      title: "Raw F0 7F 7F 06 44 06 01 01 00 00 00 00 F7",
      device: "Logic Pro",
    });
    expect(stepItem(play, devices)).toEqual({ kind: "transport", title: "Transport Play", device: "Logic Pro" });
  });

  it("gives a wait no device", () => {
    expect(stepItem(pause, devices)).toEqual({ kind: "wait", title: "Wait 50 ms" });
  });

  it("flags a step whose device has been deleted", () => {
    expect(stepItem(play, [])).toEqual({ kind: "transport", title: "Transport Play", device: "Missing device" });
  });
});

describe("replaceStep", () => {
  it("swaps the step at the index and keeps the rest in order", () => {
    const stop: Step = { type: "transport", deviceId: "daw", action: "stop" };
    expect(replaceStep([locate, pause, play], 2, stop)).toEqual([locate, pause, stop]);
  });

  it("leaves the input array untouched", () => {
    const steps = [locate, pause];
    replaceStep(steps, 0, play);
    expect(steps).toEqual([locate, pause]);
  });
});

describe("parseWholeNumber", () => {
  it("reads a plain whole number, ignoring surrounding spaces", () => {
    expect(parseWholeNumber(" 250 ", "Wait", 0)).toBe(250);
  });

  it.each(["", "  "])("asks for a value when the field is blank (%j), since new steps start empty", (raw) => {
    expect(() => parseWholeNumber(raw, "Wait", 0)).toThrow("Enter a number");
  });

  it.each(["1.5", "-1", "0x10", "1e2", "12ms"])("rejects %j", (raw) => {
    expect(() => parseWholeNumber(raw, "Wait", 0)).toThrow(`Wait must be a whole number 0 or more, got "${raw}"`);
  });

  it("enforces the minimum", () => {
    expect(() => parseWholeNumber("0", "Program", 1)).toThrow("Program must be a whole number 1 or more");
  });
});

describe("parseDataByte", () => {
  it("reads 0-127", () => {
    expect(parseDataByte("0", "Note")).toBe(0);
    expect(parseDataByte("127", "Note")).toBe(127);
  });

  it.each(["", "  "])("asks for a value when the field is blank (%j), since new steps start empty", (raw) => {
    expect(() => parseDataByte(raw, "Note")).toThrow("Enter a number from 0 to 127");
  });

  it.each(["128", "0x10", "1e2", "-1"])("rejects %j", (raw) => {
    expect(() => parseDataByte(raw, "Note")).toThrow(`Note must be 0-127, got "${raw}"`);
  });
});

describe("tagChoices", () => {
  it("offers every known tag plus any selected tag, distinct and sorted", () => {
    expect(tagChoices(["verse", "chorus"], ["outro", "verse"])).toEqual(["chorus", "outro", "verse"]);
  });

  it("is empty when no macro has a tag yet, so the form can hide the picker", () => {
    expect(tagChoices([], [])).toEqual([]);
  });
});

describe("mergeTags", () => {
  it("adds the typed comma-separated tags to the selection, trimmed and distinct", () => {
    expect(mergeTags(["verse"], " chorus, verse ,, outro ")).toEqual(["verse", "chorus", "outro"]);
  });

  it("treats a missing selection as none, because a hidden tag picker submits no value", () => {
    expect(mergeTags(undefined, "chorus")).toEqual(["chorus"]);
    expect(mergeTags(undefined, "")).toEqual([]);
  });
});

describe("saveStatus", () => {
  it("says a macro nobody has changed yet will save as it is edited", () => {
    expect(saveStatus(false, 0)).toBe("Saves as you edit");
  });

  it("confirms a saved macro and counts its steps", () => {
    expect(saveStatus(true, 0)).toBe("Saved · no steps");
    expect(saveStatus(true, 1)).toBe("Saved · 1 step");
    expect(saveStatus(true, 3)).toBe("Saved · 3 steps");
  });
});

describe("nameFieldValue", () => {
  it("prefills the name field with the macro's name", () => {
    expect(nameFieldValue("Verse")).toBe("Verse");
  });

  it("leaves the field empty for a macro that hasn't been named yet, so there is nothing to delete", () => {
    expect(nameFieldValue(UNTITLED_MACRO)).toBe("");
  });
});
