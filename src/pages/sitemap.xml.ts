// sitemap.xml: every page of the site (the build lists them from the content collections, like the pages themselves).
import { getCollection } from 'astro:content';
import type { APIRoute } from 'astro';

export const GET: APIRoute = async ({ site }) => {
  const base = import.meta.env.BASE_URL;
  const paths = ['', 'explore/', 'learn/', 'datasets/', 'credits/'];
  for (const a of await getCollection('articles')) paths.push(`learn/${a.id.replace(/^\d+-/, '')}/`);
  for (const d of await getCollection('datasets')) paths.push(`datasets/${d.data.id}/`);
  const urls = paths.map((p) => `  <url><loc>${new URL(`${base}${p}`, site).href}</loc></url>`).join('\n');
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
    {
      headers: { 'Content-Type': 'application/xml' },
    },
  );
};
