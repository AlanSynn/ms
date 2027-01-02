// 404.html: what an address without a page shows. It stands in for any address, so its links start at the site's base. Its
// headers are those of that address, so the page itself keeps out the statistics script that Cloudflare can add.
import { renderSitePage, type Site } from './shell';

export const renderNotFoundPage = (site: Site, root: string) => renderSitePage({
  title: 'Page not found', description: 'This address has no page.', site, root, head: `<meta name="robots" content="noindex">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'">`,
  main: `<section class="section page-top">
<div class="inner">
<h1>Page not found</h1>
<p class="section-lead">Check the address, or start from the <a href="${root}">home page</a>.</p>
</div>
</section>`,
});
