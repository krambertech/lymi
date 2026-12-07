import { createFileRoute, redirect } from "@tanstack/react-router";
import { RecallLevelPrototype } from "../recall-level/recall-level-prototype";

export const Route = createFileRoute("/design_/recall-level")({
  beforeLoad: () => {
    if (!import.meta.env.DEV) throw redirect({ to: "/" });
  },
  component: RecallLevelPrototype,
});
