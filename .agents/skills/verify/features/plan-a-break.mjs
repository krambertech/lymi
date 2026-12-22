export const title = "Plan a break";
export const persona = "streak";
export const start = "/today";

export default async function drive({ page, step, api, expect }) {
  const dialog = page.getByRole("dialog");
  const days = dialog.getByRole("button", { name: /: not yet$/ });

  await step("Open the streak and choose Plan a break", async () => {
    await page
      .getByRole("button", { name: /^Streak: \d+ days in a row\. / })
      .first()
      .click();
    await dialog.getByRole("button", { name: /^Plan a break/ }).click();
    await expect(dialog.getByText("Choose the first day you’ll be away.")).toBeVisible();
    return { breaks: (await api("/api/stats/streak")).breaks };
  });

  await step("Choose tomorrow and the fifth day as the first and last days", async () => {
    await days.first().click();
    await expect(dialog.getByText(/^Now the last day/)).toBeVisible();
    const stillOpen = await days.count();
    const fifthDay = days.nth(Math.min(3, stillOpen - 1));
    await fifthDay.click();
    await expect(dialog.getByRole("button", { name: /: on a break$/, pressed: true })).toHaveCount(
      2,
    );
    return { pressed: await dialog.getByRole("button", { pressed: true }).allInnerTexts() };
  });

  await step("Plan break saves it and the streak names the dates", async () => {
    await dialog.getByRole("button", { name: "Plan break" }).click();
    await expect(dialog.getByText(/^Break, /)).toBeVisible();
    const { breaks } = await api("/api/stats/streak");
    expect(breaks).toHaveLength(1);
    return { breaks };
  });

  await step("Cancel removes the planned break", async () => {
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog.getByRole("button", { name: /^Plan a break/ })).toBeVisible();
    await expect.poll(async () => (await api("/api/stats/streak")).breaks).toHaveLength(0);
    return { breaks: (await api("/api/stats/streak")).breaks };
  });
}
