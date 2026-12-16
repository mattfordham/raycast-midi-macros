import { Action, ActionPanel, Color, List, showToast, Toast } from "@raycast/api";
import { useEffect, useState } from "react";
import manifest from "../package.json";
import { createDeeplink } from "./core/deeplink";
import type { Destination } from "./core/destinations";
import { listDestinations } from "./midi-bridge";

const quicklinks = (["A", "B"] as const).flatMap((id) =>
  ([undefined, "background"] as const).map((launchType) => ({
    name: `Fire Preset ${id}${launchType ? " (Background)" : ""}`,
    link: createDeeplink({
      scheme: process.env.RAYCAST_SCHEME,
      owner: manifest.author,
      extension: manifest.name,
      command: "fire-preset",
      launchType,
      context: { label: `Quicklink ${id}` },
    }),
  })),
);

const quicklinkActions = (
  <ActionPanel>
    {quicklinks.map((quicklink) => (
      <Action.CreateQuicklink
        key={quicklink.link}
        title={`Create Quicklink: ${quicklink.name}`}
        quicklink={quicklink}
      />
    ))}
  </ActionPanel>
);

export default function Command() {
  const [destinations, setDestinations] = useState<Destination[]>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    listDestinations()
      .then(setDestinations)
      .catch((error) => {
        setFailed(true);
        showToast({ style: Toast.Style.Failure, title: "Could not list MIDI destinations", message: String(error) });
      });
  }, []);

  return (
    <List isLoading={destinations === undefined && !failed} actions={quicklinkActions}>
      {destinations?.map(({ uniqueId, displayName, isOnline }) => (
        <List.Item
          key={uniqueId}
          title={displayName}
          subtitle={String(uniqueId)}
          actions={quicklinkActions}
          accessories={[
            {
              tag: isOnline
                ? { value: "Online", color: Color.Green }
                : { value: "Offline", color: Color.SecondaryText },
            },
          ]}
        />
      ))}
    </List>
  );
}
