import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { ExamplePrototype } from "../example-look/example-prototype";

const Search = z.object({
  view: z.enum(["compare", "single"]).optional(),
  surface: z.enum(["card", "review"]).optional(),
  look: z.enum(["today", "plain", "label", "rule"]).optional(),
  sample: z.enum(["cost", "cell", "idempotent", "italian"]).optional(),
});

export const Route = createFileRoute("/design_/example")({
  validateSearch: Search,
  beforeLoad: () => {
    if (!import.meta.env.DEV) throw redirect({ to: "/" });
  },
  component: function DesignExample() {
    const { view, surface, look, sample } = Route.useSearch();
    const navigate = Route.useNavigate();
    return (
      <ExamplePrototype
        view={view ?? "compare"}
        surface={surface ?? "card"}
        look={look ?? "plain"}
        sample={sample ?? "cost"}
        onChange={(next) => void navigate({ search: (s) => ({ ...s, ...next }), replace: true })}
      />
    );
  },
});
