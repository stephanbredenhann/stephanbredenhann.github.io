# Character art

How a photo becomes a figure made of characters, as on the homepage and in blog posts.

**For a blog post you need none of the scripts here.** Open the post in the admin and choose *Character art*. Everything
happens in your browser; the photo is not uploaded, only the finished characters are.

## The idea

A picture becomes a grid. Every cell gets two numbers: how **light** it is, which picks the character, and how **near** it
is, which puts that character in space. The browser then draws the grid and can turn it.

1. **Cut out the subject.** A small model (MODNet) says per pixel how much belongs to it.
2. **Work out the depth.** Another one (Depth Anything V2) says how near every pixel is. It has no scale, so the nearest
   1 percent becomes 1 and the furthest 2 percent 0.
3. **Average per cell.** A character is two thirds as wide as its line is high. Average over the subject only, or the sky
   leaks in at the edges and leaves a bright rim.
4. **Work out the tone.**
   - *Broad light*: the picture blurred by about 2.4 rows, stretched from its darkest 3 to its brightest 3 percent.
   - *Detail*: how much a cell differs from that blur, divided by it. This brings out hair, wrinkles and eyes in the shade.
   - Far parts a little darker, so an ear stands out from the body behind it.
   - Never quite black inside a cut-out, or parts of it seem to be missing.
5. **Clean up the depth.** Where near meets far, a cell holds a bit of both and would float in between. It goes with the
   side it is closest to. Without this, edges fray as soon as the figure turns.
6. **Choose the characters.** `. , : ; - = + * / < > ( ) { } [ ] ! ? % & # $ @ 0 1 a e s m`, sorted by how much ink each one
   has in the font on the visitor's device. That is measured, not assumed.
7. **Draw.** Far ones first. Each character also blanks out the middle of its cell, so nothing behind it shines through. On
   white paper the tone is turned around: dark parts get the ink.

What went wrong on the way, so it need not again:

- Detail that only looks at its surroundings draws a dark band under a chin. That reads as a double chin. Give faces the
  soft light of the photo itself, see `relight.py`.
- A model of an animal built from egg shapes looks like a toy. A photo with depth does not.
- The compressed version of MODNet (7 MB) loses heads. Use the full one (26 MB).
- About 9 000 characters is right for a figure that fills half a screen. Below 3 000 a face is no longer a face.
- Good photos: one subject, light from one side, plain background, everything in the picture.

## The file

`face.bin`, `elephant.bin` and the `.art` files in posts are all the same: five little-endian 16-bit numbers (columns, rows,
cell width and height in hundredths of a pixel, depth in pixels), then a byte of tone per cell (0 is empty, 1 black, 255
white), then a byte of depth per cell (255 is nearest).

## Where everything is

| | |
|---|---|
| `src/Site.Web/src/art/grid.ts` | steps 3 to 5, as used by the admin |
| `src/Site.Web/src/art/models.worker.ts` | steps 1 and 2, in the browser |
| `src/Site.Web/src/art/show.ts` | steps 6 and 7, for blog posts |
| `src/Site.Web/src/figure/` | steps 6 and 7 with three.js, for the homepage; `shapes.ts` has the shapes that are calculated instead of photographed |
| `src/Site.Api/Art.cs` | draws a piece flat, for share images, feeds and search engines |
| `portrait.py`, `relight.py` | made `face.bin`; use 478 points on the face for true proportions |
| `cutout-and-depth.html`, `animal.py` | made `elephant.bin` |

The Python scripts are kept as they were used, tuned by eye to one photo each. The photos of the portrait are not in this
repository, because it is public.
