import { prepareTestDatabase } from "./testing";

export default async function setup(): Promise<void> {
  await prepareTestDatabase("onedesk_test_database");
}
