# Lesson links: a card is the group, a link is today's lesson

Status: accepted by the owner on 2026-12-25. Adds to [Class space](2026-12-18-class-space.md) and [Public class space](2026-12-19-public-class-space.md).
Rule and protocol: [Class space](../class-space.md#lesson-links).

## Context

A group card opened a dialog with a code field and a list of the group's projects. In the first class the list was empty, so a group that had just joined had to close the dialog, find Getting Started, open a guide, and then press Save to group. Each device did that for itself, so one group ended up with two copies of the same guide. A teacher who wanted every group in the same guide, with the same questions, had no way to say so.

The app also replaced a browser backup that nobody had opened without asking. On a shared classroom computer that backup is often another student's work.

Putting the guide on the printed card was the other way to start a class. A card is printed once and lasts a term; the lesson changes every week.

## Decision

1. **The card names the group, the link names the lesson.** A card's QR code can stay the same all term. Today's link is `app/?lesson=<guide id>&assessment=<set>#join=card`, the same for every group, and holds no code. A start card prints the first lesson's link with the group's code in it.
2. **The server learns nothing.** What a link starts is in the address. The Worker stores no assignment, and the teacher page keeps none.
3. **The dialog decides, then the guide opens.** The app reads the class link first. The Group card dialog offers what applies: save, continue, start, recover, in that order, with the first as its one primary action. Closed without a choice, or without a connection, the link works as a plain lesson link.
4. **An untouched guide is not work.** Every edit advances a project's revision, so a guide at revision 0 holds nothing of a student's. It is never asked about, never kept as a separate version, and never counts as work to save. A version from the class always counts as work, since someone saved it.
5. **Two starts, one project.** A start sends the project ids its device has seen. If another device of the group started the same guide a moment ago, that project comes back instead of a second one. A device that lost the race with only the untouched guide opens the group's version; a device with edits keeps them as its own version, as after any race.
6. **A backup is offered, never first, and never lost.** On a shared device it may be someone else's. Recovering it does not add it to the group. Anything that would replace an unopened backup that holds work asks first and downloads a recovery copy, in every build. Work the class already has needs no question.
7. **One group's work stays its own.** A link between a local project and its group project survives leaving the group or joining another, so the app knows whose work it is. Another group is never offered it, and switching first sends waiting changes to their own group.
8. **Questions follow the visit.** A question set in today's link shows on every project opened in that visit; a card's set applies only to the guide the card names.

## Consequences

- A guide that a link names must be enabled in the app that opens it. Unknown and disabled ids are ignored, so an old link still opens the group.
- After the class space page reads a card's code, the address keeps `#join=card` when it names a lesson. A reload asks for the group again; the code itself is never in the address or the browser history.
- A class save does not hold the question set, so a link's questions add no version, and a member who opens the project without the link sees the usual ones.
- A device that never joined a group still makes no class request, also with today's link: the code field asks nothing of the server until Join.

## Rejected alternatives

| Alternative | Why not |
| --- | --- |
| The guide on every printed card | The card would be out of date after one lesson, and reprinting signs nobody out but costs the teacher every week. |
| Store the class's lesson on the server | It needs an assignment model, a schema change, and a request before a student joins. The address says the same thing. |
| Open the guide first, ask about the group later | The guide would replace the browser backup, and the group's own project would come second. |
| Merge two starts on the server | Versions are never merged (2026-12-18). |
| Offer the backup first when it is newer | On a shared computer the newest backup is the last class's. |
