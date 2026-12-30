// The page at a short address (`go/<word>/`): it goes straight to the app. scripts/build-lessons.ts writes them.
import { ANY_CARD, classJoinUrl } from '../../shared/classProtocol';
import { escapeHtml } from '../page';
import type { LessonStart } from './lessons';

/** What a start opens in the app, from a page that is `depth` folders below the site root. */
export const appHref = ({ guide, questions }: LessonStart, depth: number, withCard: boolean) => {
  const href = classJoinUrl('../'.repeat(depth), null, { lesson: guide, assessment: questions });
  return withCard ? href : href.replace(`#join=${ANY_CARD}`, '');
};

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
