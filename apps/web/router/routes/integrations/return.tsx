import { createFileRoute } from "@tanstack/react-router";
import { ConnectReturn } from "~/components/integrations/connect-return";

/** /app/integrations/return: where Corsair's Hub sends people after connecting (D75). */
export const Route = createFileRoute("/integrations/return")({
  component: ConnectReturn,
});
