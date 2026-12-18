# MIDI Macros: Specification

Status: draft, 2026-12-16. A prototype is built and partly tested (see section 10). The v1 commands are not built yet.

## 1. Summary

A Raycast extension that sends MIDI from saved macros. One macro can address several devices at once, for example to recall a scene across a pedalboard and a synth, or to start a looper.

**Context**

- Used both on stage and in the studio.
- Targets are mostly hardware: guitar pedals, synths, and modular gear, reached through multi-port interfaces and direct USB.
- Built for personal use first, with a possible Raycast Store release later.

**Goals**

1. Fire a multi-device macro from search or a hotkey.
2. Define each device once, so a port or channel change never means editing macros.
3. Report missing devices clearly, and still send to the ones that are present.
4. Feel immediate.

**Non-goals**

- Generating MIDI clock, or any other continuous output. Commands are short-lived.
- Receiving MIDI, MIDI learn, or reading state back from devices.
- Providing a virtual MIDI port. The macOS IAC Driver covers software targets.
- Windows support.
- Being the only means of control on stage. A hardware fallback is recommended.

## 2. Concepts

| Term | Meaning |
|---|---|
| **Port** | A CoreMIDI destination, such as one output of a multi-port interface |
| **Device** | A piece of gear: a port, a channel, and its MIDI conventions |
| **Macro** | A named, ordered list of steps. Stored internally as a `Preset` |
| **Step** | One message to one device, or a wait |

Several devices can share a port on different channels, as with pedals chained from one output.

## 3. Data model

```ts
interface PortRef {
  uniqueId: number; // CoreMIDI unique ID: signed, can be negative
  displayName: string;
}

interface Device {
  id: string;
  name: string;
  port: PortRef;
  channel: number; // 1-16
  programBase: 0 | 1; // number the hardware shows for its first program
  bankSelect: "none" | "cc0" | "cc32" | "both";
  transport: TransportProfile;
}

type TransportAction = "play" | "stop" | "continue" | "record";

type TransportProfile =
  | { type: "none" }
  | { type: "realtime" } // Start, Stop, Continue
  | { type: "mmc"; deviceId: number } // 0-127, where 127 addresses all devices
  | { type: "custom"; actions: Partial<Record<TransportAction, ChannelMessage>> };

type ChannelMessage =
  | { type: "cc"; controller: number; value: number }
  | { type: "note"; note: number; velocity: number; durationMs: number }
  | { type: "program"; program: number; bank?: number };

type Step =
  | { type: "message"; deviceId: string; message: ChannelMessage }
  | { type: "transport"; deviceId: string; action: TransportAction }
  | { type: "raw"; deviceId: string; hex: string } // includes SysEx
  | { type: "wait"; ms: number };

interface Preset {
  id: string;
  name: string;
  tags: string[];
  pinned: boolean;
  steps: Step[];
}
```

### Rules

- `program` is stored as the hardware displays it. The encoder subtracts `programBase`, and the result must be 0-127.
- `bank` is the raw MIDI value. With `cc0` or `cc32` it is 0-127. With `both` it is 0-16383, split into MSB (CC 0) and LSB (CC 32).
- Bank select is sent immediately before its Program Change. Without a `bank`, only the Program Change is sent.
- Realtime transport has no channel, so it reaches everything on that port. The device form must say so.
- Realtime has no Record action, and MMC has no Continue action. The editor offers only actions the device supports.
- Raw hex must be one complete, valid MIDI message. SysEx must start with `F0` and end with `F7`.
- A device used by any macro cannot be deleted without a warning listing those macros.

### Storage

Data is kept in Raycast `LocalStorage` as JSON with a `schemaVersion`, so later changes can be migrated.

## 4. Port matching

Observed on the development machine:

- Display names include names assigned by the user. One four-port interface shows two outputs labeled after the attached gear and two with default names.
- Short names repeat. "Port 2" appears on more than one interface, so only the display name is usable.
- Unique IDs are signed and can be negative.
- CoreMIDI remembers unplugged devices, so being known is not the same as being connected.

Matching order when sending:

1. An online port with the same `uniqueId`.
2. Otherwise, the one online port with the same `displayName`. The stored ID is then updated.
3. Otherwise the device is **unavailable**. If several ports share the name, the extension never guesses.

## 5. Sending

1. Load the macro and resolve each device to a port.
2. Encode every step to bytes, with a time offset from the start.
3. Pass the whole batch to Swift in one call.
4. Swift schedules the messages, stays alive until the last is sent, and returns a result per message.
5. Show the outcome.

**Validation:** if any step is invalid, or the macro runs longer than 10 minutes, nothing is sent.

**Missing devices:** steps for unavailable devices are skipped and the rest are sent. Waits still apply, so timing does not change.

**Ordering:** steps go out in list order. Without a wait they are sent back to back. The editor should mention that some gear needs a short wait between a Program Change and a following CC.

**Feedback**

| Result | Message |
|---|---|
| All sent | `Verse` |
| Some sent | `Verse: sent to 2 of 3. Microcosm not connected` |
| None sent | `Verse: nothing sent. No devices connected` |
| Connected, but sending failed | `Verse: sent to 1 of 2. Synth failed` |

Counts are of devices. A device counts as sent only if all of its messages were.

"Sent" means handed to CoreMIDI. Output is one-way, so the extension cannot tell whether gear behind a DIN port is on or listening.

## 6. Commands

### v1

| Command | Behavior |
|---|---|
| **Search Macros** | Lists macros, pinned first. Enter closes Raycast and fires. Other actions: edit, duplicate, pin, delete, create Quicklink, and import/export |
| **Create Macro** | A name-and-tags form, then a list of steps, one row per step with its device as a pill. Steps can be added, edited, and deleted. New steps go at the end, and there is no reordering. Editing a macro opens the step list directly |
| **Manage Devices** | Add, edit, and delete devices, and send a test message. Shows which are connected. Also carries import/export |
| **Fire Macro** | No-view command that fires the macro a Quicklink names. It takes no arguments; launched directly, it points to Create Quicklink |
| **Panic** | Sends All Sound Off (CC 120) and All Notes Off (CC 123) on every device's port and channel |

Panic does not send transport Stop. Not all gear honors CC 120 or CC 123.

### Import and export (milestone 3)

Search Macros and Manage Devices both carry the same actions, including in their empty views:

- **Export to File** writes `~/Downloads/midi-macros-YYYY-MM-DD.json` and shows it in Finder. **Copy JSON** copies the same content.
- **Import** merges by default: a matching id is replaced and new ids are added, so re-importing a file is idempotent.
- **Replace All** swaps the whole store for the file's contents, after a destructive confirmation.

The file is the storage envelope (`schemaVersion`, `devices`, `presets`) plus a `"format": "midi-macros"` marker and `exportedAt`. Import validates every device and step, and every step's device must exist in the file or in the current store, before anything is saved.

### Later

- Quick Send, such as `pc 12 ch 1`
- Device templates with named controls, such as "Bypass" instead of CC 102
- Reordering steps within a macro
- Live features: setlists with Next / Previous, a Check Devices command, and standalone transport commands

### Hotkeys

Raycast assigns hotkeys to commands and Quicklinks, not to items within a list. Each macro therefore gets a Quicklink that deep-links to **Fire Macro**. Searching for a Quicklink and running it worked without a prompt in the prototype, but firing by hotkey is untested (see the milestone 1 results in section 10). Check it before building the v1 commands that rely on it.

## 7. Transport on pedals and modular gear

There is no common standard, which is why transport is set per device.

- **Pedals and loopers** often use CCs or notes, so use `custom`.
- **Sequencers and MIDI-to-CV modules** often follow realtime Start and Stop, so use `realtime`.
- **Clock:** many sequencers advance only while receiving MIDI clock. Start alone may do nothing unless another source supplies it.

Each device's manual is the authority. These are starting points, not guarantees.

## 8. Architecture

| Layer | Responsibility |
|---|---|
| **React (TypeScript)** | Commands, forms, lists, feedback |
| **Core (TypeScript)** | Encoding, validation, scheduling, port matching. Pure functions with no Raycast imports |
| **Storage (TypeScript)** | Loading, saving, migrating |
| **Swift** | Lists ports and sends scheduled bytes. No knowledge of macros or devices |

The Swift interface is two functions:

```swift
@raycast func listDestinations() throws -> [Destination]
@raycast func send(messages: [ScheduledMessage]) async throws -> [SendResult]
```

Swift is connected through [`extensions-swift-tools`](https://github.com/raycast/extensions-swift-tools), which needs Xcode 16.3 or later to build. The extension is declared macOS-only.

## 9. Testing

Development is test-first.

- **Unit (Vitest):** encoding, validation, matching, scheduling, migrations. This covers most of the logic.
- **Integration:** Swift sends through an IAC bus, and a test listener compares the received bytes and timing.
- **Manual:** a checklist covering real hardware, unplugging an interface, and firing by hotkey.

Key cases: program 1 and 128 with `programBase: 1`; program 0 and 127 with `programBase: 0`; 14-bit bank splitting; negative port IDs; duplicate port names; one missing device among several; malformed SysEx.

## 10. Milestones

1. **Prototype.** List ports, send a Program Change to real hardware, fire by Quicklink hotkey, measure latency.
   *Done when* a hotkey changes a program on real gear without a prompt, and the latency is recorded.

   **Results so far (2026-12-16): not done.** No hotkey has been tested, nothing has been sent to real hardware, and no latency has been recorded.

   Tested:
   - Swift works through `extensions-swift-tools`, with the CoreMIDI code in a separate library target.
   - Over an IAC loopback, `send` delivered the exact bytes in order. With requested gaps of 0, 20, 50, and 150 ms, actual gaps were within 0.12 ms.
   - In Raycast 2.17.1, with the extension loaded by `ray develop`, **Fire Preset** (now Fire Macro) and one Quicklink were each run twice from search. All four sends succeeded. A screenshot of the first run shows the correct Program Change in MIDI Monitor.
   - No confirmation prompt was seen, although Raycast's documentation says deeplinks ask for one.
   - No lag was noticed. This is an impression, not a measurement.

   Not tested (deferred):
   - Firing by hotkey, the main open risk for the macro hotkey design.
   - A second Quicklink, background launches, and behavior after restarting Raycast.
   - The error shown in Raycast when MIDI Monitor is closed. The selection logic has unit tests.
   - Latency. The 150 ms target is unchanged and unverified. Each press currently starts Swift twice, once to list ports and once to send.
   - Real hardware.

2. **Core (v1).** The five v1 commands.
   *Done when* one macro changes at least two devices on different interfaces, and unplugging one gives the correct partial result.
3. **Store.** Import and export (done), icon, screenshots, README, and a review against current Store guidelines. The extension is renamed from Raycast MIDI (`raycast-midi`) to MIDI Macros (`midi-macros`), and the user-facing word "preset" becomes "macro". Changing the extension name likely orphans existing `LocalStorage` data, Quicklinks and hotkeys, so data moves across with export and import.

**Latency target:** under 150 ms from hotkey to MIDI output. This is a provisional figure, to be revised after milestone 1.

## 11. Open questions

1. Is a fresh Swift process per send fast enough? If not, what is the alternative? *Still open:* no lag was noticed in the prototype, but latency was not measured.
2. Do Quicklink hotkeys prompt for confirmation, and only once or every time? *Still open:* a Quicklink run from search showed no prompt, but hotkeys are untested.
3. Which devices should be used for the first real tests, and what do their manuals specify?
4. Should a macro be able to include another macro, such as a shared "all bypass"?
