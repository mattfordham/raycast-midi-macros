import { describe, expect, it } from "vitest";
import { createDeeplink } from "./deeplink";

const target = { owner: "some_author", extension: "midi-macros", command: "fire-macro" };

describe("createDeeplink", () => {
  it("addresses a command by owner, extension and name", () => {
    expect(createDeeplink(target)).toBe("raycast://extensions/some_author/midi-macros/fire-macro");
  });

  it("passes the context as URL-encoded JSON", () => {
    expect(createDeeplink({ ...target, context: { label: "A & B" } })).toBe(
      "raycast://extensions/some_author/midi-macros/fire-macro?context=%7B%22label%22%3A%22A%20%26%20B%22%7D",
    );
  });

  it("adds the launch type before the context", () => {
    expect(createDeeplink({ ...target, launchType: "background", context: { label: "A" } })).toBe(
      "raycast://extensions/some_author/midi-macros/fire-macro?launchType=background&context=%7B%22label%22%3A%22A%22%7D",
    );
  });

  it("uses another Raycast scheme when given one", () => {
    expect(createDeeplink({ ...target, scheme: "raycast-beta" })).toBe(
      "raycast-beta://extensions/some_author/midi-macros/fire-macro",
    );
  });
});
