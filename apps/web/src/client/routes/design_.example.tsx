import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { ExamplePrototype } from "../example-look/example-prototype";

const Search = z.object({
  look: z.enum(["today", "plain", "label", "rule"]).optional(),
  sample: z.enum(["cost", "cell", "idempotent", "italian"]).optional(),
});

export const Route = createFileRoute("/design_/example")({
  validateSearch: Search,
  beforeLoad: () => {
    if (!import.meta.env.DEV) throw redirect({ to: "/" });
  },
  component: function DesignExample() {
    const { look, sample } = Route.useSearch();
    const navigate = Route.useNavigate();
    return (
      <ExamplePrototype
        look={look ?? "plain"}
        sample={sample ?? "cost"}
        onChange={(next) => void navigate({ search: (s) => ({ ...s, ...next }), replace: true })}
      />
    );
  },
});
