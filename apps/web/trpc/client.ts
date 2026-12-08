import { createTRPCContext } from "@trpc/tanstack-react-query";
import type { ServerRouter } from "@repo/trpc/client";

export const { TRPCProvider, useTRPC, useTRPCClient } = createTRPCContext<ServerRouter>();
