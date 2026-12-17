import { type LaunchProps, LaunchType, showHUD } from "@raycast/api";
import { describe } from "./core/errors";
import { encodePreset, summarizeSend } from "./core/preset";
import { listDestinations, send } from "./midi-bridge";
import { loadStore } from "./storage";

/**
 * Fire Macro is driven two ways: Quicklinks and hotkeys carry the macro id in
 * `launchContext.presetId` (macros are stored as `Preset`s internally), and a manual palette launch
 * can type it as the `macro` argument. The context wins when both are present, since that is the
 * automated path the design rests on.
 */
export default async function Command({
  launchContext,
  launchType,
  arguments: args,
}: LaunchProps<{ arguments: Arguments.FireMacro; launchContext: { presetId?: string } }>) {
  const presetId = typeof launchContext?.presetId === "string" ? launchContext.presetId : args?.macro?.trim();
  const source = launchType === LaunchType.Background ? "background" : "direct";
  const outcome = `${source}: ${await fire(presetId)}`;

  // A background launch may not be able to show a HUD, so the log carries the outcome too.
  console.log(outcome);
  await showHUD(outcome);
}

async function fire(presetId: string | undefined): Promise<string> {
  if (!presetId) {
    return "nothing sent. No macro id given";
  }

  let encoded: ReturnType<typeof encodePreset>;
  let presetName: string;
  try {
    const store = await loadStore();
    const preset = store.presets.find(({ id }) => id === presetId);
    if (preset === undefined) {
      return `nothing sent. No macro with id "${presetId}"`;
    }
    presetName = preset.name;
    encoded = encodePreset(preset, store.devices, await listDestinations());
  } catch (error) {
    // A bad store, an invalid step, or a failed destination list all land here with nothing sent.
    return `nothing sent. ${describe(error)}`;
  }

  try {
    const results = await send(encoded.messages);
    return summarizeSend(presetName, encoded, results);
  } catch (error) {
    // Swift stopped without reporting results, so the messages may or may not be out.
    return `sending failed. ${describe(error)}`;
  }
}
