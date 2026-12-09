export const title = "Learning email";
export const start = "/today";

export default async function drive({ page, step, api, expect }) {
  let link;
  await step("Compose the email the cron would send", async () => {
    const response = await page.request.post("/api/dev/emails/learning", {
      data: { as: "learner", step: "next" },
    });
    expect(response.ok()).toBe(true);
    const email = await response.json();
    expect(email.kind).toMatch(/^learning-(new|due)$/);
    link = email;
    return { kind: email.kind };
  });
  const local = (url) => new URL(url).pathname + new URL(url).search;
  const flip = local(link.learning.url);

  if (link.kind === "learning-due") {
    await step("Grade the card the link opens", async () => {
      await page.goto(flip);
      await page.getByRole("button", { name: "Good" }).click();
      await page.waitForURL(/\/review/);
      return { url: new URL(page.url()).pathname };
    });

    await step("Open the link again: no second grade", async () => {
      await page.goto(flip);
      await expect(page.getByRole("link", { name: "Continue" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Good" })).toHaveCount(0);
      return { graded: true };
    });
  }

  await step("Open Settings while learning emails are on", async () => {
    await page.goto("/settings");
    await expect(page.getByRole("switch", { name: "Learning emails" })).toBeChecked();
    await expect.poll(() => page.evaluate(keptQueries)).toContain('"queryKey":["settings"]');
    return api("/api/settings");
  });

  await step("Turn learning emails off from the email's link", async () => {
    await page.goto(local(link.learning.unsubscribeUrl));
    await page.getByRole("button", { name: "Turn off" }).click();
    await expect(page.getByText("Learning emails are off")).toBeVisible();
    const settings = await api("/api/settings");
    expect(settings.learningEmails).toBe(false);
    return settings;
  });

  await step("Turn them back on in Settings", async () => {
    let answer;
    const answered = new Promise((resolve) => {
      answer = resolve;
    });
    await page.route("**/api/settings", async (route) => {
      if (route.request().method() === "GET") await answered;
      await route.fallback();
    });
    await page.goto("/settings");
    const toggle = page.getByRole("switch", { name: "Learning emails" });
    await expect(page.getByRole("combobox", { name: "Language" })).toBeVisible();
    await expect(toggle).toBeChecked();
    await expect(toggle).toBeDisabled();
    answer();
    await expect(toggle).not.toBeChecked();
    await expect(toggle).toBeEnabled();
    await page.unroute("**/api/settings");
    await toggle.click();
    await expect(page.getByText("A few emails when cards are ready")).toBeVisible();
    await expect.poll(async () => (await api("/api/settings")).learningEmails).toBe(true);
    return api("/api/settings");
  });
}

async function keptQueries() {
  const names = (await indexedDB.databases()).map((d) => d.name);
  if (!names.includes("lymi")) return "";
  return new Promise((resolve) => {
    const open = indexedDB.open("lymi");
    open.onerror = () => resolve("");
    open.onsuccess = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains("cache")) {
        db.close();
        resolve("");
        return;
      }
      const read = db.transaction("cache").objectStore("cache").get("queries");
      read.onerror = () => resolve("");
      read.onsuccess = () => {
        db.close();
        resolve(typeof read.result === "string" ? read.result : JSON.stringify(read.result ?? ""));
      };
    };
  });
}
