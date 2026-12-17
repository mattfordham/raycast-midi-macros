import type { Device } from "./model";

/**
 * The device a step form should actually use. Devices load asynchronously, so a form can mount
 * before any exist and capture an empty selection; a stored step can also point at a device that has
 * since been deleted. Either way the selection falls back to the first available device, so the
 * dropdown never sits on a value it cannot show. Returns "" only when there are no devices at all.
 */
export function resolveDeviceId(selectedId: string, devices: Pick<Device, "id">[]): string {
  if (devices.some((device) => device.id === selectedId)) {
    return selectedId;
  }
  return devices[0]?.id ?? "";
}
