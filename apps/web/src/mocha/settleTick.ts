import { readMochaLook } from "./mochaLook";

const TICK_MS = 200;
const PLATE = 22;
const TICK_PATH = "M20 6 9 17l-5-5";
const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * One green tick drawn over the settle mark. Settling moves or unmounts the row at once, so the
 * confirm lives on the body at the mark's last position and removes itself.
 */
export function playSettleTick(source: Element): void {
  if (readMochaLook() !== "mocha") return;
  const doc = source.ownerDocument;
  if (doc.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches !== false) return;
  const mark = (source.querySelector("svg") ?? source).getBoundingClientRect();
  if (mark.width === 0) return;

  const plate = doc.createElement("span");
  plate.setAttribute("aria-hidden", "true");
  plate.dataset.mochaSettleTick = "";
  plate.style.left = `${mark.left + mark.width / 2 - PLATE / 2}px`;
  plate.style.top = `${mark.top + mark.height / 2 - PLATE / 2}px`;
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  const path = doc.createElementNS(SVG_NS, "path");
  path.setAttribute("d", TICK_PATH);
  path.setAttribute("pathLength", "1");
  svg.append(path);
  plate.append(svg);
  doc.body.append(plate);

  const easing = "cubic-bezier(.23,1,.32,1)";
  path.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], {
    duration: TICK_MS,
    easing,
    fill: "both",
  });
  const life = plate.animate(
    [
      { opacity: 1, transform: "scale(0.7)", easing },
      { opacity: 1, transform: "scale(1.15)", offset: 0.7 },
      { opacity: 0, transform: "scale(1)" },
    ],
    { duration: TICK_MS + 80 },
  );
  life.onfinish = life.oncancel = () => plate.remove();
}
