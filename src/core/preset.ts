import type { Destination } from "./destinations";
import {
  encodeControlChange,
  encodeProgramChange,
  encodeTransport,
  noteOffBytes,
  noteOnBytes,
  parseHex,
} from "./encoding";
import { matchDevicePort } from "./matching";
import type { ChannelMessage, Device, Preset, Step } from "./model";
import type { ScheduledMessage, SendResult } from "./sending";

/**
 * The result of turning a preset into a sendable batch. `messages` is the flat, time-ordered list
 * handed to Swift; `unavailable` is the set of device NAMES that were skipped because their port
 * could not be resolved (SPEC §5 "steps for unavailable devices are skipped"). Names are kept so
 * the feedback string can report them, deduplicated and in first-seen order.
 */
export interface EncodedPreset {
  messages: ScheduledMessage[];
  unavailable: string[];
}

/**
 * Encodes a preset into a batch of scheduled MIDI messages (SPEC §5).
 *
 * Validation is all-or-nothing: every step whose device resolves to a Device is encoded up front,
 * so a single invalid step (bad value, malformed hex, unsupported transport) throws and nothing is
 * returned. Unavailable devices are NOT an error — their steps are skipped and their names
 * collected — but their steps are still validated, because "unavailable" is a runtime condition
 * that must not hide a broken preset.
 *
 * Waits never emit a message but always advance the cumulative offset, so partial sends keep the
 * same timing as a full send (SPEC §5 "Waits still apply").
 */
export function encodePreset(preset: Preset, devices: Device[], destinations: Destination[]): EncodedPreset {
  const byId = new Map(devices.map((device) => [device.id, device]));

  const messages: ScheduledMessage[] = [];
  const unavailable: string[] = [];
  let offsetMs = 0;

  for (const step of preset.steps) {
    if (step.type === "wait") {
      offsetMs += step.ms;
      continue;
    }

    const device = byId.get(step.deviceId);
    if (device === undefined) {
      // Unknown deviceId: treated like an unavailable device, labelled with the raw id so the
      // feedback still names something recognisable (recorded as a low-confidence assumption).
      addUnique(unavailable, step.deviceId);
      continue;
    }

    // Encode first so an invalid step throws regardless of whether its device is reachable: a
    // broken preset must surface even when the device happens to be offline (all-or-nothing).
    const encoded = encodeStep(step, device);

    const match = matchDevicePort(destinations, device.port);
    if (match.status === "unavailable") {
      addUnique(unavailable, device.name);
      continue;
    }

    for (const bytes of encoded) {
      messages.push({ uniqueId: match.uniqueId, bytes: bytes.bytes, offsetMs: offsetMs + bytes.delayMs });
    }
  }

  return { messages, unavailable };
}

/** One encoded MIDI message plus its delay relative to the step's own offset (notes release late). */
interface EncodedBytes {
  bytes: number[];
  delayMs: number;
}

/** Encodes a single non-wait step to its MIDI messages. Throws on any invalid value. */
function encodeStep(step: Exclude<Step, { type: "wait" }>, device: Device): EncodedBytes[] {
  switch (step.type) {
    case "message":
      return encodeChannelMessage(step.message, device);
    case "transport":
      return encodeTransport(device.transport, step.action, device.channel).map(atStep);
    case "raw":
      return [atStep(parseHex(step.hex))];
  }
}

/** Encodes a channel message for a device, applying the device's program base and bank convention. */
function encodeChannelMessage(message: ChannelMessage, device: Device): EncodedBytes[] {
  switch (message.type) {
    case "program":
      return encodeProgramChange({
        program: message.program,
        channel: device.channel,
        programBase: device.programBase,
        bankSelect: device.bankSelect,
        bank: message.bank,
      }).map(atStep);
    case "cc":
      return [atStep(encodeControlChange({ controller: message.controller, value: message.value, channel: device.channel }))];
    case "note":
      // Note On at the step offset, Note Off delayed by the note's duration (SPEC §3 / design note).
      return [
        { bytes: noteOnBytes({ note: message.note, velocity: message.velocity, channel: device.channel }), delayMs: 0 },
        { bytes: noteOffBytes({ note: message.note, channel: device.channel }), delayMs: message.durationMs },
      ];
  }
}

/** Wraps raw bytes as an EncodedBytes with no additional delay beyond the step's own offset. */
function atStep(bytes: number[]): EncodedBytes {
  return { bytes, delayMs: 0 };
}

/** Pushes a name only if it is not already present, preserving first-seen order. */
function addUnique(names: string[], name: string): void {
  if (!names.includes(name)) {
    names.push(name);
  }
}

/**
 * Builds the SPEC §5 feedback string for a completed send. `results` is one entry per message that
 * was actually sent to Swift; `unavailableNames` are the devices that were skipped. "Total" is the
 * number of devices that should have been reached — sent devices plus the unavailable ones — but we
 * report sent MESSAGES against that only as the SPEC's examples do; here we follow the SPEC verbatim
 * using the count of successful results and the unavailable count.
 */
export function summarizeSend(presetName: string, results: SendResult[], unavailableNames: string[]): string {
  const sent = results.filter((result) => result.isSent).length;

  if (sent === 0) {
    return `${presetName}: nothing sent. No devices connected`;
  }

  if (unavailableNames.length === 0) {
    return presetName;
  }

  const total = sent + unavailableNames.length;
  return `${presetName}: sent to ${sent} of ${total}. ${unavailableNames.join(", ")} not connected`;
}
