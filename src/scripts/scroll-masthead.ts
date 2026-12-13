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
const dockingDistance = (landing: HTMLElement) =>
	Math.max(150, Math.min(360, landing.offsetHeight * 0.42));

function setScrollPadding(header: HTMLElement) {
	document.documentElement.style.setProperty("--page-masthead-height", `${header.offsetHeight}px`);
}

function mountMasthead() {
	const landing = document.querySelector<HTMLElement>(".landing-home");
	const masthead = document.querySelector<HTMLElement>(".masthead-home");
	const title = landing?.querySelector<HTMLElement>(".landing-title");
	const landingNav = landing?.querySelector<HTMLElement>(".site-nav-landing");
	const siteName = masthead?.querySelector<HTMLElement>(".site-name");
	const landingSearchSlot = landingNav?.querySelector<HTMLElement>(".nav-search-slot");
	const mastheadSearchSlot = masthead?.querySelector<HTMLElement>(".nav-search-slot");
	const search = landingSearchSlot?.querySelector<HTMLElement>(".site-search");
	const searchIsland = search?.closest("astro-island");
	if (!landing || !masthead || !title || !landingNav || !siteName ||
		!landingSearchSlot || !mastheadSearchSlot || !search || !searchIsland) return;

	const heroProfileSlot = landing.querySelector<HTMLElement>(".landing-profile-slot");
	const readingProfileSlot = document.querySelector<HTMLElement>(".reading-profile-slot");
	const profile = heroProfileSlot?.querySelector<HTMLElement>(".blog-profile");
	let profileTravel = { x: 0, y: 0 };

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
	let docked = false;
	let needsMeasure = true;
	let frame = 0;

	const measure = () => {
		const scrollY = Math.max(0, window.scrollY);
		viewportCenter = document.documentElement.clientWidth / 2;
		scrollDistance = dockingDistance(landing);
		mastheadHeight = masthead.offsetHeight;
		setScrollPadding(masthead);
		const searchWidth = `${search.offsetWidth}px`;
		landingSearchSlot.style.setProperty("--search-slot-width", searchWidth);
		mastheadSearchSlot.style.setProperty("--search-slot-width", searchWidth);

		if (heroProfileSlot && readingProfileSlot && profile) {
			const hero = heroProfileSlot.getBoundingClientRect();
			const sidebar = readingProfileSlot.getBoundingClientRect();
			profileTravel = {
				x: sidebar.left - (hero.left + (hero.width - profile.offsetWidth) / 2),
				y: sidebar.top - hero.top,
			};
		}

		for (const { from } of pairs) from.style.removeProperty("transform");

		movements = pairs.map(({ from, to, text }) => {
			const origin = from.getBoundingClientRect();
			const destination = to.getBoundingClientRect();
			const centerX = origin.left + origin.width / 2;
			const x = destination.left + destination.width / 2 - centerX;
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
		const searchHadFocus = active instanceof HTMLElement && search.contains(active);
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
		frame = 0;
		const scrollY = Math.max(0, window.scrollY);
		if (!needsMeasure && docked && scrollY >= scrollDistance) return;

		if (needsMeasure) {
			needsMeasure = false;
			measure();
		}

		const fraction = Math.min(1, scrollY / scrollDistance);
		const slide = ease(Math.max(0, Math.min(1, (fraction - 0.12) / 0.63)));
		const lift = 1 - (1 - fraction) ** 3;
		const settleRows = ease(Math.max(0, (fraction - 0.75) / 0.25));
		const titleShape = ease(Math.min(1, fraction / 0.52));
		const titleRise = 1 - (1 - fraction) ** 2.5;
		const joinTitle = ease(Math.max(0, (fraction - 0.52) / 0.48));
		masthead.style.setProperty("--masthead-paper", String(ease(Math.min(1, fraction / 0.65))));
		landing.style.setProperty("--landing-support-opacity", String((1 - fraction) ** 3));
		landing.style.setProperty("--landing-rule-fade", `${lift * 100}%`);
		landing.style.setProperty("--landing-unmoving-filter", fraction ? `blur(${7 * ease(fraction)}px)` : "none");
		setDocked(fraction === 1);

		if (profile) {
			if (!docked && fraction > 0 && window.innerWidth > 720) {
				const progress = ease(fraction);
				profile.style.transform = `translate(${profileTravel.x * progress}px, ${profileTravel.y * progress}px)`;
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
				element.style.transform = `translate(${x * titleShape}px, ${scrollY + vertical}px) scale(${widthScale}, ${heightScale})`;
				titleBottom = Math.max(titleBottom, centerY + vertical + height * heightScale / 2);
			} else if (navigationAnchor) {
				// Keep the navigation rows below the title until the links reach their columns.
				const rise = navigationAnchor.y * lift;
				const firstRowTop = navigationAnchor.centerY + rise - navigationAnchor.height / 2;
				const clearance = Math.max(0, titleBottom + 3 - firstRowTop) * (1 - settleRows);
				const vertical = rise + (y - navigationAnchor.y) * settleRows + clearance;
				element.style.transform = `translate(${x * slide}px, ${scrollY + vertical}px)`;
				controlsBottom = Math.max(controlsBottom, centerY + height / 2 + vertical);
			}
		}

		masthead.style.setProperty("--masthead-extension", `${controlsBottom - mastheadHeight}px`);
		landingSearchSlot.style.setProperty("--search-panel-shift", `${viewportCenter - searchX - searchTravel * slide}px`);
	};

	function schedule() {
		if (!frame) frame = requestAnimationFrame(render);
	}

	function invalidate() {
		needsMeasure = true;
		schedule();
	}

	const observer = new ResizeObserver(invalidate);
	for (const element of [landing, title, landingNav, masthead, search, readingProfileSlot]) {
		if (element) observer.observe(element);
	}
	window.addEventListener("scroll", schedule, { passive: true });
	window.addEventListener("resize", invalidate);
	document.fonts.addEventListener("loadingdone", invalidate);
	render();

	return () => {
		cancelAnimationFrame(frame);
		observer.disconnect();
		window.removeEventListener("scroll", schedule);
		window.removeEventListener("resize", invalidate);
		document.fonts.removeEventListener("loadingdone", invalidate);
	};
}

function mountHeader() {
	const header = document.querySelector<HTMLElement>(".site-shell:not(.site-shell-error) > .masthead");
	if (!header) {
		document.documentElement.style.removeProperty("--page-masthead-height");
		return;
	}
	if (header.classList.contains("masthead-home")) return mountMasthead();

	const observer = new ResizeObserver(() => setScrollPadding(header));
	setScrollPadding(header);
	observer.observe(header);
	return () => {
		observer.disconnect();
	};
}

let disconnect = mountHeader();
document.addEventListener("astro:before-swap", () => {
	disconnect?.();
	disconnect = undefined;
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
	disconnect ??= mountHeader();
});

function enableHomeReturn() {
	const swup = window.swup;
	if (!swup) return;

	let frame = 0;
	let exit: Animation[] = [];
	let preview: HTMLElement | undefined;
	const cancelExit = () => {
		for (const animation of exit) animation.cancel();
		exit = [];
		preview?.remove();
		preview = undefined;
	};

	swup.hooks.on("visit:start", () => cancelAnimationFrame(frame));
	swup.hooks.on("visit:abort", cancelExit);
	swup.hooks.on("content:replace", () => {
		if (preview) {
			document.querySelector(".landing-home")?.classList.add("landing-returned");
			window.scrollTo({ top: 0, behavior: "instant" });
		}
		cancelExit();
	});
	swup.hooks.before("content:replace", async (visit) => {
		const incoming = visit.to.document?.querySelector(".landing-home");
		const masthead = document.querySelector(".masthead");
		if (visit.history.popstate || !visit.trigger.el?.matches("[data-home-return]") || !incoming || !masthead) return;

		cancelExit();
		const stage = document.createElement("div");
		stage.className = "home-return-stage";
		stage.inert = true;
		const landing = incoming.cloneNode(true) as HTMLElement;
		for (const island of landing.querySelectorAll("astro-island")) {
			const summary = island.querySelector("summary");
			if (summary) island.replaceWith(summary);
			else island.remove();
		}
		for (const image of landing.querySelectorAll("img")) image.loading = "eager";
		stage.append(landing);
		document.body.append(stage);
		preview = stage;
		const matches = [
			[".site-title-part", masthead],
			["nav a", masthead],
			["summary", masthead],
			[".blog-profile", document.querySelector(".reading-aside")],
		] as const;
		const movements = matches.flatMap(([selector, parent]) => {
			const origins = parent?.querySelectorAll(selector);
			return Array.from(landing.querySelectorAll(selector), (element, index) => {
				const start = origins?.[index]?.getBoundingClientRect();
				const end = element.getBoundingClientRect();
				if (!start || !end.width || !end.height) return null;
				return { element, transform: `translate(${start.x - end.x}px, ${start.y - end.y}px) scale(${start.width / end.width}, ${start.height / end.height})` };
			});
		});
		const distance = Math.round(Math.min(86, window.innerHeight * 0.11));
		exit = Array.from(document.querySelectorAll("#site-view > :is(main, .site-footer)"), (element) =>
			element.animate(
				[{ translate: "0 0", opacity: 1 }, { translate: `0 ${distance}px`, opacity: 0 }],
				{ duration: 220, easing: "ease-in", fill: "forwards" },
			),
		);
		await Promise.allSettled(exit.map((animation) => animation.finished));
		if (preview !== stage) return;

		stage.classList.add("is-visible");
		const options = { duration: 900, easing: "ease-in-out", fill: "both" } as const;
		const arriving = movements.flatMap((movement) => {
			if (!movement) return [];
			const { element, transform } = movement;
			return [element.animate(
				[{ transform, transformOrigin: "top left" }, { transform: "none", transformOrigin: "top left" }],
				options,
			)];
		});
		for (const element of landing.querySelectorAll(".hero, .landing-subtitle, .landing-scroll-cue")) {
			arriving.push(element.animate([{ opacity: 0 }, { opacity: 1 }], options));
		}
		exit.push(...arriving);
		await Promise.allSettled(arriving.map((animation) => animation.finished));
	});

	swup.hooks.replace("scroll:top", (visit, args, original) => {
		const landing = document.querySelector<HTMLElement>(".landing-home");
		if (!landing || visit.history.popstate || !visit.trigger.el?.matches("[data-home-return]")) {
			return original?.(visit, args) ?? false;
		}

		if (!disconnect) {
			return original?.(visit, args) ?? false;
		}

		cancelAnimationFrame(frame);
		const duration = 900;
		const from = window.scrollY;
		const start = performance.now();

		const step = (now: number) => {
			if (!landing.isConnected) return;
			const t = Math.max(0, Math.min(1, (now - start) / duration));
			window.scrollTo({ top: from * (1 - ease(t)), behavior: "instant" });
			if (t < 1) frame = requestAnimationFrame(step);
		};

		frame = requestAnimationFrame(step);
		return true;
	});
}

if (window.swup) enableHomeReturn();
else document.addEventListener("swup:enable", enableHomeReturn, { once: true });
