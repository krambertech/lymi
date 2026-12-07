import type { Break, BreakInput } from "@lymi/core";
import { request } from "./request";

export const breakApi = {
  planBreak: (body: BreakInput) =>
    request<Break>("/api/break", { method: "PUT", body: JSON.stringify(body) }),
  endBreak: () => request<{ ok: true }>("/api/break", { method: "DELETE" }),
};
