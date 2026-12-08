import { prepareTestDatabase } from "@repo/database/testing";

export default async function setup(): Promise<void> {
  await prepareTestDatabase("onedesk_test_services");
}
