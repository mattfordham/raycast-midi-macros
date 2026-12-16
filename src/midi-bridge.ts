import { listDestinations as listDestinationsInSwift } from "swift:../swift";
import { type Destination, parseDestinations } from "./core/destinations";

export async function listDestinations(): Promise<Destination[]> {
  return parseDestinations(await listDestinationsInSwift());
}
