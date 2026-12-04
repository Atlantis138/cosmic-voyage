import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

// docs/ARCHITECTURE.md §6: one registry file per dataset drives the viewer's data URLs, the dataset pages and the
// credits page.
const datasets = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/datasets' }),
  schema: z.object({
    id: z.string(),
    title: z.string(),
    kind: z.enum(['measured', 'derived', 'illustrative']),
    scales: z.array(z.string()),
    order: z.number(),
    data: z.object({ version: z.string() }).optional(),
    summary: z.string(),
    sources: z.array(z.object({ cite: z.string(), url: z.string(), license: z.string() })),
  }),
});

const articles = defineCollection({
  loader: glob({ pattern: '*.mdx', base: './src/content/articles' }),
  schema: z.object({
    title: z.string(),
    order: z.number(),
    rung: z.string(),
    summary: z.string(),
    /** a view of the viewer to open from the article */
    view: z.string().optional(),
  }),
});

export const collections = { datasets, articles };
