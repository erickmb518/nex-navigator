"""scripts/icons.py - Draw the extension icon in the nexNation product-icon style, with Playwright.

The nexNation product icons (@nexnation/ui/icons) are Lucide glyphs painted with a brush: thick strokes in the
product color, rough edges, a translucent halo, darker and lighter streaks, transparent background and no tile. This
draws the Lucide ``compass`` the same way, in the nexStudio color (the extension is part of nexStudio), and writes
icons/icon.svg plus icons/icon{16,32,48,128}.png. The small sizes (16, 32) use a cleaner, bolder version, because the
brush texture turns to noise below 48px.
"""
import asyncio
import math
import sys
from pathlib import Path

from playwright.async_api import async_playwright

# nexStudio palette, as in @nexnation/ui/icons/nexstudio.svg.
MAIN, DARK, LIGHT = "#fdd556", "#fbc737", "#fee06e"
C, R = 264, 192  # circle centre and radius (528 viewBox, Lucide 24 x 22)
NEEDLE = [(357, 171), (311, 311), (171, 357), (217, 217)]  # Lucide compass polygon x 22


def arc(r: float, start: float, sweep: float) -> str:
    """Open circular path from `start` degrees through `sweep` degrees (a brush stroke that overlaps itself)."""
    a0, a1 = math.radians(start), math.radians(start + sweep)
    mid = math.radians(start + sweep / 2)
    x0, y0 = C + r * math.cos(a0), C + r * math.sin(a0)
    xm, ym = C + r * math.cos(mid), C + r * math.sin(mid)
    x1, y1 = C + r * math.cos(a1), C + r * math.sin(a1)
    return f"M{x0:.1f},{y0:.1f} A{r},{r} 0 0 1 {xm:.1f},{ym:.1f} A{r},{r} 0 0 1 {x1:.1f},{y1:.1f}"


def polygon(points, shrink: float = 0.0) -> str:
    """Closed path of the needle; `shrink` pulls the points to the centre (negative pushes them out)."""
    pts = [(C + (x - C) * (1 - shrink), C + (y - C) * (1 - shrink)) for x, y in points]
    return "M" + " L".join(f"{x:.1f},{y:.1f}" for x, y in pts) + " Z"


def brush_svg() -> str:
    ring = arc(R, -118, 372)
    needle = polygon(NEEDLE)
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 528 528" width="176" height="176" role="img" aria-label="nex-navigator">
<defs>
  <filter id="rough" x="-10%" y="-10%" width="120%" height="120%">
    <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="3" seed="7" result="n"/>
    <feDisplacementMap in="SourceGraphic" in2="n" scale="9" xChannelSelector="R" yChannelSelector="G"/>
  </filter>
  <filter id="rougher" x="-10%" y="-10%" width="120%" height="120%">
    <feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="2" seed="3" result="n"/>
    <feDisplacementMap in="SourceGraphic" in2="n" scale="12" xChannelSelector="R" yChannelSelector="G"/>
  </filter>
</defs>
<g fill="none" stroke-linecap="round" stroke-linejoin="round">
  <g stroke="{MAIN}" stroke-opacity=".35" filter="url(#rougher)">
    <path d="{ring}" stroke-width="46"/>
    <path d="{needle}" stroke-width="40"/>
  </g>
  <g stroke="{MAIN}" stroke-opacity=".6" filter="url(#rough)">
    <path d="{arc(R + 3, -100, 250)}" stroke-width="38"/>
  </g>
  <g stroke="{MAIN}" filter="url(#rough)">
    <path d="{ring}" stroke-width="32"/>
    <path d="{needle}" stroke-width="28"/>
  </g>
  <g stroke="{DARK}" filter="url(#rough)">
    <path d="{arc(R - 8, -60, 150)}" stroke-width="6" stroke-dasharray="70 22 30 40"/>
    <path d="{arc(R + 9, 120, 140)}" stroke-width="5" stroke-dasharray="50 30 90 20"/>
    <path d="{needle}" stroke-width="5" stroke-dasharray="40 60 25 80" stroke-dashoffset="30"/>
  </g>
  <g stroke="{LIGHT}" filter="url(#rough)">
    <path d="{arc(R + 4, -150, 120)}" stroke-width="7" stroke-dasharray="90 26 40 30"/>
    <path d="{arc(R - 6, 60, 90)}" stroke-width="7" stroke-dasharray="60 20 30 50"/>
    <path d="{needle}" stroke-width="6" stroke-dasharray="55 45 30 70"/>
  </g>
</g>
</svg>"""


def small_svg() -> str:
    """16 and 32 px: the same glyph, solid and bolder, so it stays a compass in the toolbar."""
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 528 528">
<g fill="none" stroke="{MAIN}" stroke-linecap="round" stroke-linejoin="round">
  <circle cx="{C}" cy="{C}" r="{R + 20}" stroke-width="64"/>
  <path d="{polygon(NEEDLE, -0.06)}" stroke-width="44" fill="{MAIN}"/>
</g>
</svg>"""


async def main(out: Path) -> None:
    out.mkdir(exist_ok=True)
    (out / "icon.svg").write_text(brush_svg() + "\n", encoding="utf-8")
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        for size in (16, 32, 48, 128):
            svg = small_svg() if size <= 32 else brush_svg()
            page = await browser.new_page(viewport={"width": size, "height": size})
            await page.set_content(f"<html><body style='margin:0;background:transparent'>"
                                   f"<div style='width:{size}px;height:{size}px'>{svg}</div></body></html>")
            await page.locator("svg").evaluate(f"s => {{ s.setAttribute('width', {size}); s.setAttribute('height', {size}); }}")
            await page.locator("svg").screenshot(path=str(out / f"icon{size}.png"), omit_background=True)
        await browser.close()


if __name__ == "__main__":
    asyncio.run(main(Path(sys.argv[1] if len(sys.argv) > 1 else "icons")))
