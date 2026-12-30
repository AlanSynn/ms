# Ready lessons

A ready lesson is a start (`?lesson=`), a set of questions (`&assessment=`) and pages to print. A teacher chooses one and has
an address for the board and the paper for the class. A lesson lives in its link and on its pages, and no server knows about
it, so it works for a class with files only as well as in a [class space](class-space.md).

## Where a lesson lives

| What | Where |
|---|---|
| The list | `READY_LESSONS` in `landing/lessons/lessons.ts`. The home page, Today's lesson on the teacher page, the lesson's page and the short addresses all read it |
| The pages to print | one file for each lesson beside the list (`gears.ts`, `wave.ts`, …), named in `sheets.ts`. `paper.ts` has what they are made of |
| The lesson's own page | `landing/lessons/page.ts`, with `client.ts` for its addresses, Copy link and Print pages, and `lesson.css` behind the home page's styles |
| Pictures of the app | `pictures.ts`. `scripts/capture-landing-images.ts` takes them ([Recapture pictures](landing-page.md#recapture-pictures)) |
| The build | `scripts/build-lessons.ts`, which `scripts/build-landing.ts` calls |

## Addresses

| Address | Opens |
|---|---|
| `lessons/<id>/` | The lesson's page. `#card` shows it for a class whose groups have cards |
| `go/<word>` | The lesson in the app, for a class without group cards |
| `go/<word>/card` | The Group card dialog, then the lesson. Only a build with the class space has it |
| `lessons/`, `go/` | The list on the home page |

- **A word never changes and never goes away.** It is on paper in classrooms. `tests/lessons.test.ts` lists the words.
- **Two addresses, because the address is all that the app knows.** With cards, the app has to ask for the card before the
  guide opens, or the group starts outside its class. Without cards, that dialog would be a dead end.
- A start with `cardless` never asks for a card. At a station people come and go, and two devices that started the same guide
  with one card would share its project.
- The page at a short address only goes on to the app, also without script. Its title is the name of the lesson, which a
  message or Google Classroom shows for the link. The short address has no `#`, which some sites drop from a link.

## Add a lesson

1. Add it to `READY_LESSONS`: what students do, the time, what to gather, its start with a new word, and its pages. The guide
   has to be one that students can choose, and the set one that the app has.
2. Write its pages with the blocks in `paper.ts` and name them in `sheets.ts`. A page that is missing does not compile.
3. Let `tests/lessons.test.ts` work out every number and every answer on the pages from the app's own functions.
4. Let `tests/browser/lessons.spec.ts` go through the pages in the app, step by step.
5. Print every page from Chrome and from Safari and look at the paper.

## Write the pages

- A student page is one sheet. It starts with the address and ends with something that the group says or hands in.
- A step says what the app does today. Write what stands on a button with `ui('Fit')`: it prints bold, a browser that
  translates the page leaves it in English like the app, and the browser test looks for it in the app.
- `byCard` holds the two ways to open the lesson, with and without group cards.
- The teacher card says what to do when the bell rings early, gives the answers, and says what to listen for.
- Names stay on paper. No step takes a photo of students or of their build. Nothing claims that students learn more, and a
  lesson says that no class has tried it until one has.

## Check a lesson

- `bun tests/lessons.test.ts` stops a lesson without its page and one whose guide or set does not exist. It works out the
  answers on the teacher cards. After a build it also looks for every address.
- `tests/browser/lessons.spec.ts` prints each lesson's page and counts the sheets. Then it opens each lesson at its short
  address, as a class does, follows the steps, and ticks off every name that `ui` prints. A button that got another name in
  the app fails here until the page says the same.
- After a change to Foundry's look, take the pictures again. The numbers in them find their places by themselves.

## Print

One button prints exactly the sheets, black on white, on Letter paper. Safari needs four things that Chrome does without:

- It prints no background of an element. A number in a circle is an outline, and the marks in a picture are part of it.
- It makes the type larger when the sheet is narrower than the paper. So a sheet is 8.5 in wide and has its margins inside.
- It adds an empty sheet after one that is a flex box. So a sheet is a plain block.
- It pushes a line near the end of a sheet down when a grid holds it. So things side by side are flex boxes.
