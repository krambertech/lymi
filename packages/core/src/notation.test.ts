import { describe, expect, it } from "vitest";
import { notationText, parseFieldNotation } from "./notation";

const text = (value: string) => ({ type: "text", value }) as const;
const math = (tex: string, source: string) => ({ type: "math", tex, source }) as const;
const code = (value: string, source: string) => ({ type: "code", value, source }) as const;

describe("parseFieldNotation", () => {
  it("leaves a field with no notation as one text", () => {
    expect(parseFieldNotation("hea aeg")).toEqual([text("hea aeg")]);
    expect(parseFieldNotation("C:\\Users\\snake_case")).toEqual([text("C:\\Users\\snake_case")]);
    expect(parseFieldNotation("")).toEqual([]);
  });

  it("reads inline math between single dollars or \\( and \\)", () => {
    expect(parseFieldNotation("$E = mc^2$ is energy")).toEqual([
      math("E = mc^2", "$E = mc^2$"),
      text(" is energy"),
    ]);
    expect(parseFieldNotation("area \\(\\pi r^2\\)")).toEqual([
      text("area "),
      math("\\pi r^2", "\\(\\pi r^2\\)"),
    ]);
    expect(parseFieldNotation("$\\ce{H2SO4}$")).toEqual([math("\\ce{H2SO4}", "$\\ce{H2SO4}$")]);
  });

  it("reads inline code between single backticks", () => {
    expect(parseFieldNotation("call `map()` on it")).toEqual([
      text("call "),
      code("map()", "`map()`"),
      text(" on it"),
    ]);
    expect(parseFieldNotation("`a $x$ b`")).toEqual([code("a $x$ b", "`a $x$ b`")]);
    expect(parseFieldNotation("`\\`")).toEqual([code("\\", "`\\`")]);
  });

  it("keeps a backtick typed as an apostrophe as text", () => {
    for (const field of ["м`ясо, п`ять", "об`єкт", "доро`га і моло`ко", "ма\u0301`ясо`я"]) {
      expect(parseFieldNotation(field)).toEqual([text(field)]);
    }
    expect(parseFieldNotation("п`ять `five`")).toEqual([text("п`ять "), code("five", "`five`")]);
    expect(parseFieldNotation("x`y` and `a`b")).toEqual([
      text("x"),
      code("y", "`y`"),
      text(" and "),
      code("a", "`a`"),
      text("b"),
    ]);
  });

  it("follows Pandoc's rule for a single dollar", () => {
    for (const field of [
      "$5 and $10",
      "$HOME and $PATH",
      "$ x$",
      "$x $",
      "costs $5, sells for $7.50",
      "$x$5",
      "R$ 10 or US$5",
      "Symbol: R$, as in R$ 10",
    ]) {
      expect(parseFieldNotation(field)).toEqual([text(field)]);
    }
    expect(parseFieldNotation("$x$, then $y$.")).toEqual([
      math("x", "$x$"),
      text(", then "),
      math("y", "$y$"),
      text("."),
    ]);
    expect(parseFieldNotation("$a $b$")).toEqual([text("$a "), math("b", "$b$")]);
    expect(parseFieldNotation("It costs $5 and the area is $x^2$.")).toEqual([
      text("It costs $5 and the area is "),
      math("x^2", "$x^2$"),
      text("."),
    ]);
    expect(parseFieldNotation("$20,000 and $30,000 for $x$")).toEqual([
      text("$20,000 and $30,000 for "),
      math("x", "$x$"),
    ]);
  });

  it("lets the next dollar open a span after one fails on a digit", () => {
    expect(parseFieldNotation("$x$5 and $y$")).toEqual([text("$x$5 and "), math("y", "$y$")]);
  });

  it("keeps \\$ and \\` as a literal dollar and backtick", () => {
    expect(parseFieldNotation("\\$5 and \\$10")).toEqual([text("$5 and $10")]);
    expect(parseFieldNotation("\\$x\\$")).toEqual([text("$x$")]);
    expect(parseFieldNotation("\\`map\\`")).toEqual([text("`map`")]);
    expect(parseFieldNotation("$a\\$b$")).toEqual([math("a\\$b", "$a\\$b$")]);
  });

  it("keeps display math and longer backtick runs as text", () => {
    for (const field of ["$$x^2$$", "``map()``", "```js```", "a ``b`` c"]) {
      expect(parseFieldNotation(field)).toEqual([text(field)]);
    }
  });

  it("keeps malformed notation as the text that was typed", () => {
    for (const field of ["$x", "x$", "\\(x", "x\\)", "`map", "$$", "``", "$ $", "\\( \\)", "` `"]) {
      expect(parseFieldNotation(field)).toEqual([text(field)]);
    }
    expect(parseFieldNotation("`a`` b")).toEqual([text("`a`` b")]);
  });
});

describe("notationText", () => {
  it("says a field's formulas and code without their delimiters", () => {
    expect(notationText("Answer: $V = IR$ and `map()`")).toBe("Answer: V = IR and map()");
    expect(notationText("$5 and $10")).toBe("$5 and $10");
    expect(notationText("a \\$ sign")).toBe("a $ sign");
  });
});
