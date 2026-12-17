import { homeTransitionDurationMs } from "../config";
import { pathsEqual, url } from "../utils/url-utils";

interface Pair {
	from: HTMLElement;
	to: HTMLElement;
	text: boolean;
}

interface Movement {
	element: HTMLElement;
	x: number;
	y: number;
	centerY: number;
	height: number;
	scaleX: number;
	scaleY: number;
	text: boolean;
}

const ease = (fraction: number) => fraction * fraction * (3 - 2 * fraction);
const mastheadDockTolerance = 4;
const landingSettleFraction = 0.12;
const dockingDistance = (landing: HTMLElement) =>
	Math.ceil(Math.max(150, Math.min(360, landing.offsetHeight * 0.42)));

function setScrollPadding(header: HTMLElement) {
	const height = header.offsetHeight;
	document.documentElement.style.setProperty("--page-masthead-height", `${height}px`);
	return height;
}

function mountMasthead() {
	const landing = document.querySelector<HTMLElement>(".landing-home");
	const masthead = document.querySelector<HTMLElement>(".masthead-home");
	const title = landing?.querySelector<HTMLElement>(".landing-title");
	const landingNav = landing?.querySelector<HTMLElement>(".site-nav-landing");
	const siteName = masthead?.querySelector<HTMLElement>(".site-name");
	const landingSearchSlot = landingNav?.querySelector<HTMLElement>(".nav-search-slot");
	const mastheadSearchSlot = masthead?.querySelector<HTMLElement>(".nav-search-slot");
	const searchIsland = landingSearchSlot?.querySelector("astro-island");
	if (!landing || !masthead || !title || !landingNav || !siteName ||
		!landingSearchSlot || !mastheadSearchSlot || !searchIsland) return;

	// Keep the moving controls in a fixed coordinate space. Native scrolling can
	// run on the compositor ahead of JavaScript, so cancelling scrollY in each
	// text transform produces a visible jump during fast gestures.
	const identity = landing.querySelector<HTMLElement>(".landing-identity");
	if (!identity) return;
	const identitySlot = document.createElement("div");
	identitySlot.className = "landing-identity-slot";
	identity.before(identitySlot);
	identitySlot.append(identity);

	const heroProfileSlot = landing.querySelector<HTMLElement>(".landing-profile-slot");
	let readingView = document.querySelector<HTMLElement>("#reading-view");
	let readingProfileSlot = readingView?.querySelector<HTMLElement>(".reading-profile-slot");
	const profile = heroProfileSlot?.querySelector<HTMLElement>(".blog-profile");

	const pairs: Pair[] = [];
	const match = (selector: string, text = false) => {
		const targets = masthead.querySelectorAll<HTMLElement>(selector);
		landing.querySelectorAll<HTMLElement>(selector).forEach((from, index) => {
			const to = targets[index];
			if (to) pairs.push({ from, to, text });
		});
	};
	match(".site-title-part", true);
	match("nav a");
	match(".nav-search-slot");

	let movements: Movement[] = [];
	let scrollDistance = 0;
	let searchX = 0;
	let searchTravel = 0;
	let viewportCenter = 0;
	let titleAnchor: Movement | undefined;
	let navigationAnchor: Movement | undefined;
	let mastheadHeight = 0;
	let docked: boolean | undefined;
	let needsMeasure = true;
	let frame = 0;
	let lastScrollY = -1;
	let lastFraction = -1;
	const narrow = window.matchMedia("(max-width: 720px)");

	const measure = () => {
		const scrollY = Math.max(0, window.scrollY);
		identity.classList.remove("landing-identity-fixed");
		identity.style.removeProperty("width");
		identity.style.removeProperty("top");
		identity.style.removeProperty("left");
		identitySlot.style.removeProperty("height");
		viewportCenter = document.documentElement.clientWidth / 2;
		scrollDistance = dockingDistance(landing);
		const searchRect = searchIsland.querySelector(".site-search")?.getBoundingClientRect();
		if (searchRect?.width && searchRect.height) {
			for (const slot of [landingSearchSlot, mastheadSearchSlot]) {
				slot.style.setProperty("--search-slot-width", `${searchRect.width}px`);
				slot.style.setProperty("--search-slot-height", `${searchRect.height}px`);
			}
		}
		mastheadHeight = setScrollPadding(masthead);

		for (const { from } of pairs) from.style.removeProperty("transform");

		const linkText = document.createRange();
		const centerOfLinkText = (link: HTMLAnchorElement) => {
			linkText.selectNodeContents(link);
			const rect = linkText.getBoundingClientRect();
			return rect.left + rect.width / 2;
		};
		movements = pairs.map(({ from, to, text }) => {
			const origin = from.getBoundingClientRect();
			const destination = to.getBoundingClientRect();
			const centerX = origin.left + origin.width / 2;
			// Landing links have wider hit areas than the links in the docked nav.
			const x = from instanceof HTMLAnchorElement && to instanceof HTMLAnchorElement
				? centerOfLinkText(to) - centerOfLinkText(from)
				: destination.left + destination.width / 2 - centerX;
			const y = destination.top + destination.height / 2 -
				(origin.top + origin.height / 2 + scrollY);
			if (from === landingSearchSlot) {
				searchX = centerX;
				searchTravel = x;
			}
			return {
				element: from,
				x,
				y,
				centerY: origin.top + origin.height / 2 + scrollY,
				height: origin.height,
				scaleX: text && origin.width ? destination.width / origin.width : 1,
				scaleY: text
					? parseFloat(getComputedStyle(to).fontSize) / parseFloat(getComputedStyle(from).fontSize)
					: 1,
				text,
			};
		});
		titleAnchor = movements.find(({ text }) => text);
		navigationAnchor = movements.find(({ text }) => !text);
		const rect = identity.getBoundingClientRect();
		identitySlot.style.height = `${rect.height}px`;
		identity.style.width = `${rect.width}px`;
		identity.style.left = `${rect.left}px`;
		identity.style.top = `${rect.top + scrollY}px`;
		identity.classList.add("landing-identity-fixed");
	};

	const setDocked = (next: boolean) => {
		if (next === docked) return;

		const active = document.activeElement;
		const focusedPair = pairs.find(({ from, to }) => (next ? from : to) === active);
		const searchHadFocus = active instanceof HTMLElement && searchIsland.contains(active);
		const profileHadFocus = active instanceof HTMLElement && profile?.contains(active);
		const searchSlot = next ? mastheadSearchSlot : landingSearchSlot;

		docked = next;
		landing.toggleAttribute("data-masthead-docked", next);
		masthead.toggleAttribute("data-docked", next);
		masthead.inert = !next;
		landingNav.inert = next;
		if (searchIsland.parentElement !== searchSlot) searchSlot.append(searchIsland);
		mastheadHeight = setScrollPadding(masthead);
		moveProfile();

		if (searchHadFocus || profileHadFocus) {
			active.focus({ preventScroll: true });
		} else if (focusedPair) {
			(next ? focusedPair.to : focusedPair.from).focus({ preventScroll: true });
		} else if (!next && active === siteName) {
			title.focus({ preventScroll: true });
		}
	};

	function moveProfile() {
		const slot = docked ? readingProfileSlot ?? heroProfileSlot : heroProfileSlot;
		if (profile && slot && profile.parentElement !== slot) slot.append(profile);
	}

	const render = () => {
		const scrollY = Math.max(0, window.scrollY);
		const remeasure = needsMeasure;
		if (remeasure) {
			needsMeasure = false;
			measure();
		}

		// Small up/down movements at the docking line should not move the controls between slots.
		const scrollFraction = readingView?.dataset.page === "error" ||
			(docked && scrollY >= scrollDistance - mastheadDockTolerance)
			? 1
			: Math.min(1, scrollY / scrollDistance);
		// Match the normal curve at the start of the settle and slow to a stop
		// at the landing position, even when scrollY is rounded to whole pixels.
		const settle = scrollFraction / landingSettleFraction;
		const fraction = settle < 1 ? scrollFraction * settle * (2 - settle) : scrollFraction;
		if (!remeasure && fraction === lastFraction &&
			(scrollY === lastScrollY || fraction === 0 || fraction === 1)) return;
		lastScrollY = scrollY;
		lastFraction = fraction;
		let profileOffset: { x: number; y: number } | undefined;
		if (profile && heroProfileSlot && readingProfileSlot && fraction > 0 && fraction < 1 && !narrow.matches) {
			const hero = heroProfileSlot.getBoundingClientRect();
			const sidebar = readingProfileSlot.getBoundingClientRect();
			const progress = ease(fraction);
			// The profile starts in a fixed slot. Project the scrolling sidebar
			// back to its docking position so the destination doesn't drift.
			const sidebarDockTop = sidebar.top + scrollY - scrollDistance;
			profileOffset = {
				x: (sidebar.left - (hero.left + (hero.width - profile.offsetWidth) / 2)) * progress,
				y: (sidebarDockTop - hero.top) * progress,
			};
		}

		const slide = ease(Math.max(0, Math.min(1, (fraction - 0.12) / 0.63)));
		const lift = 1 - (1 - fraction) ** 3;
		const settleRows = ease(Math.max(0, (fraction - 0.75) / 0.25));
		const titleShape = ease(Math.min(1, fraction / 0.52));
		const titleRise = 1 - (1 - fraction) ** 2.5;
		const joinTitle = ease(Math.max(0, (fraction - 0.52) / 0.48));
		masthead.style.setProperty("--masthead-paper", String(ease(Math.min(1, fraction / 0.65))));
		landing.style.setProperty("--landing-support-opacity", String((1 - fraction) ** 3));
		landing.style.setProperty("--landing-rule-fade", `${lift * 100}%`);
		if (narrow.matches) {
			landing.style.setProperty("--landing-hero-opacity", String(1 - 0.35 * ease(fraction)));
		} else {
			landing.style.setProperty("--landing-unmoving-filter", fraction ? `blur(${7 * ease(fraction)}px)` : "none");
		}
		setDocked(fraction === 1);

		if (profile) {
			if (profileOffset) {
				profile.style.transform = `translate(${profileOffset.x}px, ${profileOffset.y}px)`;
			} else {
				profile.style.removeProperty("transform");
			}
		}

		let controlsBottom = mastheadHeight;
		let titleBottom = 0;
		for (const { element, x, y, centerY, height, scaleX, scaleY, text } of movements) {
			if (fraction === 0 || docked) {
				element.style.removeProperty("transform");
				continue;
			}
			if (text && titleAnchor) {
				const widthScale = 1 + (scaleX - 1) * titleShape;
				const heightScale = 1 + (scaleY - 1) * titleShape;
				const rowOffset = centerY - titleAnchor.centerY;
				// Shrink the original lines before joining the words on one line.
				const rowTravel = rowOffset * (heightScale - 1) * (1 - joinTitle);
				const vertical = titleAnchor.y * titleRise + rowTravel + (y - titleAnchor.y) * joinTitle;
				element.style.transform = `translate3d(${x * titleShape}px, ${vertical}px, 0) scale(${widthScale}, ${heightScale})`;
				titleBottom = Math.max(titleBottom, centerY + vertical + height * heightScale / 2);
			} else if (navigationAnchor) {
				// Keep the navigation rows below the title until the links reach their columns.
				const rise = navigationAnchor.y * lift;
				const firstRowTop = navigationAnchor.centerY + rise - navigationAnchor.height / 2;
				const clearance = Math.max(0, titleBottom + 3 - firstRowTop) * (1 - settleRows);
				const vertical = rise + (y - navigationAnchor.y) * settleRows + clearance;
				element.style.transform = `translate3d(${x * slide}px, ${vertical}px, 0)`;
				controlsBottom = Math.max(controlsBottom, centerY + height / 2 + vertical);
			}
		}

		masthead.style.setProperty("--masthead-extension", `${controlsBottom - mastheadHeight}px`);
		landingSearchSlot.style.setProperty("--search-panel-shift", `${viewportCenter - searchX - searchTravel * slide}px`);
	};

	function renderScroll() {
		frame = 0;
		render();
	}

	function schedule() {
		if (!frame) frame = requestAnimationFrame(renderScroll);
	}

	function invalidate() {
		needsMeasure = true;
		schedule();
	}

	const observer = new ResizeObserver(invalidate);
	for (const element of [landing, identity, title, landingNav, masthead]) observer.observe(element);
	const searchObserver = new MutationObserver(invalidate);
	searchObserver.observe(searchIsland, { childList: true });
	// Scroll events already run before paint. Avoid adding another frame of delay.
	window.addEventListener("scroll", render, { passive: true });
	window.addEventListener("resize", invalidate);
	document.fonts.addEventListener("loadingdone", invalidate);

	document.addEventListener("astro:after-swap", () => {
		readingView = document.querySelector<HTMLElement>("#reading-view");
		readingProfileSlot = readingView?.querySelector<HTMLElement>(".reading-profile-slot");
		moveProfile();
		const search = searchIsland.querySelector<HTMLDetailsElement>(".site-search");
		if (search) search.open = false;
		for (const link of [...masthead.querySelectorAll("nav a"), ...landingNav.querySelectorAll("nav a")]) {
			if (link instanceof HTMLAnchorElement && link.origin === location.origin &&
				pathsEqual(link.pathname, location.pathname)) {
				link.setAttribute("aria-current", "page");
			} else {
				link.removeAttribute("aria-current");
			}
		}
		invalidate();
		// Update scroll padding before Swup resolves anchors and restores scroll.
		setScrollPadding(masthead);
	});

	let navigationFrame = 0;
	let finishNavigationScroll: (() => void) | undefined;
	function stopNavigationScroll() {
		cancelAnimationFrame(navigationFrame);
		navigationFrame = 0;
		finishNavigationScroll?.();
		finishNavigationScroll = undefined;
	}
	async function animateScrollTo(target: number) {
		stopNavigationScroll();
		const from = window.scrollY;
		if (from === target) return;
		await new Promise<void>((resolve) => {
			finishNavigationScroll = resolve;
			let started: number | undefined;
			const step = (now: number) => {
				started ??= now;
				const progress = Math.min(1, (now - started) / homeTransitionDurationMs);
				window.scrollTo({ top: from + (target - from) * ease(progress), behavior: "instant" });
				render();
				if (progress < 1) navigationFrame = requestAnimationFrame(step);
				else stopNavigationScroll();
			};
			navigationFrame = requestAnimationFrame(step);
		});
	}
	window.addEventListener("wheel", stopNavigationScroll, { passive: true });
	window.addEventListener("touchstart", stopNavigationScroll, { passive: true });
	window.addEventListener("keydown", (event) => {
		if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key)) stopNavigationScroll();
	});

	const readingTop = (view: HTMLElement) =>
		view.getBoundingClientRect().top + window.scrollY - masthead.offsetHeight;

	let transitionsSwup: typeof window.swup;
	const setReadingScrollTarget = () => {
		const swup = window.swup;
		if (!swup || swup === transitionsSwup) return;
		transitionsSwup = swup;
		document.removeEventListener("click", setReadingScrollTarget, true);
		swup.hooks.on("visit:start", stopNavigationScroll);
		swup.hooks.on("visit:abort", stopNavigationScroll);
		swup.hooks.before("content:replace", async (visit) => {
			const destination = new URL(visit.to.url, location.origin);
			if (visit.history.popstate || visit.to.hash) return;
			if (pathsEqual(destination.pathname, url("/"))) {
				await animateScrollTo(0);
			} else if (readingView?.dataset.page === "home" &&
				["/archive/", "/about/"].some((path) => pathsEqual(destination.pathname, url(path)))) {
				const top = readingTop(readingView);
				if (window.scrollY < top) await animateScrollTo(top);
			}
		});
		swup.hooks.replace("link:self", (visit, args, original) => {
			if (readingView?.dataset.page === "home") animateScrollTo(0);
			else return original?.(visit, args);
		});
		swup.hooks.replace("scroll:top", (visit, args, original) => {
			if (readingView?.dataset.page !== "reading") return original?.(visit, args) ?? false;
			window.scrollTo({ top: readingTop(readingView), left: 0, behavior: "instant" });
			return true;
		});
	};

	setReadingScrollTarget();
	document.addEventListener("swup:enable", setReadingScrollTarget, { once: true });
	// The first click can run before Swup dispatches its deferred enable event.
	document.addEventListener("click", setReadingScrollTarget, { capture: true });
	render();
}

mountMasthead();
