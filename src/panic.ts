import { showHUD } from "@raycast/api";
import { encodeControlChange } from "./core/encoding";
import { matchDevicePort } from "./core/matching";
import type { ScheduledMessage } from "./core/sending";
import { listDestinations, send } from "./midi-bridge";
import { loadStore } from "./storage";

// All Sound Off and All Notes Off (SPEC §6). Sent instead of transport Stop so gear with a stuck
// note or a sustain pedal held down goes quiet even when it ignores transport.
const CC_ALL_SOUND_OFF = 120;
const CC_ALL_NOTES_OFF = 123;

/**
 * Silences every connected device at once. Each device contributes two Control Change messages on
 * its own channel, all batched into a single `send` so the whole rig goes quiet together. Offline
 * or ambiguous devices are skipped — `matchDevicePort` only matches a single online destination.
 */
export default async function Command() {
  const store = await loadStore();

  if (store.devices.length === 0) {
    await showHUD("Panic: no devices configured");
    return;
  }

  const destinations = await listDestinations();
  const messages: ScheduledMessage[] = [];
  let reachedDevices = 0;

  for (const device of store.devices) {
    const match = matchDevicePort(destinations, device.port);
    if (match.status !== "matched") {
      continue;
    }
    reachedDevices += 1;
    for (const controller of [CC_ALL_SOUND_OFF, CC_ALL_NOTES_OFF]) {
      messages.push({
        uniqueId: match.uniqueId,
        bytes: encodeControlChange({ controller, value: 0, channel: device.channel }),
        offsetMs: 0,
      });
    }
  }

  if (reachedDevices === 0) {
    await showHUD("Panic: no devices connected");
    return;
  }

  try {
    await send(messages);
    await showHUD(`Panic sent to ${reachedDevices} ${reachedDevices === 1 ? "device" : "devices"}`);
  } catch (error) {
    await showHUD(`Panic failed. ${error instanceof Error ? error.message : String(error)}`);
  }
}
