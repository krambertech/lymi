import { expect, test } from "vitest";
import { render } from "vitest-browser-react";
import { Formula } from "./notation";

const tex = String.raw;

test("a formula fixed after it failed draws instead of keeping its source", async () => {
  const screen = await render(<Formula tex={tex`\frac{1}{2}`} source={tex`$\frac{1}{2}$`} />);
  await expect.poll(() => screen.container.querySelector(".katex")).not.toBeNull();

  await screen.rerender(<Formula tex={tex`\frac{1}{2`} source={tex`$\frac{1}{2$`} />);
  await expect.element(screen.getByText(tex`$\frac{1}{2$`)).toBeVisible();

  await screen.rerender(<Formula tex={tex`\frac{1}{3}`} source={tex`$\frac{1}{3}$`} />);
  await expect.poll(() => screen.container.querySelector(".katex")).not.toBeNull();
  expect(screen.container.querySelector('[data-notation="source"]')).toBeNull();
});
