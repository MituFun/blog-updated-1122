<script module lang="ts">
import { url } from "@utils/url-utils.ts";

type Pagefind = Window["pagefind"];

let pagefind: Promise<Pagefind> | undefined;

function loadPagefind(): Promise<Pagefind> {
    const scriptUrl = url("/pagefind/pagefind.js");
    pagefind ??= import(/* @vite-ignore */ scriptUrl)
        .then(async (module) => {
            await module.options({ excerptLength: 20 });
            return module;
        })
        .catch((error) => {
            pagefind = undefined;
            throw error;
        });
    return pagefind;
}
</script>

<script lang="ts">
import type { SearchResult } from "@/global";
import Icon from "@iconify/svelte";
import { tick } from "svelte";

let { label }: { label: string } = $props();
let panel: HTMLDetailsElement;
let trigger: HTMLElement;
let input: HTMLInputElement;
let results = $state<SearchResult[]>([]);
let revision = 0;

async function search() {
    const query = input.value.trim();
    const current = ++revision;

    if (!query || !import.meta.env.PROD) {
        results = [];
        return;
    }

    try {
        const engine = await loadPagefind();
        const response = await engine.search(query);
        const matches = await Promise.all(response.results.map((match) => match.data()));
        if (current === revision) results = matches;
    } catch (error) {
        if (current === revision) results = [];
        console.error("Search error:", error);
    }
}

async function focusInput() {
    if (panel.open) {
        await tick();
        input.focus();
    }
}

function closeOutside(event: MouseEvent) {
    if (event.target instanceof Node && !panel.contains(event.target)) {
        panel.open = false;
    }
}

function escapeSearch(event: KeyboardEvent) {
    if (event.key === "Escape" && panel.open) {
        panel.open = false;
        trigger.focus();
    }
}
</script>

<svelte:document onclick={closeOutside} onkeydown={escapeSearch} />

<details class="site-search" bind:this={panel} ontoggle={focusInput}>
    <summary bind:this={trigger}>
        <Icon icon="material-symbols:search" width="18" height="18" />
        <span>{label}</span>
    </summary>
    <div class="search-content">
        <input type="search" bind:this={input} oninput={search} aria-label={label} placeholder={label} />
        {#if results.length}
            <ul class="search-results">
                {#each results as item}
                    <li>
                        <a href={item.url} class="secondary-link">
                            <strong>{item.meta.title}</strong>
                            <span>{@html item.excerpt}</span>
                        </a>
                    </li>
                {/each}
            </ul>
        {/if}
    </div>
</details>
