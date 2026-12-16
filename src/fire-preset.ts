import { type LaunchProps, LaunchType, showHUD } from "@raycast/api";
import { type Destination, findOnlyOnlineByPrefix } from "./core/destinations";
import { listDestinations, send } from "./midi-bridge";

const targetNamePrefix = "MIDI Monitor";

/**
 * Program Change on channel 3, program byte 41 (program 42 when counting from 1).
 * Channel and program differ, and neither is at the edge of its range, so a number
 * that is off by one shows up as a different value.
 */
const programChange = [0xc2, 0x29];

export default async function Command({ launchContext, launchType }: LaunchProps) {
  const label = typeof launchContext?.label === "string" ? launchContext.label : "Direct launch";
  const source = launchType === LaunchType.Background ? `${label} (background)` : label;
  const outcome = `${source}: ${await fire()}`;

  // A background launch may not be able to show a HUD, so the log has the outcome too.
  console.log(outcome);
  await showHUD(outcome);
}

async function fire(): Promise<string> {
  let target: Destination;
  try {
    target = findOnlyOnlineByPrefix(await listDestinations(), targetNamePrefix);
  } catch (error) {
    return `nothing sent. ${describe(error)}`;
  }

  try {
    const [result] = await send([{ uniqueId: target.uniqueId, bytes: programChange, offsetMs: 0 }]);
    return result.isSent ? `sent to ${target.displayName}` : `nothing sent. ${result.error}`;
  } catch (error) {
    // Swift stopped without reporting a result, so the message may or may not be out.
    return `sending failed. ${describe(error)}`;
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
