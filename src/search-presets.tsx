import {
  Action,
  ActionPanel,
  Alert,
  closeMainWindow,
  Color,
  confirmAlert,
  Icon,
  Keyboard,
  List,
  showHUD,
} from "@raycast/api";
import { useCachedPromise } from "@raycast/utils";
import manifest from "../package.json";
import CreatePreset from "./create-preset";
import { createDeeplink } from "./core/deeplink";
import type { Device, Preset } from "./core/model";
import { encodePreset, summarizeSend } from "./core/preset";
import { listDestinations, send } from "./midi-bridge";
import { deletePreset, loadStore, upsertPreset } from "./storage";

/**
 * Search Presets (SPEC §6): the primary stage view. Pinned presets sort to the top, and the default
 * action fires the selected preset the same way Fire Preset does. The ActionPanel also carries edit,
 * duplicate, pin/unpin, delete, and a Create Quicklink that encodes a Fire Preset deeplink so a
 * preset can be bound to a Raycast hotkey.
 */
export default function Command() {
  const { data, isLoading, revalidate } = useCachedPromise(async () => {
    const store = await loadStore();
    return { presets: store.presets, devices: store.devices };
  });

  const presets = data?.presets ?? [];
  const devices = data?.devices ?? [];

  const pinned = presets.filter((preset) => preset.pinned);
  const unpinned = presets.filter((preset) => !preset.pinned);

  const createAction = (
    <Action.Push
      title="Create Preset"
      icon={Icon.Plus}
      target={<CreatePreset onSaved={revalidate} />}
      shortcut={Keyboard.Shortcut.Common.New}
    />
  );

  function renderItem(preset: Preset) {
    return (
      <List.Item
        key={preset.id}
        icon={preset.pinned ? Icon.Tack : Icon.Music}
        title={preset.name}
        accessories={preset.tags.map((tag) => ({ tag: { value: tag, color: Color.SecondaryText } }))}
        actions={
          <ActionPanel>
            <Action title="Fire Preset" icon={Icon.Bolt} onAction={() => firePreset(preset, devices)} />
            <Action.Push
              title="Edit Preset"
              icon={Icon.Pencil}
              target={<CreatePreset preset={preset} onSaved={revalidate} />}
              shortcut={Keyboard.Shortcut.Common.Edit}
            />
            <Action
              title="Duplicate Preset"
              icon={Icon.CopyClipboard}
              shortcut={{ modifiers: ["cmd"], key: "d" }}
              onAction={async () => {
                await duplicatePreset(preset);
                revalidate();
              }}
            />
            <Action
              title={preset.pinned ? "Unpin Preset" : "Pin Preset"}
              icon={preset.pinned ? Icon.TackDisabled : Icon.Tack}
              shortcut={Keyboard.Shortcut.Common.Pin}
              onAction={async () => {
                await upsertPreset({ ...preset, pinned: !preset.pinned });
                revalidate();
              }}
            />
            <Action.CreateQuicklink
              title="Create Quicklink"
              quicklink={{
                name: `Fire ${preset.name}`,
                link: createDeeplink({
                  scheme: process.env.RAYCAST_SCHEME,
                  owner: manifest.author,
                  extension: manifest.name,
                  command: "fire-preset",
                  context: { presetId: preset.id },
                }),
              }}
            />
            {createAction}
            <Action
              title="Delete Preset"
              icon={Icon.Trash}
              style={Action.Style.Destructive}
              shortcut={{ modifiers: ["ctrl"], key: "x" }}
              onAction={async () => {
                if (await confirmDeletePreset(preset)) {
                  revalidate();
                }
              }}
            />
          </ActionPanel>
        }
      />
    );
  }

  return (
    <List isLoading={isLoading} searchBarPlaceholder="Search presets by name or tag">
      <List.EmptyView
        title="No presets yet"
        description="Build a preset from a list of MIDI steps."
        icon={Icon.Music}
        actions={<ActionPanel>{createAction}</ActionPanel>}
      />
      <List.Section title="Pinned">{pinned.map(renderItem)}</List.Section>
      <List.Section title="All">{unpinned.map(renderItem)}</List.Section>
    </List>
  );
}

/**
 * Fires a preset exactly as Fire Preset does: close the window, encode against the live
 * destinations, send, and report via HUD. Any failure before or during the send becomes a
 * describe-error HUD rather than a thrown, swallowed error.
 */
async function firePreset(preset: Preset, devices: Device[]) {
  await closeMainWindow();
  try {
    const destinations = await listDestinations();
    const encoded = encodePreset(preset, devices, destinations);
    const results = await send(encoded.messages);
    await showHUD(summarizeSend(preset.name, encoded, results));
  } catch (error) {
    await showHUD(`${preset.name}: failed. ${describe(error)}`);
  }
}

/** Deep-copies a preset under a new id and a " copy" name so the original is untouched. */
async function duplicatePreset(preset: Preset) {
  const copy: Preset = {
    ...structuredClone(preset),
    id: crypto.randomUUID(),
    name: `${preset.name} copy`,
  };
  await upsertPreset(copy);
}

async function confirmDeletePreset(preset: Preset): Promise<boolean> {
  const confirmed = await confirmAlert({
    title: `Delete "${preset.name}"?`,
    message: "This cannot be undone.",
    primaryAction: { title: "Delete", style: Alert.ActionStyle.Destructive },
  });
  if (!confirmed) {
    return false;
  }
  await deletePreset(preset.id);
  return true;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
