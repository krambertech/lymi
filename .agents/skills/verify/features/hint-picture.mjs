export const title = "Hint picture";
export const start = "/library";

const term = "il faro";
const scene = { name: "Picture", exact: true };

async function scenePng(page, sky) {
  const url = await page.evaluate((fill) => {
    const canvas = document.createElement("canvas");
    canvas.width = 400;
    canvas.height = 300;
    const g = canvas.getContext("2d");
    g.fillStyle = fill;
    g.fillRect(0, 0, 400, 300);
    g.fillStyle = "#6fae52";
    g.fillRect(0, 230, 400, 70);
    g.fillStyle = "#f3e1c4";
    g.fillRect(170, 80, 60, 150);
    g.fillStyle = "#c4553b";
    g.fillRect(160, 60, 80, 24);
    g.fillStyle = "#ffd25a";
    g.beginPath();
    g.arc(320, 70, 30, 0, Math.PI * 2);
    g.fill();
    return canvas.toDataURL("image/png");
  }, sky);
  return Buffer.from(url.split(",")[1], "base64");
}

export default async function drive({ page, step, api, expect }) {
  const deck = (await api("/api/decks")).find((d) => d.name === "Lezione 12");
  const dialog = page.getByRole("dialog", { name: "Add a card" });
  let added;

  await step(
    "Add a card whose hint is only a picture, from Add a picture in the hint's box",
    async () => {
      await page.goto(`/library/${deck.id}`);
      await page.getByRole("main").getByRole("button", { name: "Add", exact: true }).click();
      await page.getByRole("menuitem", { name: /^New card/ }).click();
      await dialog.getByRole("textbox", { name: "Term", exact: true }).fill(term);
      await dialog.getByRole("textbox", { name: "Meaning", exact: true }).fill("the lighthouse");
      await dialog.getByRole("button", { name: "Hint", exact: true }).click();
      const chooser = page.waitForEvent("filechooser");
      await dialog.getByRole("button", { name: /^Add.* a picture$/ }).click();
      await (
        await chooser
      ).setFiles({
        name: "faro.png",
        mimeType: "image/png",
        buffer: await scenePng(page, "#bfe3f2"),
      });
      await expect(dialog.getByRole("textbox", { name: "Picture description" })).toHaveCount(0);
      await expect(dialog.getByRole("button", { name: "Clear the hint picture" })).toBeVisible();
    },
  );

  await step("Add it: the card keeps the scene as its hint picture, not its picture", async () => {
    await dialog.getByRole("button", { name: "Add to Lezione 12", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("region", { name: "Notifications" })).toContainText(
      `Added “${term}”`,
    );
    const { cards } = await api(`/api/cards?term=${encodeURIComponent(term)}`);
    expect(cards).toHaveLength(1);
    added = await api(`/api/cards/${cards[0].id}`);
    expect(added.image).toBeNull();
    expect(added.hint).toBeNull();
    expect(added.hintImage).toMatchObject({ description: null });
    return { card: { id: added.id, image: added.image, hintImage: added.hintImage } };
  });

  await step("The card page shows the scene under Hint", async () => {
    await page.goto(`/library/${deck.id}?card=${added.id}`);
    await expect(page.getByRole("img", scene)).toBeVisible();
    const history = await api(`/api/cards/${added.id}/history`);
    return { history };
  });

  let other;
  await step("Set a hint picture on a due card of another deck through the API", async () => {
    const due = (await api("/api/decks")).find((d) => d.id !== deck.id && d.due > 0);
    const queue = await api(`/api/review/queue?deck=${due.id}`);
    const asked = queue.items.find((item) => item.mode.cue !== "image");
    other = {
      ...asked.card,
      cue: asked.mode.cue === "term" ? asked.card.term : asked.card.meaning,
    };
    const response = await page.request.put(`/api/cards/${other.id}/hint-image`, {
      multipart: {
        file: { name: "scene.png", mimeType: "image/png", buffer: await scenePng(page, "#f2d1bf") },
        version: other.imageVersion ?? "",
        description: "A second scene",
      },
    });
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body.hintImage).toMatchObject({ description: "A second scene" });
    expect(body.image).toEqual(other.image ?? null);
    return { request: `PUT /api/cards/${other.id}/hint-image`, status: 200, card: body };
  });

  const card = page.getByLabel(/ card for /);
  const reveal = () =>
    page.getByRole("button", { name: "Reveal the card" }).click({ position: { x: 24, y: 24 } });
  const reach = async (wanted) => {
    for (let i = 0; i < 25; i++) {
      await expect(card).toBeVisible();
      if ((await card.getAttribute("aria-label"))?.endsWith(` card for ${wanted}`)) return;
      await reveal();
      await page.getByRole("button", { name: /^Good/ }).click();
    }
    await expect(card).toHaveAttribute("aria-label", new RegExp(` card for ${wanted}$`));
  };

  await step("In review the scene waits behind the same Peek at your hint", async () => {
    await page.goto(`/review?deck=${deck.id}`);
    await reach(term);
    const peek = page.getByRole("button", { name: "Peek at your hint" });
    await expect(peek).toBeVisible();
    await expect(page.getByRole("img", scene)).toHaveCount(0);
    await peek.click();
    await expect(page.getByRole("img", scene)).toBeVisible();
  });

  await step("Revealed with Space after the peek, the scene stays and Easy is locked", async () => {
    await page.keyboard.press("Space");
    await expect(page.getByRole("img", scene)).toBeVisible();
    await expect(page.getByRole("button", { name: /^Easy.*locked/ })).toBeVisible();
  });

  await step("Revealed without a peek, a card's scene arrives with the answer", async () => {
    await page.goto(`/review?deck=${other.deckId}`);
    await reach(other.cue);
    await expect(page.getByRole("img", { name: "A second scene" })).toHaveCount(0);
    await reveal();
    await expect(page.getByRole("img", { name: "A second scene" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Show hint/ })).toHaveCount(0);
  });

  await step(
    "Edit hint in review shows the scene, and replacing it lands on the card",
    async () => {
      await page.getByRole("button", { name: "Card options" }).press("Enter");
      await page.getByRole("menuitem", { name: "Edit hint" }).click();
      const editor = page
        .locator("form")
        .filter({ has: page.getByRole("textbox", { name: "Hint" }) });
      await expect(editor.getByRole("button", { name: "Archive the hint picture" })).toBeVisible();
      const chooser = page.waitForEvent("filechooser");
      await editor.getByRole("button", { name: "Replace the hint picture" }).click();
      await (
        await chooser
      ).setFiles({
        name: "third.png",
        mimeType: "image/png",
        buffer: await scenePng(page, "#d9c7ee"),
      });
      await editor.getByRole("button", { name: "Save" }).click();
      await expect(page.getByText("Hint saved")).toBeVisible();
      await expect(page.getByRole("img", { name: "A second scene" })).toHaveCount(0);
      const { hintImage } = await api(`/api/cards/${other.id}`);
      expect(hintImage).toMatchObject({ description: null });
      return { id: other.id, hintImage };
    },
  );
}
