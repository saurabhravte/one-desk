import "server-only";
import { auth } from "@clerk/nextjs/server";
import type { ServerRouter } from "@repo/trpc/client";
import { createTRPCClient } from "@repo/trpc/client";
import { createTRPCHttpBatchClientClient } from "~/trpc/create-client";

/**
 * Server components: calls go out with the current request's Clerk session token
 * (read from the request; there is no cache to skip on the server).
 */
const getToken = async () => (await auth()).getToken();

export const api = createTRPCClient<ServerRouter>({
  links: [createTRPCHttpBatchClientClient({ getToken })],
});

export const apiStreaming = createTRPCClient<ServerRouter>({
  links: [createTRPCHttpBatchClientClient({ enableStreaming: true, getToken })],
});
