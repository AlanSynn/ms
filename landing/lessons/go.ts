// The page at a short address (`go/<word>/`): it goes straight to the app. scripts/build-lessons.ts writes them.
import { escapeHtml } from '../shell';

/** The title is what a message or a class page shows for the link. A browser without script follows the refresh or the link. */
export const renderGoPage = (title: string, href: string) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)} | MotionCraft</title>
<script>location.replace(${JSON.stringify(href)})</script>
<meta http-equiv="refresh" content="0; url=${escapeHtml(href)}">
</head>
<body><p><a href="${escapeHtml(href)}">${escapeHtml(title)}</a></p></body>
</html>
`;
