Sample post for the demo. The portrait on the homepage is not a video or a 3D scan. It is a photo, turned into text that knows how far away it is.

## From photo to depth

A small model looks at the photo and guesses, for every pixel, how near it is. The nose comes out nearest, the ears further back. The photo is then cut into a grid, and every cell keeps two numbers: how bright it is and how deep.

That file is 48 kB, less than most photos.

## From depth to characters

Every cell becomes one character. Which one depends on how much ink it needs, so the characters are weighed first:

```js
const weighed = characters
    .map((c) => ({ c, ink: pixelsFilledBy(c) }))
    .sort((a, b) => a.ink - b.ink);
```

A dot is nearly nothing. An `@` is nearly a full square.

> Nobody tells the characters what a face is. Each one only knows its own place.

## Everything else is the same text

| Shape | Made of |
| --- | --- |
| The road | Bricks in a herringbone bond |
| The QR code | The address of this site |

Scroll, and the characters fly to their next place. The [flight radar](/radar/) gets a radar, for example.
