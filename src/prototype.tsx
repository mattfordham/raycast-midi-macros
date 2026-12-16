import { Detail } from "@raycast/api";
import { useEffect, useState } from "react";
import { greet } from "swift:../swift";

export default function Command() {
  const [greeting, setGreeting] = useState<string>();

  useEffect(() => {
    greet("MIDI").then(setGreeting);
  }, []);

  return <Detail isLoading={greeting === undefined} markdown={greeting} />;
}
