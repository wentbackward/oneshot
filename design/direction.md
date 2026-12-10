# Choosing a design direction

## Why the brief comes first

A model that starts with code uses its habits. The habits are the same
in every product: a dark navy background, one gold or purple accent, the
system font, round corners, soft glow, a short beep. A product made from
habits looks like every other generated product.

A brief replaces habit with a decision. Make it before any code. Its
size depends on the product: a few lines are enough for a small one. The
PRD leads: keep what the PRD decides, and decide only the rest.

## How to write the brief

Answer these four questions in a few lines each.

1. **Who uses it, and in what state of mind?** "A person who has five
   minutes and wants to think" leads to a different product than "a
   person who wants fast action".
2. **What is the mood?** Use two or three plain words: calm, tense,
   playful, precise, warm, cold, heavy, light.
3. **What is the reference world?** Name one concrete thing from the
   real world: a place, a period, a material, a craft or an object.
   Examples of the kind of answer: a paper board game from the 1970s; a
   workshop with brass tools; a deep-sea research station; a printed
   railway timetable; a rainy night street with shop signs. The
   reference world gives you colours, shapes, textures, type and sounds
   that belong together.
4. **What is it not?** Name three things you reject. For example: "not
   neon, not glossy, not cute". This stops the drift back to habit.

**The test:** can you move the brief to a different product without a
change? If yes, the brief is too general. Write it again.

## From the brief to the parts

Take each part of the direction from the reference world.

- **Colour.** Which colours does that world have? Take them from its
  materials and its light. Choose one dominant colour, one or two
  supporting colours and one accent. See `tokens.md`.
- **Type.** Which lettering does that world use? Engraved, stencilled,
  hand-drawn, typewritten, a modern sign? Choose a display font for
  titles and a plain font for reading. Fonts must have an open licence
  and live in the sandbox (`STANDARDS.md` §3). The system font is a
  valid choice only when the brief gives a reason.
- **Shape.** Sharp or round corners? Thick or thin lines? Flat, or with
  depth? Pick one answer and use it everywhere.
- **Motion.** How do things move in that world? Heavy and slow, light
  and quick, mechanical, organic? See `motion.md`.
- **Sound.** What does that world sound like? Wood, metal, glass,
  water, electronics? See `sound.md`.

## A PRD with themes

When the PRD asks for several themes, write one brief for the product
and one short reference world for each theme. The themes share the
layout, the type scale and the motion. They differ in palette, texture
and sound timbre. Give each theme its own set of colour tokens with the
same names.

## Check the direction early

Build the reference screen (the main screen of the product, with real
tokens and real content) before feature work. Capture it and compare it
with the brief. Ask:

- Does a stranger see the mood in two seconds?
- Does the screen look like the reference world, or like a default
  web page?
- Is it clear what is most important on the screen?

If an answer is no, change the tokens now. It is cheap now and costly
later.
