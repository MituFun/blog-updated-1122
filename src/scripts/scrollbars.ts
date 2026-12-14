import { OverlayScrollbars, type Options } from "overlayscrollbars";
import "overlayscrollbars/styles/overlayscrollbars.css";
import "../styles/scrollbar.css";

const scrollbars = {
	theme: "os-theme-paper",
	visibility: "auto",
	autoHide: "never",
	dragScroll: true,
	clickScroll: "instant",
} satisfies Partial<Options["scrollbars"]>;

OverlayScrollbars({
	target: document.body,
	elements: { viewport: document.body },
}, { scrollbars });

const horizontalAreas = ".custom-md pre, .custom-md table, .expressive-code pre";
const localAreas = `#toc-inner-wrapper, .reading-aside, .search-content, ${horizontalAreas}`;
const instances = new Map<HTMLElement, {
	scrollbar: ReturnType<typeof OverlayScrollbars>;
	ownsTabIndex: boolean;
	frame?: { wrapper: HTMLElement; content: HTMLElement };
}>();

function mountLocalScrollbars() {
	for (const area of document.querySelectorAll<HTMLElement>(localAreas)) {
		if (instances.has(area)) continue;
		const ownsTabIndex = !area.hasAttribute("tabindex");
		const horizontal = area.matches(horizontalAreas);
		let frame: { wrapper: HTMLElement; content: HTMLElement } | undefined;
		if (horizontal) {
			// Keep the scrollbar outside Expressive Code's style reset.
			const content = area.closest<HTMLElement>(".expressive-code") ?? area;
			const wrapper = document.createElement("div");
			wrapper.className = "scroll-area-frame";
			content.before(wrapper);
			wrapper.append(content);
			frame = { wrapper, content };
		}
		const scrollbar = OverlayScrollbars(
			{ target: area, elements: { viewport: area }, scrollbars: { slot: frame?.wrapper ?? area } },
			{ overflow: { x: horizontal ? "scroll" : "hidden", y: horizontal ? "hidden" : "scroll" }, scrollbars },
		);
		area.setAttribute("data-site-scroll-area", "");
		if (ownsTabIndex) {
			const updateFocus = () => {
				const { hasOverflow } = scrollbar.state();
				if (horizontal ? hasOverflow.x : hasOverflow.y) area.tabIndex = 0;
				else area.removeAttribute("tabindex");
			};
			scrollbar.on("updated", updateFocus);
			updateFocus();
		}
		instances.set(area, { scrollbar, ownsTabIndex, frame });
	}
}

function unmountLocalScrollbars() {
	for (const [area, { scrollbar, ownsTabIndex, frame }] of instances) {
		if (!area.closest("#reading-view")) continue;
		scrollbar.destroy();
		area.removeAttribute("data-site-scroll-area");
		if (ownsTabIndex) area.removeAttribute("tabindex");
		if (frame) frame.wrapper.replaceWith(frame.content);
		instances.delete(area);
	}
}

mountLocalScrollbars();
document.addEventListener("astro:before-swap", unmountLocalScrollbars);
document.addEventListener("astro:page-load", mountLocalScrollbars);
