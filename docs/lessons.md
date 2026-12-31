# Ready lessons

A ready lesson is a start (`?lesson=`), a set of questions (`&assessment=`) and pages to print. A teacher chooses one and has
an address for the board and the paper for the class. A lesson lives in its link and on its pages, and no server knows about
it, so it works for a class with files only as well as in a [class space](class-space.md).

## Where a lesson lives

| What | Where |
|---|---|
| The list | `READY_LESSONS` in `landing/lessons/lessons.ts`. `lessons/`, the home page (three of them), Today's lesson on the teacher page, the lesson's page and the short addresses all read it |
| The pages to print | one file for each lesson beside the list (`gears.ts`, `wave.ts`, …), named in `sheets.ts`. `paper.ts` has what they are made of |
| The lesson's own page | `landing/lessons/page.ts`, with `client.ts` for its addresses, Copy link and Print pages, and `lesson.css` behind the styles that all pages share |
| The page of all lessons | `landing/lessons/list.ts` |
| Pictures of the app | `pictures.ts`. `scripts/capture-landing-images.ts` takes them ([Recapture pictures](landing-page.md#recapture-pictures)) |
| The build | `scripts/build-lessons.ts`, which `scripts/build-landing.ts` calls |

## Addresses

| Address | Opens |
|---|---|
| `lessons/<id>/` | The lesson's page. `#card` shows it for a class whose groups have cards |
| `go/<word>` | The lesson in the app, for a class without group cards |
| `go/<word>/card` | The Group card dialog, then the lesson. Only a build with the class space has it |
| `lessons/` | All lessons, and how to run a class |
| `go/` | Goes on to `lessons/` |

- **A word never changes and never goes away.** It is on paper in classrooms. `tests/lessons.test.ts` lists the words.
- **An address is right however somebody types it.** `/Go/Gears`, `/gears` and `/Gears/card` lead to `go/gears/`. That is a rule in
  Cloudflare, which lists the words ([deployment](deployment.md#rules-in-front-of-the-site)): a new word goes there too.
- **Two addresses, because the address is all that the app knows.** With cards, the app has to ask for the card before the
  guide opens, or the group starts outside its class. Without cards, that dialog would be a dead end.
- A start with `cardless` never asks for a card. At a station people come and go, and two devices that started the same guide
  with one card would share its project.
- The page at a short address only goes on to the app, also without script. Its title is the name of the lesson and of the
  class, which a message or Google Classroom shows for the link. The short address has no `#`, which some sites drop from a link.

## Add a lesson

1. Add it to `READY_LESSONS`: what students do, the time, what to gather, its start with a new word, and its pages. The guide
   has to be one that students can choose, and the set one that the app has.
2. Write its pages with the blocks in `paper.ts` and name them in `sheets.ts`. A page that is missing does not compile.
3. Let `tests/lessons.test.ts` work out every number and every answer on the pages from the app's own functions.
4. Let `tests/browser/lessons.spec.ts` go through the pages in the app, step by step.
5. Print every page from Chrome and from Safari and look at the paper.

## A lesson of several classes

"From me to us" (`us`) is one lesson with three classes. Each class is a start of its own in `starts`, with a word for its
address and a `title` that begins with its number. The teacher page then has a field Today that lists the classes, and the
lesson's page has an address for each.

- A start without `guide` opens no guide: the group goes on with its project, from its card or from a file.
- The first class of `us` is `cardless`. Everybody makes a motion of their own there, and with the card in the address the
  app would lead the second student on a device to the project of the first. They save it to the group at the end.
- The pages say how the work gets from one class to the next in both ways: with the group's card, or as files in a folder of
  the group.
- The teacher card has a column for each class: what to print and to gather, what students do, what to ask, and what is
  enough when the bell rings early.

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
- `bun run test:browser:class` runs the same file on a build with the class space. There it prints the pages for groups with
  cards too, and goes through the three classes of `us` with a card, up to the teacher who prints the pieces of a group.
- After a change to Foundry's look, take the pictures again. The numbers in them find their places by themselves.

## Print

One button prints exactly the sheets, black on white, on Letter paper. Safari needs four things that Chrome does without:

- It prints no background of an element. A number in a circle is an outline, and the marks in a picture are part of it.
- It makes the type larger when the sheet is narrower than the paper. So a sheet is 8.5 in wide and has its margins inside.
- It adds an empty sheet after one that is a flex box. So a sheet is a plain block.
- It pushes a line near the end of a sheet down when a grid holds it. So things side by side are flex boxes.
