import { useEffect, useRef } from "react";

// Blur once at a small size. Only the positions of the soft colour fields
// change during playback, even when the artwork is a large remote image.
function makeField(image) {
  const source = document.createElement("canvas");
  source.width = source.height = 96;
  const ctx = source.getContext("2d");
  ctx.fillStyle = "#18202c";
  ctx.fillRect(0, 0, 96, 96);
  ctx.drawImage(image, 0, 0, 96, 96);
  const field = document.createElement("div");
  field.className = "coverField";
  for (let i = 0; i < 3; i++) {
    const tile = document.createElement("canvas");
    tile.width = tile.height = 64;
    const brush = tile.getContext("2d");
    brush.filter = "blur(8px) saturate(165%)";
    brush.drawImage(source, -16, -16);
    if (i) {
      const fade = brush.createRadialGradient(32, 32, 4, 32, 32, 32);
      fade.addColorStop(0, "#fff");
      fade.addColorStop(1, "transparent");
      brush.filter = "none";
      brush.globalCompositeOperation = "destination-in";
      brush.fillStyle = fade;
      brush.fillRect(0, 0, 64, 64);
    }
    field.append(tile);
  }
  return field;
}

export function CoverFlow({ url, className }) {
  const host = useRef(null);
  useEffect(() => {
    const root = host.current;
    let active = true;
    const image = new Image();
    function replace(field) {
      if (!active) return;
      const old = root.lastElementChild;
      // Keep the previous colour field moving throughout the crossfade.
      while (root.firstElementChild !== old) root.firstElementChild.remove();
      root.append(field);
      if (!old || matchMedia("(prefers-reduced-motion: reduce)").matches) {
        old?.remove();
        return;
      }
      const fade = field.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 1150, easing: "ease-in-out",
      });
      fade.onfinish = () => old.remove();
    }
    if (url) {
      image.src = url;
      image.decode().then(() => {
        if (active) replace(makeField(image));
      }).catch(() => replace(document.createElement("div")));
    } else replace(document.createElement("div"));
    return () => { active = false; };
  }, [url]);
  return <div ref={host} aria-hidden="true" className={className} />;
}
