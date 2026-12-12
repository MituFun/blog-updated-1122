<script lang="ts">
import { onMount } from "svelte";
import I18nKey from "../i18n/i18nKey";
import { i18n } from "../i18n/translation";
import { getPostUrlBySlug } from "../utils/url-utils";

interface Post {
	slug: string;
	data: {
		title: string;
		tags: string[];
		category?: string | null;
		published: Date;
	};
}

export let sortedPosts: Post[] = [];

function groupByYear(posts: Post[]) {
    const byYear = new Map<number, Post[]>();

    for (const post of posts) {
        const year = post.data.published.getFullYear();
        if (!byYear.has(year)) byYear.set(year, []);
        byYear.get(year)?.push(post);
    }

    return Array.from(byYear.entries()).sort(([yearA], [yearB]) => yearB - yearA);
}

let groups = groupByYear(sortedPosts);

onMount(() => {
    const params = new URLSearchParams(window.location.search);
    const tags = params.getAll("tag");
    const categories = params.getAll("category");
    const uncategorized = params.get("uncategorized");

    if (tags.length || categories.length || uncategorized) {
        groups = groupByYear(sortedPosts.filter(({ data }) =>
            (!tags.length || data.tags.some((tag) => tags.includes(tag))) &&
            (!categories.length || (data.category && categories.includes(data.category))) &&
            (!uncategorized || !data.category),
        ));
    }
});

function formatDate(date: Date) {
    const month = (date.getMonth() + 1).toString().padStart(2, "0");
    const day = date.getDate().toString().padStart(2, "0");
    return `${month}-${day}`;
}
</script>

<div class="archive-list">
    {#each groups as [year, posts] (year)}
        <section class="archive-group">
            <header>
                <h2>{year}</h2>
                <p>{posts.length} {i18n(posts.length === 1 ? I18nKey.postCount : I18nKey.postsCount)}</p>
            </header>
            <ul>
                {#each posts as post (post.slug)}
                    <li>
                        <a class="archive-row secondary-link" href={getPostUrlBySlug(post.slug)}>
                            <time datetime={`${year}-${formatDate(post.data.published)}`}>{formatDate(post.data.published)}</time>
                            <span class="archive-post-title">{post.data.title}</span>
                            <span class="archive-tags">{post.data.tags.map((tag) => `#${tag}`).join(" ")}</span>
                        </a>
                    </li>
                {/each}
            </ul>
        </section>
    {/each}
</div>
