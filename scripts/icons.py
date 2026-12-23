"""scripts/icons.py - Draw the extension icons (icons/icon{16,32,48,128}.png) from the SVG below, with Playwright."""
import asyncio
import sys
from pathlib import Path

from playwright.async_api import async_playwright

SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
<rect x="4" y="4" width="120" height="120" rx="28" fill="#7c5cff"/>
<circle cx="64" cy="64" r="38" fill="none" stroke="#ffffff" stroke-width="9"/>
<path d="M64 34 L76 64 L64 94 L52 64 Z" fill="#ffffff"/>
<path d="M64 64 L76 64 L64 94 L52 64 Z" fill="#cfc4ff"/>
</svg>"""


async def main(out: Path) -> None:
    out.mkdir(exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        for size in (16, 32, 48, 128):
            page = await browser.new_page(viewport={"width": size, "height": size})
            await page.set_content(f"<html><body style='margin:0;background:transparent'>"
                                   f"<div style='width:{size}px;height:{size}px'>{SVG}</div></body></html>")
            await page.locator("svg").evaluate(f"s => {{ s.setAttribute('width', {size}); s.setAttribute('height', {size}); }}")
            await page.locator("svg").screenshot(path=str(out / f"icon{size}.png"), omit_background=True)
        await browser.close()


if __name__ == "__main__":
    asyncio.run(main(Path(sys.argv[1] if len(sys.argv) > 1 else "icons")))
