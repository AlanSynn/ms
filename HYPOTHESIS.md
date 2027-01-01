# Hypotheses

What we believe about classrooms and can be wrong about. Change this page when a class, a teacher or a measurement says
something new.

What we know from classes comes from an earlier version: 129 students in four classes (grades 6 and 8) at two schools,
three or four periods for each project, with three teachers. No class has used the current version yet. The rest is our
own testing.

## Open

- **A teacher can run a lesson from the home page alone,** without training or setup. Nobody outside has tried it.
  Wrong if a teacher needs our help before the first lesson, or drops a part because preparing it takes too long.
- **Students do better when they start from a guide than from nothing.** Teachers asked for one clear start in July 2026.
  Wrong if students print the guide as it came, or cannot make a motion of their own afterwards.
- **Students understand a mechanism when its meaning is shown while they use it,** so it is part of choosing, fitting and
  building. Wrong if they build a working model and cannot say what drives what.
- **A printed card is enough for a group to find its work again,** without student accounts. Our tests pass, and the
  class space is open since 2026-12-22. Wrong if lost, swapped or unreadable cards cost a class its time.
- **A design can be built with the kit a teacher already has,** as a scaled copy. The app does it for LEGO Technic,
  DazzLinks and kits that teachers describe, but nobody has built one on a bench. Wrong if a real build does not follow
  the path on the screen. One LEGO beam leaves the torso two free holes for 4 of the 50 four-bars below and for no gear
  linkage: with the others somebody has to hold it (December 2026).
- **The parts can follow what a student draws.** On 50 drawn motions of five body parts (swings, lines, circles, loops), a
  four-bar from our links stays within 15 mm of the line on 46 with the 15×15 board and on 43 with the 12×12 board. With a gear
  linkage as well it is 49 and 44, and the rest stay within 20 mm. Figure eights stay hard: on the two boards together five of
  ten, and one without the gear linkage (December 2026). The part sits at a joint or in a hole of the middle link. Wrong if
  students often read "Up to 20 mm off your path", or if a model that they built misses the line on the screen.
- **Children like a loud canvas.** We chose the rainbow colors for them and computed contrast and color blindness, but no
  student has seen them. Wrong if they find it childish, or look at the colors instead of the motion.
- **School computers are fast enough,** and so are old tablets. Measured only in browsers on a Mac that we slowed down: at a
  sixth of its speed a guide is ready after 0.4 seconds, at a twelfth after 0.8, and playback keeps up. Wrong if drawing or
  playing stutters on a real Chromebook, tablet or old computer even after the preview has lowered its resolution, or if
  one of them cannot open the app at all.
- **A lesson survives a lost connection.** Tests switch the site off in Chromium and WebKit. Wrong if a school's network
  or filter breaks it in a way that we did not think of.
- **Several students can work in one project at the same time** without getting in each other's way, each at another step or
  piece. On one Mac a change shows at the other computer after about 50 ms, and at a sixth of its speed one change a second
  makes two or three frames in ten seconds longer than 50 ms (January 2027). Where a filter lets no WebSocket through, plain
  requests take its place within three seconds, tried only on networks that we imitated. No class has tried it. Wrong if
  students undo or overwrite each other, or if the filters of many schools block or delay those requests too, so that groups
  fall back to one computer at a time.

## Did not hold

- Guides and free exploration side by side at the start: teachers wanted students to see a working result first
  (July 2026).
- A panel of its own for what a mechanism means: teachers did not find it (July 2026).
- A saved file as the only way to continue: it does not help when a member is absent or works at home, and Safari may
  delete a site's storage after seven days without a visit. The class space came from this (December 2026).
- A model in the browser that turns a picture into a character: 136 MB for every computer (removed in August 2026).
- A gear linkage with nothing between its two gears: no part turned the second gear, so nobody could build what the screen
  showed (December 2026).
- Links pinned only in their end holes: four-bars for 6 of the 50 motions above on the 15×15 board and 4 on the 12×12
  board. Up to 0.0.24 the app found not even these: it followed a swing one way, as if the mechanism never came back
  (December 2026).
- The part only at the two joints of the middle link: four-bars for 36 of the 50 motions on the 15×15 board and 27 on the
  12×12 board, because a joint draws only a circle or an arc (December 2026).
- The two fixed pins in any two holes instead of one row or column: twelve times the search, for 5 more of the 50
  (December 2026).

## Not tried on the real thing

A real iPad and a real Chromebook, a school's network, working together over the internet, Safari and Firefox with the class space, a printed card in front of
a camera, and whether Google Classroom keeps `#join=card` at the end of a link.
`docs/tablet-support.md` says what to look at on an iPad, and `docs/kit-pilot.md` what to measure on a bench.
