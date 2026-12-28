# Help inside the app

Three surfaces sit in the frame around the work, outside the project and its Undo: **Find a feature** shows where a control
is, **What's new** tells what changed, and **Feedback** sends a report.

## Find a feature

`utils/featureDestinations.ts` maps the words that students use to controls. Commands bring their names from
`utils/appCommands.ts`, and `data-feature-id` marks a control on the page.

- Choosing a result opens the menu or section, moves the focus to the control and outlines it for a moment. It never presses
  the control.
- A new destination names a control that exists and follows its rules for when it is available. Hidden and developer
  commands never appear.
- Each destination brings cases for `tests/feature-search.test.ts`: other words for it, a typo, half a word.
- What someone types stays on the device. When nothing fits, the text can become a draft in Feedback.

## What's new

It is written for students. An entry has one to three highlights, and each shows one change that they can see:

- a title of at most 60 characters that names the control or the result: `Open your project`;
- one sentence of at most 180 characters that says what they can do now;
- a real screenshot of just that control or result in the running app, without a student's work in it;
- Show me, when there is a place to go. It works like a result in Find a feature.

Internal work, "improvements" and promises stay out. To add an entry:

1. Write it in `utils/releaseNotes.ts` with the version in `package.json`, and add its id and version to
   `utils/releaseNoteIndex.ts`. The start of the app reads only the index.
2. Capture the picture from a production preview with a project made up for it. Save it as a PNG in `public/release-notes/`
   and give its `size`, so that the page holds its place while it loads.
3. Look at it in What's new, in a wide and in a narrow window. The picture, its `alt` text and the sentence have to agree.
4. Run `bun run test:support` and `bun run test:bundle-budget`. They check the form, not whether the sentence is true.

A published entry stays as it is. The history shows every entry up to the running version, newest first, and only the newest
one that was not seen opens by itself. What was seen is remembered for the browser (`motionsmith.releaseNotes.viewed.v1`),
not for a student. A browser that remembers nothing is here for the first time: no entry opens, no picture is downloaded,
and the newest entry counts as seen, so the next release is the first news. Four early highlights have no picture;
`tests/student-support.test.ts` names them, and that list does not grow.

## Feedback

- The screenshot is taken on the device, before the form covers the view. The student sees it, can remove it, and can send
  the text alone.
- `Posted publicly. Leave out names.` stands beside Send, and nothing is sent before Send.
- A draft stays when the form closes. When it is not known whether a report arrived, the app offers Check status and never
  sends it again by itself.
- The screenshot copies what is on the screen into one PNG. Safari adds metadata to such a file, which the app removes
  before it sends, because the relay refuses it.

[Feedback relay](feedback-relay.md) describes the server side.
