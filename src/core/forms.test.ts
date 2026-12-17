import { describe, expect, it } from "vitest";
import { resolveDeviceId } from "./forms";

const first = { id: "dev-1" };
const second = { id: "dev-2" };

describe("resolveDeviceId", () => {
  it("keeps the selected id when it is one of the devices", () => {
    expect(resolveDeviceId("dev-2", [first, second])).toBe("dev-2");
  });

  it("falls back to the first device when nothing is selected yet", () => {
    expect(resolveDeviceId("", [first, second])).toBe("dev-1");
  });

  it("falls back to the first device when the selected id is not in the list", () => {
    expect(resolveDeviceId("deleted-device", [first, second])).toBe("dev-1");
  });

  it("returns an empty id when there are no devices", () => {
    expect(resolveDeviceId("", [])).toBe("");
    expect(resolveDeviceId("dev-1", [])).toBe("");
  });
});
