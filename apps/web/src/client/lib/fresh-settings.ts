import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { settingsQuery } from "./queries";

export function useFreshSettings() {
  const [openedAt] = useState(Date.now);
  const settings = useQuery({ ...settingsQuery, refetchOnMount: "always" });
  const fresh = settings.isSuccess && settings.dataUpdatedAt >= openedAt;
  const unreachable = !fresh && (settings.isError || settings.fetchStatus === "paused");
  return { settings, fresh, unreachable };
}
