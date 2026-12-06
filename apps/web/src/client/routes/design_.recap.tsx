import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { RecapPrototype } from "../recap/recap-prototype";

const Search = z.object({ year: z.coerce.number().int().min(2020).max(2100).optional() });

export const Route = createFileRoute("/design_/recap")({
  validateSearch: Search,
  beforeLoad: () => {
    if (!import.meta.env.DEV) throw redirect({ to: "/" });
  },
  component: function DesignRecap() {
    const { year } = Route.useSearch();
    return <RecapPrototype year={year ?? new Date().getFullYear()} />;
  },
});
