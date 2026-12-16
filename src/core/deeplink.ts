export interface DeeplinkOptions {
  /** The URL scheme of the Raycast app. Beta builds may use their own. */
  scheme?: string;
  /** The extension's `owner`, or its `author` if it has no owner. */
  owner: string;
  extension: string;
  command: string;
  launchType?: "userInitiated" | "background";
  context?: Record<string, unknown>;
}

/** Format: https://developers.raycast.com/information/lifecycle/deeplinks */
export function createDeeplink(options: DeeplinkOptions): string {
  const { scheme = "raycast", owner, extension, command, launchType, context } = options;
  const query = [
    launchType && `launchType=${launchType}`,
    context && `context=${encodeURIComponent(JSON.stringify(context))}`,
  ].filter(Boolean);

  const url = `${scheme}://extensions/${owner}/${extension}/${command}`;
  return query.length > 0 ? `${url}?${query.join("&")}` : url;
}
