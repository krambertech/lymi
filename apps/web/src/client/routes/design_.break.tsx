import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { BreakPrototype } from "../break/break-prototype";

const Search = z.object({
  look: z.enum(["a", "b", "c"]).optional(),
  scene: z.enum(["pick", "planned", "during", "back"]).optional(),
});

export const Route = createFileRoute("/design_/break")({
  validateSearch: Search,
  beforeLoad: () => {
    if (!import.meta.env.DEV) throw redirect({ to: "/" });
  },
  component: function DesignBreak() {
    const { look, scene } = Route.useSearch();
    const navigate = Route.useNavigate();
    return (
      <BreakPrototype
        look={look ?? "a"}
        scene={scene ?? "planned"}
        onChange={(next) => void navigate({ search: (s) => ({ ...s, ...next }), replace: true })}
      />
    );
  },
});
