import {
  Action,
  ActionPanel,
  Alert,
  Clipboard,
  Form,
  Icon,
  Keyboard,
  showInFinder,
  showToast,
  Toast,
  confirmAlert,
  useNavigation,
} from "@raycast/api";
import { showFailureToast } from "@raycast/utils";
import { readFile, writeFile } from "fs/promises";
import { homedir } from "os";
import { join } from "path";
import { useState } from "react";
import { describe } from "../core/errors";
import { mergeStores, parseImport, serializeExport, type MergeCounts } from "../core/transfer";
import { loadStore, saveStore } from "../storage";

/**
 * JSON import/export actions (SPEC §6). These are shared by
 * Search Macros and Manage Devices so the same store can be moved from either view. `revalidate`
 * refreshes the host list after an import changes the saved store.
 */
export function TransferActions({ revalidate }: { revalidate: () => void }) {
  return (
    <ActionPanel.Section title="Transfer">
      <Action title="Export to File" icon={Icon.Download} onAction={exportToFile} />
      <Action title="Copy JSON" icon={Icon.CopyClipboard} onAction={copyJson} />
      <Action.Push
        title="Import from File"
        icon={Icon.Upload}
        target={<ImportForm mode="merge" revalidate={revalidate} />}
        shortcut={Keyboard.Shortcut.Common.Open}
      />
      <Action.Push
        title="Replace All from File"
        icon={Icon.ExclamationMark}
        target={<ImportForm mode="replace" revalidate={revalidate} />}
      />
    </ActionPanel.Section>
  );
}

/**
 * Copies the whole store as export JSON. A plain action (not Action.CopyToClipboard) because the
 * store is loaded asynchronously on click, so it always reflects what is currently saved.
 */
async function copyJson() {
  try {
    const store = await loadStore();
    await Clipboard.copy(serializeExport(store));
    await showToast({ style: Toast.Style.Success, title: "Copied JSON to clipboard" });
  } catch (error) {
    await showFailureToast(error, { title: "Copy failed" });
  }
}

/** Writes the store to ~/Downloads with a dated filename and reveals it in Finder. */
async function exportToFile() {
  try {
    const store = await loadStore();
    const date = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
    const path = join(homedir(), "Downloads", `midi-macros-${date}.json`);
    await writeFile(path, serializeExport(store), "utf8");
    await showInFinder(path);
    await showToast({ style: Toast.Style.Success, title: "Exported", message: path });
  } catch (error) {
    await showFailureToast(error, { title: "Export failed" });
  }
}

function describeCounts(counts: MergeCounts): string {
  return `${counts.devices} device${counts.devices === 1 ? "" : "s"}, ${counts.presets} macro${
    counts.presets === 1 ? "" : "s"
  }`;
}

/**
 * A one-file picker that imports (merge) or replaces the store. The chosen file is parsed and
 * validated in depth before anything is written, confirmed with counts (replace is a destructive
 * confirm), then merged, saved, and the host list revalidated.
 */
function ImportForm({ mode, revalidate }: { mode: "merge" | "replace"; revalidate: () => void }) {
  const { pop } = useNavigation();
  const [files, setFiles] = useState<string[]>([]);

  async function onSubmit() {
    const [path] = files;
    if (!path) {
      await showFailureToast(new Error("Choose a file to import"), { title: "Nothing selected" });
      return;
    }
    try {
      const raw = await readFile(path, "utf8");
      const current = await loadStore();
      const incoming = parseImport(raw, current.devices);
      const { store, counts } = mergeStores(current, incoming, mode);

      const confirmed =
        mode === "replace"
          ? await confirmAlert({
              title: "Replace everything?",
              message: `This replaces your saved store with ${describeCounts(counts)}. This cannot be undone.`,
              primaryAction: { title: "Replace All", style: Alert.ActionStyle.Destructive },
            })
          : await confirmAlert({
              title: "Import this file?",
              message: `Merge in ${describeCounts(counts)}. Entries with the same id are overwritten.`,
              primaryAction: { title: "Import" },
            });
      if (!confirmed) return;

      await saveStore(store);
      await showToast({
        style: Toast.Style.Success,
        title: mode === "replace" ? "Replaced" : "Imported",
        message: describeCounts(counts),
      });
      revalidate();
      pop();
    } catch (error) {
      await showFailureToast(new Error(describe(error)), { title: "Import failed" });
    }
  }

  return (
    <Form
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title={mode === "replace" ? "Replace All" : "Import"}
            icon={mode === "replace" ? Icon.ExclamationMark : Icon.Upload}
            onSubmit={onSubmit}
          />
        </ActionPanel>
      }
    >
      <Form.Description
        title={mode === "replace" ? "Replace All" : "Import"}
        text={
          mode === "replace"
            ? "Pick a midi-macros export to replace your entire store."
            : "Pick a midi-macros export to merge into your store. Matching ids are overwritten."
        }
      />
      <Form.FilePicker id="file" title="File" allowMultipleSelection={false} value={files} onChange={setFiles} />
    </Form>
  );
}
