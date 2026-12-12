interface MathGroup {
    formulas: HTMLElement[];
    width: number;
}

const groups = new Map<Element, MathGroup>();
const pending = new Set<MathGroup>();
let frame = 0;

function naturalWidth(formula: HTMLElement) {
    const visual = formula.querySelector(".katex-html");
    if (!visual) return 0;

    let widestLine = 0;
    let lineWidth = 0;
    let tagWidth = 0;

    for (const item of visual.children) {
        if (item.classList.contains("newline")) {
            widestLine = Math.max(widestLine, lineWidth);
            lineWidth = 0;
        } else if (item.classList.contains("tag")) {
            tagWidth = item.getBoundingClientRect().width;
        } else {
            lineWidth += item.getBoundingClientRect().width;
        }
    }

    const indent = parseFloat(getComputedStyle(formula).paddingInlineStart) || 0;
    // Tagged display equations reserve room on both sides to keep the math centered.
    const tagSpace = tagWidth ? 2 * (tagWidth + 8) : 0;
    return Math.ceil(Math.max(widestLine, lineWidth) + indent + tagSpace);
}

function fitMath(changedGroups: MathGroup[]) {
    const visibleGroups = changedGroups.filter(({ width }) => width > 0);

    // Reset together so all widths are measured at the original scale.
    for (const { formulas } of visibleGroups) {
        for (const formula of formulas) formula.style.removeProperty("--katex-fit");
    }

    const oversized = visibleGroups.flatMap(({ formulas, width }) =>
        formulas.flatMap((formula) => {
            const natural = naturalWidth(formula);
            return natural > width ? [{ formula, scale: width / natural }] : [];
        }),
    );

    for (const { formula, scale } of oversized) {
        formula.style.setProperty("--katex-fit", String(scale));
    }
}

function scheduleFit(changed: MathGroup[]) {
    for (const group of changed) pending.add(group);
    if (frame || !pending.size) return;

    frame = requestAnimationFrame(() => {
        frame = 0;
        const groupsToFit = [...pending];
        pending.clear();
        fitMath(groupsToFit);
    });
}

const observer = new ResizeObserver((entries) => {
    const changed = entries.flatMap(({ target, contentRect }) => {
        const group = groups.get(target);
        if (!group || group.width === contentRect.width) return [];
        group.width = contentRect.width;
        return [group];
    });

    scheduleFit(changed);
});

function observeMath() {
    observer.disconnect();
    groups.clear();
    pending.clear();

    for (const formula of document.querySelectorAll<HTMLElement>(".custom-md .katex")) {
        let container = formula.parentElement;
        while (container && /^(inline|contents)$/.test(getComputedStyle(container).display)) {
            container = container.parentElement;
        }
        if (!container) continue;

        const group = groups.get(container);
        if (group) {
            group.formulas.push(formula);
        } else {
            groups.set(container, { formulas: [formula], width: 0 });
            observer.observe(container);
        }
    }
}

document.addEventListener("astro:page-load", observeMath);
document.fonts.addEventListener("loadingdone", () => scheduleFit([...groups.values()]));
observeMath();
