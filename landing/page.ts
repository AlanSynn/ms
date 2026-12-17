// Renders the static teacher landing page that sits beside the app at the site
// root. Pure: content and CSS in, one HTML document out; scripts/build-landing.ts
// writes it to dist/index.html. Links are relative so the same page works at
// https://alansynn.com/ms/ and at the root of another site.

// Query keys the app reads. A link that carries one was meant for the app, which
// lived at the site root before the landing page took that address, so the page
// hands the whole query to app/ before it renders.
export const LANDING_FORWARDED_QUERY_KEYS = ['lesson', 'assessment', 'assessmentKey', '_rs', '_ms_boot_retry'] as const;

export const APP_HREF = 'app/';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ESCAPES[character]);

export const landingForwarderScript = () =>
  `(function(){var p=new URLSearchParams(location.search);if(${JSON.stringify(LANDING_FORWARDED_QUERY_KEYS)}.some(function(k){return p.has(k)}))location.replace(${JSON.stringify(APP_HREF)}+location.search+location.hash);})();`;

export type LandingPageInput = {
  version: string;
  css: string;
};

export const renderLandingPage = ({ version, css }: LandingPageInput) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>${landingForwarderScript()}</script>
<title>MotionCraft for classrooms</title>
<meta name="description" content="Students draw a motion, fit a linkage or gears that makes it, and print the parts to build it from cardboard.">
<meta name="color-scheme" content="light">
<link rel="icon" type="image/png" href="landing/icon.png">
<style>${css}</style>
</head>
<body data-motioncraft-landing="${escapeHtml(version)}">
<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header">
<a class="brand" href="./"><img src="landing/icon.png" alt="" width="32" height="32"><span>MotionCraft</span></a>
</header>
<main id="main">
<section class="hero" aria-labelledby="hero-title">
<h1 id="hero-title">Make a character move, then build it</h1>
<p class="lead">MotionCraft is a browser workbench for classrooms. Students draw the motion they want, fit a linkage or gears that makes it, and print the parts to cut and build.</p>
<p class="actions"><a class="button primary" href="${APP_HREF}">Open MotionCraft</a></p>
</section>
</main>
<footer class="site-footer"><p>MotionCraft v${escapeHtml(version)}</p></footer>
</body>
</html>
`;
