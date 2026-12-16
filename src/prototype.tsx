import { Color, List, showToast, Toast } from "@raycast/api";
import { useEffect, useState } from "react";
import type { Destination } from "./core/destinations";
import { listDestinations } from "./midi-bridge";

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
    <List isLoading={destinations === undefined && !failed}>
      {destinations?.map(({ uniqueId, displayName, isOnline }) => (
        <List.Item
          key={uniqueId}
          title={displayName}
          subtitle={String(uniqueId)}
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
