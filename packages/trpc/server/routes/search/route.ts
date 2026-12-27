import { searchInputSchema, searchOutputSchema } from "@repo/services/search/model";
import { searchService } from "../../services";
import { rateLimitedProcedure, router } from "../../trpc";

/**
 * Search (T8.6–T8.8): words, meaning and Gmail in one list. Not in the OpenAPI document
 * (its filters are an object, which a GET query string can't carry cleanly).
 */
export const searchRouter = router({
  query: rateLimitedProcedure("search")
    .input(searchInputSchema)
    .output(searchOutputSchema)
    .query(({ ctx, input }) => searchService.search(ctx.auth.userId, input)),
});
