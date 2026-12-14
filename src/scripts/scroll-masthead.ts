import { homeTransitionDurationMs } from "../config";

interface ScrollTransition {
	complete?: () => void;
	readingTop?: number;
	finishAt?: (home: boolean) => void;
}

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
const dockingDistance = (landing: HTMLElement) =>
	Math.ceil(Math.max(150, Math.min(360, landing.offsetHeight * 0.42)));

function setScrollPadding(header: HTMLElement) {
	const height = header.offsetHeight;
	document.documentElement.style.setProperty("--page-masthead-height", `${height}px`);
	return height;
}

function handlesOwnScroll(target: EventTarget | null) {
	if (!(target instanceof Element)) return false;
	if (target.closest("details[open], input, textarea, select, [contenteditable], .os-scrollbar")) return true;
	const local = target.closest("[data-site-scroll-area]");
	return !!local && (local.scrollHeight > local.clientHeight || local.scrollWidth > local.clientWidth);
}

function wheelDistance(event: WheelEvent) {
	const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1;
	return event.deltaY * unit;
}

function followTouchContact(touchEvent: TouchEvent, move: (delta: number) => void) {
	const contact = new AbortController();
	const point = touchEvent.touches[0];
	const target = touchEvent.target;
	if (point && target) {
		let y = point.clientY;
		// Touch events continue to target the original node, even after the page swap.
		target.addEventListener("touchmove", (event) => {
			const { touches } = event as TouchEvent;
			if (touches.length !== 1 || touches[0].identifier !== point.identifier) return;
			event.preventDefault();
			move(y - touches[0].clientY);
			y = touches[0].clientY;
		}, { passive: false, signal: contact.signal });
		for (const end of ["touchend", "touchcancel"]) {
			target.addEventListener(end, () => contact.abort(), { signal: contact.signal });
		}
	}

	return () => contact.abort();
}

function startReadingGesture(link: HTMLAnchorElement, delta: number, touchEvent?: TouchEvent) {
	const waiting = new AbortController();
	let pending = delta;
	let move: ((delta: number) => void) | undefined;
	const addDistance = (distance: number) => {
		if (move) move(distance);
		else pending += distance;
	};

	window.addEventListener("wheel", (event) => {
		if (!event.cancelable || event.defaultPrevented || event.ctrlKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX) ||
			handlesOwnScroll(event.target)) return;
		event.preventDefault();
		addDistance(wheelDistance(event));
	}, { passive: false, signal: waiting.signal });

	const releaseTouch = touchEvent ? followTouchContact(touchEvent, addDistance) : undefined;

	return {
		link,
		follow(callback: (delta: number) => void) {
			waiting.abort();
			move = callback;
			callback(pending);
		},
		dispose() {
			waiting.abort();
			releaseTouch?.();
		},
	};
}

let requestedGesture: ReturnType<typeof startReadingGesture> | undefined;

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

	const heroProfileSlot = landing.querySelector<HTMLElement>(".landing-profile-slot");
	const readingProfileSlot = document.querySelector<HTMLElement>(".reading-profile-slot");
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
	let measuredViewportWidth = 0;
	let titleAnchor: Movement | undefined;
	let navigationAnchor: Movement | undefined;
	let mastheadHeight = 0;
	let docked = false;
	let needsMeasure = true;
	let frame = 0;
	let scrollFrame = 0;
	let lastScrollY = -1;
	let lastFraction = -1;
	let animatedFraction: number | undefined;
	const narrow = window.matchMedia("(max-width: 720px)");
	const shell = landing.closest<HTMLElement>(".site-shell");
	let transition: ScrollTransition | undefined;
	let turnBottom = 0;
	let manualTurn: {
		start: number;
		fraction: number;
		bottom: number;
		finishAt?: (home: boolean) => void;
		releaseTouch?: () => void;
	} | undefined;
	let turnInput: AbortController | undefined;

	const measure = () => {
		const scrollY = Math.max(0, window.scrollY);
		measuredViewportWidth = window.innerWidth;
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
		if (next) mastheadSearchSlot.parentElement?.setAttribute("data-swup-persist", "site-navigation");
		else mastheadSearchSlot.parentElement?.removeAttribute("data-swup-persist");

		searchSlot.append(searchIsland);
		mastheadHeight = setScrollPadding(masthead);
		if (profile && heroProfileSlot && readingProfileSlot) {
			(next ? readingProfileSlot : heroProfileSlot).append(profile);
			const sidebar = readingProfileSlot.parentElement;
			if (next) sidebar?.setAttribute("data-swup-persist", "reading-sidebar");
			else sidebar?.removeAttribute("data-swup-persist");
		}

		if (searchHadFocus || profileHadFocus) {
			active.focus({ preventScroll: true });
		} else if (focusedPair) {
			(next ? focusedPair.to : focusedPair.from).focus({ preventScroll: true });
		} else if (!next && active === siteName) {
			title.focus({ preventScroll: true });
		}
	};

	const render = () => {
		const scrollY = Math.max(0, window.scrollY);
		// Keep the dock geometry stable during Safari's toolbar resize and the search handoff.
		const remeasure = needsMeasure && (animatedFraction === undefined || window.innerWidth !== measuredViewportWidth);
		if (remeasure) {
			needsMeasure = false;
			measure();
		}

		// Small up/down movements at the docking line should not move the controls between slots.
		const nativeFraction = docked && scrollY >= scrollDistance - mastheadDockTolerance
			? 1
			: Math.min(1, scrollY / scrollDistance);
		const fraction = animatedFraction ?? (manualTurn
			? manualFraction(scrollY, manualTurn)
			: nativeFraction);
		if (!remeasure && fraction === lastFraction &&
			(scrollY === lastScrollY || fraction === 0 || fraction === 1)) return;
		lastScrollY = scrollY;
		lastFraction = fraction;
		let profileOffset: { x: number; y: number } | undefined;
		if (profile && heroProfileSlot && readingProfileSlot && fraction > 0 && fraction < 1 && !narrow.matches) {
			const destination = document.querySelector<HTMLElement>(".returning-reading .reading-profile-slot") ?? readingProfileSlot;
			const hero = heroProfileSlot.getBoundingClientRect();
			const sidebar = destination.getBoundingClientRect();
			const progress = ease(fraction);
			profileOffset = {
				x: (sidebar.left - (hero.left + (hero.width - profile.offsetWidth) / 2)) * progress,
				y: (sidebar.top - hero.top) * progress,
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
				element.style.transform = `translate3d(${x * titleShape}px, ${scrollY + vertical}px, 0) scale(${widthScale}, ${heightScale})`;
				titleBottom = Math.max(titleBottom, centerY + vertical + height * heightScale / 2);
			} else if (navigationAnchor) {
				// Keep the navigation rows below the title until the links reach their columns.
				const rise = navigationAnchor.y * lift;
				const firstRowTop = navigationAnchor.centerY + rise - navigationAnchor.height / 2;
				const clearance = Math.max(0, titleBottom + 3 - firstRowTop) * (1 - settleRows);
				const vertical = rise + (y - navigationAnchor.y) * settleRows + clearance;
				element.style.transform = `translate3d(${x * slide}px, ${scrollY + vertical}px, 0)`;
				controlsBottom = Math.max(controlsBottom, centerY + height / 2 + vertical);
			}
		}

		masthead.style.setProperty("--masthead-extension", `${controlsBottom - mastheadHeight}px`);
		landingSearchSlot.style.setProperty("--search-panel-shift", `${viewportCenter - searchX - searchTravel * slide}px`);
	};

	function renderScroll() {
		cancelAnimationFrame(frame);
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

	function manualFraction(y: number, { start, fraction, bottom }: NonNullable<typeof manualTurn>) {
		if (y <= 0) return 0;
		if (y >= bottom) return 1;
		if (y <= start) return fraction * y / start;
		return fraction + (1 - fraction) * (y - start) / (bottom - start);
	}

	function settleManualTurn() {
		const turn = manualTurn;
		if (!turn || (window.scrollY > 0 && window.scrollY < turn.bottom)) return;
		const home = window.scrollY <= 0;
		manualTurn = undefined;
		turn.releaseTouch?.();
		turn.finishAt?.(home);
	}

	function syncNativeScroll() {
		if (scrollFrame) return;
		renderScroll();
		settleManualTurn();
	}

	function stopScroll() {
		turnInput?.abort();
		turnInput = undefined;
		manualTurn?.releaseTouch?.();
		manualTurn = undefined;
		cancelAnimationFrame(scrollFrame);
		scrollFrame = 0;
		animatedFraction = undefined;
		transition = undefined;
		shell?.removeAttribute("data-page-turning");
	}

	function animateScroll(top: number, options: ScrollTransition = {}) {
		const { complete } = options;
		if (needsMeasure && animatedFraction === undefined) renderScroll();
		const fromFraction = Math.max(0, lastFraction);
		stopScroll();
		const from = Math.max(0, window.scrollY);
		const duration = Math.max(1, homeTransitionDurationMs);
		const toFraction = Number(top >= scrollDistance);
		const settlesAtList = toFraction === 1 && options.readingTop === undefined;
		let start: number | undefined;

		const step = (now: number) => {
			start ??= now;
			const progress = Math.min(1, (now - start) / duration);
			const eased = ease(progress);
			animatedFraction = progress === 1 ? toFraction : fromFraction + (toFraction - fromFraction) * eased;
			window.scrollTo({ top: from + (top - from) * eased, left: 0, behavior: "instant" });
			// Keep the masthead moving for the full turn, even after passing the docking distance.
			renderScroll();
			if (progress < 1) scrollFrame = requestAnimationFrame(step);
			else {
				if (settlesAtList) window.scrollTo({ top: listTop(), left: 0, behavior: "instant" });
				stopScroll();
				if (needsMeasure) schedule();
				complete?.();
			}
		};

		if (from === top) {
			complete?.();
			return;
		}
		animatedFraction = fromFraction;
		transition = options;
		turnBottom = options.readingTop ?? Math.max(from, top, listTop());
		shell?.setAttribute("data-page-turning", top > from ? "down" : "up");
		scrollFrame = requestAnimationFrame(step);
		listenDuringTurn();
	}

	const listTop = () => Math.max(scrollDistance, landing.offsetHeight - masthead.offsetHeight);
	function handOffScroll() {
		if (!scrollFrame) return false;
		const options = transition;
		const start = Math.max(0, window.scrollY);
		const fraction = Math.max(0, lastFraction);
		const bottom = turnBottom;
		stopScroll();
		// Keep the current visual progress while scroll takes over the rest of the transition.
		manualTurn = { start, fraction, bottom, finishAt: options?.finishAt };
		return true;
	}

	function scrollByHand(distance: number) {
		window.scrollBy({ top: distance, behavior: "instant" });
		syncNativeScroll();
	}

	function listenDuringTurn() {
		turnInput = new AbortController();
		const { signal } = turnInput;
		window.addEventListener("wheel", (event) => {
			if (event.ctrlKey || event.defaultPrevented || (!event.deltaX && !event.deltaY)) return;
			if (!handOffScroll() || !event.cancelable || !event.deltaY ||
				handlesOwnScroll(event.target)) return;
			// Apply the interrupting input before handing subsequent wheel events to native scrolling.
			event.preventDefault();
			scrollByHand(wheelDistance(event));
		}, { passive: false, signal });

		let touch: { x: number; y: number; native: boolean } | undefined;
		shell?.addEventListener("touchstart", (event) => {
			const point = event.touches[0];
			touch = event.touches.length === 1 && point
				? { x: point.clientX, y: point.clientY, native: handlesOwnScroll(event.target) }
				: undefined;
		}, { passive: true, signal });
		shell?.addEventListener("touchmove", (event) => {
			const point = event.touches[0];
			if (!touch || !point || event.touches.length !== 1 || event.defaultPrevented) return;
			const delta = touch.y - point.clientY;
			const sideways = Math.abs(point.clientX - touch.x);
			if ((!delta && !sideways) || !handOffScroll() || touch.native || sideways >= Math.abs(delta)) return;

			event.preventDefault();
			if (manualTurn) manualTurn.releaseTouch = followTouchContact(event, scrollByHand);
			scrollByHand(delta);
		}, { passive: false, signal });

		window.addEventListener("keydown", (event) => {
			if (event.ctrlKey || event.altKey || event.metaKey || handlesOwnScroll(event.target)) return;
			if (event.code === "Space" && event.target instanceof Element &&
				event.target.closest("a, button, summary")) return;
			if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End"].includes(event.key) || event.code === "Space") {
				handOffScroll();
			}
		}, { signal });
	}

	const observer = new ResizeObserver(invalidate);
	for (const element of [landing, title, landingNav, masthead, readingProfileSlot]) {
		if (element) observer.observe(element);
	}
	const searchObserver = new MutationObserver(invalidate);
	searchObserver.observe(searchIsland, { childList: true });
	window.addEventListener("scroll", syncNativeScroll, { passive: true });
	window.addEventListener("resize", invalidate);
	document.fonts.addEventListener("loadingdone", invalidate);
	render();

	return {
		animateScroll,
		listTop,
		stopScroll,
		disconnect() {
			stopScroll();
			cancelAnimationFrame(frame);
			observer.disconnect();
			searchObserver.disconnect();
			window.removeEventListener("scroll", syncNativeScroll);
			window.removeEventListener("resize", invalidate);
			document.fonts.removeEventListener("loadingdone", invalidate);
		},
	};
}

function mountReadingReturn(shell: HTMLElement) {
	const link = shell.querySelector<HTMLAnchorElement>(".masthead [data-home-return]");
	const input = new AbortController();
	const { signal } = input;
	let requested = false;
	let touch: { x: number; y: number } | undefined;

	function returnHome(event: Event, delta: number, contact?: TouchEvent) {
		if (!link || !window.swup || !event.cancelable || event.defaultPrevented ||
			window.scrollY > 2 || handlesOwnScroll(event.target)) return;
		if (requested) return;
		event.preventDefault();
		requested = true;
		requestedGesture = startReadingGesture(link, Math.min(-1, delta), contact);
		link.click();
	}

	shell.addEventListener("wheel", (event) => {
		if (!event.ctrlKey && event.deltaY < -Math.abs(event.deltaX)) returnHome(event, wheelDistance(event));
	}, { passive: false, signal });
	shell.addEventListener("touchstart", (event) => {
		const point = event.touches[0];
		touch = event.touches.length === 1 && point ? { x: point.clientX, y: point.clientY } : undefined;
	}, { passive: true, signal });
	shell.addEventListener("touchmove", (event) => {
		const point = event.touches[0];
		if (!touch || !point || event.touches.length !== 1) return;
		const down = point.clientY - touch.y;
		if (down >= 5 && down > Math.abs(point.clientX - touch.x)) returnHome(event, -down, event);
	}, { passive: false, signal });
	window.addEventListener("keydown", (event) => {
		if (!event.ctrlKey && !event.altKey && !event.metaKey &&
			(event.key === "ArrowUp" || event.key === "PageUp")) {
			returnHome(event, event.key === "PageUp" ? -window.innerHeight : -40);
		}
	}, { signal });
	document.addEventListener("swup:visit:abort", () => { requested = false; }, { signal });
	shell.setAttribute("data-reading-return", "");
	return () => {
		input.abort();
		shell.removeAttribute("data-reading-return");
	};
}

function mountHeader() {
	const shell = document.querySelector<HTMLElement>(".site-shell");
	const header = shell?.querySelector<HTMLElement>(":scope > .masthead");
	if (!shell || !header) {
		document.documentElement.style.removeProperty("--page-masthead-height");
		return;
	}
	if (header.classList.contains("masthead-home")) return mountMasthead();

	const disposeInput = mountReadingReturn(shell);
	const observer = new ResizeObserver(() => setScrollPadding(header));
	if (!shell.classList.contains("site-shell-error")) {
		setScrollPadding(header);
		observer.observe(header);
	} else {
		document.documentElement.style.removeProperty("--page-masthead-height");
	}
	return {
		animateScroll: undefined,
		listTop: undefined,
		stopScroll: undefined,
		disconnect() {
			disposeInput();
			observer.disconnect();
		},
	};
}

let mountedHeader = mountHeader();
document.addEventListener("astro:before-swap", () => {
	mountedHeader?.disconnect();
	mountedHeader = undefined;
});
document.addEventListener("astro:after-swap", () => {
	const header = document.querySelector<HTMLElement>(".masthead:not(.masthead-home)");
	if (!header) return;

	const currentPath = location.pathname.replace(/\/$/, "");
	for (const link of header.querySelectorAll<HTMLAnchorElement>("nav a")) {
		if (link.origin === location.origin && link.pathname.replace(/\/$/, "") === currentPath) {
			link.setAttribute("aria-current", "page");
		} else {
			link.removeAttribute("aria-current");
		}
	}
	const search = header.querySelector<HTMLDetailsElement>(".site-search");
	if (search) search.open = false;
	if (!header.closest(".site-shell-error")) setScrollPadding(header);
});
document.addEventListener("astro:page-load", () => {
	mountedHeader ??= mountHeader();
});

function showReadingPreview(list: HTMLElement, layout: HTMLElement) {
	const panel = document.createElement("div");
	panel.className = "returning-reading";
	panel.classList.toggle("returning-error", layout.matches(".landing"));
	panel.inert = true;
	panel.append(layout);
	list.inert = true;
	list.after(panel);
	return () => {
		panel.remove();
		list.inert = false;
	};
}

let transitionsSwup: typeof window.swup;

function enableHomeTransitions() {
	const swup = window.swup;
	if (!swup || swup === transitionsSwup) return;
	transitionsSwup = swup;
	document.removeEventListener("click", enableHomeTransitions, true);

	let outgoingReading: {
		layout: HTMLElement;
		offset: number;
		stickyColumns: { column: HTMLElement; offset: number }[];
		archive?: { island: Element; list: Node };
		height?: number;
	} | undefined;
	let restoreList: (() => void) | undefined;
	let previousScroll = 0;
	let restoreVisit: { url: string; top: number } | undefined;
	let returnGesture: ReturnType<typeof startReadingGesture> | undefined;
	let stopFollowing: (() => void) | undefined;
	let canceledDeparture: number | undefined;

	const clearPreview = () => {
		restoreList?.();
		restoreList = undefined;
	};
	const cancelReturn = (keepPreview = false) => {
		mountedHeader?.stopScroll?.();
		stopFollowing?.();
		stopFollowing = undefined;
		returnGesture?.dispose();
		returnGesture = undefined;
		if (!keepPreview) clearPreview();
		outgoingReading = undefined;
	};
	swup.hooks.on("visit:start", (visit) => {
		// During an edge reversal, leave the old view painted until Swup replaces it.
		const restoringReading = restoreVisit?.url === visit.to.url;
		cancelReturn(restoringReading);
		if (requestedGesture?.link === visit.trigger.el) returnGesture = requestedGesture;
		else requestedGesture?.dispose();
		requestedGesture = undefined;
	});
	swup.hooks.on("visit:abort", () => cancelReturn());
	swup.hooks.on("content:replace", clearPreview);
	swup.hooks.on("content:scroll", (visit) => {
		if (!restoreVisit || restoreVisit.url !== visit.to.url) return;
		window.scrollTo({ top: restoreVisit.top, behavior: "instant" });
		restoreVisit = undefined;
	});

	swup.hooks.before("content:replace", async (visit) => {
		const incoming = visit.to.document;
		const trigger = visit.trigger.el;
		if (visit.history.popstate || !incoming || !trigger?.matches(".landing-home a") ||
			incoming.querySelector(".landing-home")) return;

		const header = mountedHeader;
		const animate = header?.animateScroll;
		const top = header?.listTop?.();
		const list = document.querySelector<HTMLElement>(".landing-home + .reading-slot > .reading-layout");
		const destination = incoming.querySelector<HTMLElement>(".reading-slot > .reading-layout");
		if (!animate || top === undefined || !list || !destination || window.scrollY >= top) return;

		// Use the destination's rendered markup without starting its interactive components twice.
		const preview = destination.cloneNode(true) as HTMLElement;
		for (const script of preview.querySelectorAll("script")) script.remove();
		for (const island of preview.querySelectorAll("astro-island")) island.replaceWith(...island.childNodes);
		restoreList = showReadingPreview(list, preview);
		await new Promise<void>((complete) => animate(top, {
			complete,
			finishAt(home) {
				if (home) canceledDeparture = visit.id;
				complete();
			},
		}));
	}, { priority: -1 });

	swup.hooks.replace("content:replace", async (visit, args, original) => {
		if (canceledDeparture === visit.id) {
			visit.scroll.reset = false;
			visit.scroll.target = false;
			return;
		}

		// An article already in the preview should stay opaque through the DOM replacement.
		const article = restoreList ? visit.to.document?.querySelector(".reading-slot .reading-article") : null;
		article?.setAttribute("data-reading-handoff", "");
		try {
			return await original?.(visit, args);
		} finally {
			article?.removeAttribute("data-reading-handoff");
		}
	});
	swup.hooks.on("visit:end", (visit) => {
		if (canceledDeparture !== visit.id) return;
		canceledDeparture = undefined;
		if (visit.history.action === "push") history.back();
		else void swup.navigate(visit.from.url + (visit.from.hash ?? ""), { history: "replace", animate: false });
	});

	swup.hooks.before("content:replace", (visit) => {
		if (visit.history.popstate || !visit.trigger.el?.matches("[data-home-return]") ||
			!visit.to.document?.querySelector(".landing-home")) return;

		previousScroll = window.scrollY;
		const layout = document.querySelector<HTMLElement>(".reading-slot > .reading-layout, .site-shell-error main > .landing");
		const header = document.querySelector<HTMLElement>(".masthead");
		if (!layout || !header) return;

		const { top, height } = layout.getBoundingClientRect();
		const gridTop = top + parseFloat(getComputedStyle(layout).paddingTop);
		const stickyColumns: NonNullable<typeof outgoingReading>["stickyColumns"] = [];
		for (const column of layout.querySelectorAll<HTMLElement>(":scope > :is(.reading-aside, #toc-inner-wrapper)")) {
			if (getComputedStyle(column).position === "sticky") {
				stickyColumns.push({ column, offset: column.getBoundingClientRect().top - gridTop });
			}
		}
		const archiveList = layout.querySelector(".archive-list");
		const island = archiveList?.closest("astro-island");
		outgoingReading = {
			layout,
			offset: top - header.getBoundingClientRect().bottom,
			stickyColumns,
			height: layout.matches(".landing") ? height : undefined,
			archive: archiveList && island ? { island, list: archiveList.cloneNode(true) } : undefined,
		};
	}, { priority: -1 });

	swup.hooks.replace("scroll:top", (visit, args, original) => {
		const landing = document.querySelector<HTMLElement>(".landing-home");
		if (!landing || visit.history.popstate || !visit.trigger.el?.matches("[data-home-return]")) {
			return original?.(visit, args) ?? false;
		}

		const fromReadingPage = !mountedHeader;
		const distance = dockingDistance(landing);
		if (!mountedHeader) {
			const slot = landing.parentElement?.querySelector<HTMLElement>(".reading-slot");
			const list = slot?.querySelector<HTMLElement>(":scope > .reading-layout");
			const header = document.querySelector<HTMLElement>(".masthead-home");
			let position = distance;

			if (outgoingReading && slot && list && header) {
				// Carry the visible reading content and its sticky columns down with the reading slot.
				outgoingReading.layout.style.top = `${outgoingReading.offset}px`;
				if (outgoingReading.height !== undefined) outgoingReading.layout.style.height = `${outgoingReading.height}px`;
				for (const { column, offset } of outgoingReading.stickyColumns) {
					column.style.position = "relative";
					column.style.top = `${offset}px`;
				}
				// The hydrated archive unmounts during the page swap. Keep its rendered rows for the exit.
				const archive = outgoingReading.archive;
				if (archive) archive.island.replaceWith(archive.list);
				restoreList = showReadingPreview(list, outgoingReading.layout);

				// Align the retained reading content with the bottom of the docked header.
				position = slot.getBoundingClientRect().top + window.scrollY - header.offsetHeight;
			}
			outgoingReading = undefined;
			window.scrollTo({ top: position, behavior: "instant" });
			mountedHeader = mountHeader();
		}

		if (!mountedHeader?.animateScroll) {
			cancelReturn();
			return original?.(visit, args) ?? false;
		}
		if (!fromReadingPage) {
			stopFollowing?.();
			stopFollowing = undefined;
			returnGesture?.dispose();
			returnGesture = undefined;
		}
		const readingTop = window.scrollY;
		const originalScroll = previousScroll;
		const finishAt = (home: boolean) => {
			if (home || !fromReadingPage) {
				cancelReturn();
				return;
			}
			restoreVisit = { url: visit.from.url, top: originalScroll };
			if (visit.history.action === "push") history.back();
			else void swup.navigate(visit.from.url + (visit.from.hash ?? ""), { history: "replace", animate: false });
		};
		if (returnGesture) {
			const checkEdges = () => {
				if (window.scrollY > 0 && window.scrollY < readingTop) return;
				const home = window.scrollY <= 0;
				stopFollowing?.();
				stopFollowing = undefined;
				returnGesture?.dispose();
				returnGesture = undefined;
				finishAt(home);
			};
			stopFollowing = () => window.removeEventListener("scroll", checkEdges);
			returnGesture.follow((delta) => {
				window.scrollTo({ top: Math.max(0, Math.min(readingTop, window.scrollY + delta)), behavior: "instant" });
			});
			window.addEventListener("scroll", checkEdges, { passive: true });
			checkEdges();
			return true;
		}
		mountedHeader.animateScroll(0, {
			complete: () => finishAt(true),
			readingTop: fromReadingPage ? readingTop : undefined,
			finishAt,
		});
		return true;
	});
}

if (window.swup) enableHomeTransitions();
else {
	document.addEventListener("swup:enable", enableHomeTransitions, { once: true });
	// Swup can handle a click before it dispatches its deferred enable event.
	document.addEventListener("click", enableHomeTransitions, { capture: true });
}
