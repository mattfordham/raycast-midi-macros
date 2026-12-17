import { ChannelMessage, Device, TransportAction, TransportProfile } from "./model";

const STATUS_PROGRAM_CHANGE = 0xc0;
const STATUS_CONTROL_CHANGE = 0xb0;
const STATUS_NOTE_ON = 0x90;
const STATUS_NOTE_OFF = 0x80;

const SYSEX_START = 0xf0;
const SYSEX_END = 0xf7;

/**
 * Parses a raw/SysEx step's hex string into a MIDI byte array. Whitespace is purely cosmetic in
 * the device form (users paste manuals' spaced byte pairs), so any run of whitespace is stripped
 * and the remaining digits are read as consecutive bytes — this means "C0 04" and "C004" are equal,
 * and whitespace is never required to fall on a byte boundary. The result must be complete, valid
 * MIDI bytes (SPEC §3): an even digit count, every byte 0x00-0xFF, and a SysEx frame (one starting
 * with F0) must terminate with F7.
 */
export function parseHex(hex: string): number[] {
  const digits = hex.replace(/\s+/g, "");
  if (digits.length === 0) {
    throw new Error("Hex is empty");
  }
  if (digits.length % 2 !== 0) {
    throw new Error(`Hex must have an even number of digits, got "${hex}"`);
  }
  if (!/^[0-9a-fA-F]+$/.test(digits)) {
    throw new Error(`Hex contains a non-hex character: "${hex}"`);
  }
  const bytes: number[] = [];
  for (let i = 0; i < digits.length; i += 2) {
    bytes.push(parseInt(digits.slice(i, i + 2), 16));
  }
  if (bytes[0] === SYSEX_START && bytes[bytes.length - 1] !== SYSEX_END) {
    throw new Error(`SysEx message must end with F7, got "${hex}"`);
  }
  return bytes;
}

/** A channel's human-facing number (1-16) maps to the low nibble (0-15) of a status byte. */
function channelNibble(channel: number): number {
  if (!Number.isInteger(channel) || channel < 1 || channel > 16) {
    throw new Error(`Channel must be 1-16, got ${channel}`);
  }
  return channel - 1;
}

/** Guards a value that must land in a single 7-bit MIDI data byte. */
function dataByte(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 0 || value > 127) {
    throw new Error(`${label} must be 0-127, got ${value}`);
  }
  return value;
}

/**
 * Encodes a Program Change. Returns a list of messages because bank select, when the device
 * uses it, is sent immediately before the Program Change as its own message(s).
 */
export function encodeProgramChange(input: {
  program: number;
  channel: number;
  programBase: Device["programBase"];
  bankSelect: Device["bankSelect"];
  bank?: number;
}): number[][] {
  const { program, channel, programBase, bankSelect, bank } = input;
  const status = STATUS_PROGRAM_CHANGE | channelNibble(channel);
  const data = dataByte(program - programBase, `Program ${program} with base ${programBase}`);
  return [...bankSelectMessages(channel, bankSelect, bank), [status, data]];
}

export function encodeControlChange(input: { controller: number; value: number; channel: number }): number[] {
  const { controller, value, channel } = input;
  const status = STATUS_CONTROL_CHANGE | channelNibble(channel);
  return [status, dataByte(controller, "Controller"), dataByte(value, "Value")];
}

const CONTROLLER_BANK_MSB = 0; // CC0
const CONTROLLER_BANK_LSB = 32; // CC32

/**
 * Bank select messages that precede a Program Change. Which controllers are used, and how `bank`
 * is interpreted, depends on the device's `bankSelect` convention (SPEC §3). `both` treats `bank`
 * as a 14-bit value split across CC0 (MSB) and CC32 (LSB); the others treat it as a plain 7-bit CC.
 */
function bankSelectMessages(channel: number, bankSelect: Device["bankSelect"], bank?: number): number[][] {
  if (bankSelect === "none") return [];
  if (bank === undefined) {
    throw new Error(`Bank select "${bankSelect}" requires a bank value`);
  }
  switch (bankSelect) {
    case "cc0":
      return [encodeControlChange({ controller: CONTROLLER_BANK_MSB, value: bank, channel })];
    case "cc32":
      return [encodeControlChange({ controller: CONTROLLER_BANK_LSB, value: bank, channel })];
    case "both": {
      if (!Number.isInteger(bank) || bank < 0 || bank > 16383) {
        throw new Error(`Bank must be 0-16383 for "both", got ${bank}`);
      }
      return [
        encodeControlChange({ controller: CONTROLLER_BANK_MSB, value: (bank >> 7) & 0x7f, channel }),
        encodeControlChange({ controller: CONTROLLER_BANK_LSB, value: bank & 0x7f, channel }),
      ];
    }
  }
}

/** Raw Note On bytes. The matching Note Off and its timing are applied by the preset encoder. */
export function noteOnBytes(input: { note: number; velocity: number; channel: number }): number[] {
  const { note, velocity, channel } = input;
  const status = STATUS_NOTE_ON | channelNibble(channel);
  return [status, dataByte(note, "Note"), dataByte(velocity, "Velocity")];
}

/** Raw Note Off bytes, using a release velocity of 0. */
export function noteOffBytes(input: { note: number; channel: number }): number[] {
  const { note, channel } = input;
  const status = STATUS_NOTE_OFF | channelNibble(channel);
  return [status, dataByte(note, "Note"), 0];
}

// MIDI System Realtime bytes. Realtime transport carries no channel or Record action (SPEC §3).
const REALTIME_START = 0xfa;
const REALTIME_CONTINUE = 0xfb;
const REALTIME_STOP = 0xfc;

const REALTIME_BYTES: Partial<Record<TransportAction, number>> = {
  play: REALTIME_START,
  continue: REALTIME_CONTINUE,
  stop: REALTIME_STOP,
};

// MMC command bytes inside an `F0 7F <deviceId> 06 <cmd> F7` SysEx frame. MMC has no Continue.
const MMC_SUB_ID = 0x06; // MMC command sub-ID in the Universal Real Time SysEx frame
const MMC_COMMANDS: Partial<Record<TransportAction, number>> = {
  stop: 0x01,
  play: 0x02,
  record: 0x06,
};

/**
 * Encodes a transport action for a device's transport profile, returning the MIDI message(s).
 *
 * Each profile supports only a subset of actions; an unsupported action throws rather than send
 * something the hardware cannot interpret. `channel` is the device channel, used only by `custom`
 * actions, since realtime and MMC are channel-less.
 */
export function encodeTransport(profile: TransportProfile, action: TransportAction, channel: number): number[][] {
  switch (profile.type) {
    case "none":
      throw new Error("Device has no transport");
    case "realtime": {
      const byte = REALTIME_BYTES[action];
      if (byte === undefined) {
        throw new Error(`Realtime transport does not support "${action}"`);
      }
      return [[byte]];
    }
    case "mmc": {
      const command = MMC_COMMANDS[action];
      if (command === undefined) {
        throw new Error(`MMC transport does not support "${action}"`);
      }
      const deviceId = dataByte(profile.deviceId, "MMC device id");
      return [[0xf0, 0x7f, deviceId, MMC_SUB_ID, command, 0xf7]];
    }
    case "custom": {
      const message = profile.actions[action];
      if (message === undefined) {
        throw new Error(`This device's transport does not support "${action}"`);
      }
      return encodeChannelMessage(message, channel);
    }
  }
}

/**
 * Encodes a bare `ChannelMessage` on a channel, as used by custom transport actions. There is no
 * device program display here, so a Program Change uses base 0 and only its own optional bank.
 */
function encodeChannelMessage(message: ChannelMessage, channel: number): number[][] {
  switch (message.type) {
    case "cc":
      return [encodeControlChange({ controller: message.controller, value: message.value, channel })];
    case "program":
      return encodeProgramChange({
        program: message.program,
        channel,
        programBase: 0,
        bankSelect: message.bank === undefined ? "none" : "cc0",
        bank: message.bank,
      });
    case "note":
      return [
        noteOnBytes({ note: message.note, velocity: message.velocity, channel }),
        noteOffBytes({ note: message.note, channel }),
      ];
  }
}
