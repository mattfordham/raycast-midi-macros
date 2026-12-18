import { describe, expect, it } from "vitest";
import { macroIdFromContext, NO_MACRO_ID_MESSAGE } from "../src/core/deeplink";

describe("macroIdFromContext", () => {
  it("reads the macro id a Quicklink carries as presetId", () => {
    expect(macroIdFromContext({ presetId: "abc-123" })).toBe("abc-123");
  });

  it("returns undefined for a direct launch with no context", () => {
    expect(macroIdFromContext(undefined)).toBeUndefined();
    expect(macroIdFromContext({})).toBeUndefined();
  });

  it("ignores a blank or non-string presetId", () => {
    expect(macroIdFromContext({ presetId: "  " })).toBeUndefined();
    expect(macroIdFromContext({ presetId: 42 })).toBeUndefined();
  });
});

describe("NO_MACRO_ID_MESSAGE", () => {
  it("points a direct launch at creating a Quicklink from Search Macros", () => {
    expect(NO_MACRO_ID_MESSAGE).toBe("Create a Quicklink from Search Macros to fire a macro");
  });
});
