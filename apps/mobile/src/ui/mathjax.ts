import { liteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "mathjax-full/js/handlers/html.js";
import { TeX } from "mathjax-full/js/input/tex.js";
import "mathjax-full/js/input/tex/ams/AmsConfiguration.js";
import "mathjax-full/js/input/tex/base/BaseConfiguration.js";
import "mathjax-full/js/input/tex/mhchem/MhchemConfiguration.js";
import { mathjax } from "mathjax-full/js/mathjax.js";
import { SVG } from "mathjax-full/js/output/svg.js";

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const document = mathjax.document("", {
  InputJax: new TeX({ packages: ["base", "ams", "mhchem"], maxMacros: 200, maxBuffer: 5 * 1024 }),
  OutputJax: new SVG({ fontCache: "none" }),
});

export type Drawn =
  | { ok: true; xml: string; width: number; height: number; shift: number }
  | { ok: false };

const drawn = new Map<string, Drawn>();

function ex(value: unknown): number {
  return Number.parseFloat(String(value ?? "0")) || 0;
}

export function drawTex(tex: string, display: boolean): Drawn {
  const key = `${display ? "D" : "I"}${tex}`;
  const known = drawn.get(key);
  if (known) return known;
  let result: Drawn;
  try {
    const node = document.convert(tex, { display });
    const svg = adaptor.firstChild(node) as never;
    const xml = adaptor.outerHTML(svg);
    const style = String(adaptor.getAttribute(svg, "style") ?? "");
    result =
      xml.includes("data-mjx-error") || xml.includes("<merror")
        ? { ok: false }
        : {
            ok: true,
            xml,
            width: ex(adaptor.getAttribute(svg, "width")),
            height: ex(adaptor.getAttribute(svg, "height")),
            shift: ex(/vertical-align:\s*(-?[\d.]+)ex/.exec(style)?.[1]),
          };
  } catch {
    result = { ok: false };
  }
  drawn.set(key, result);
  return result;
}
