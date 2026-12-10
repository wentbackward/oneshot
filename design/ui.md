# UI: menus, forms, tables and business applications

The same method applies: a brief, tokens, a reference screen, then
look. A business application has a mood too: precise, calm,
trustworthy, friendly. Decide it.

## Hierarchy

On each screen, one thing is most important. Make it the strongest by
size, weight, colour or position. Then a second level, then the rest.

- One primary action for each screen, in the accent colour. Other
  actions are quieter (an outline or plain text).
- Titles are clearly larger than body text. Use the type scale.
- Use quiet text colour for secondary information, not a smaller size
  alone.

## Space and alignment

- Space groups things. Items that belong together are close. Groups
  are farther apart. Use the spacing scale.
- Align everything to a few vertical lines. Uneven left edges look
  careless.
- Text lines of 45 to 75 characters are easy to read. Limit the width
  of text blocks.
- Prefer space to lines and boxes. Too many borders make a screen
  heavy.

## Every state

Design all states of each control: normal, hover, focus, pressed,
disabled. Design all states of each screen:

- **Empty**: no data yet. Say what will appear here and how to start.
- **Loading**: show that work is in progress.
- **Error**: say what happened and what the user can do, in plain words.
- **Full**: many rows, long names, large numbers. Text must not
  overflow or cut without a sign.

## Forms

- A visible label for each field, above the field.
- Show an error next to its field, in words, not only in colour.
- Mark the format the field needs before the user types.
- Keep the user's input when there is an error.

## Tables and data

- Align text left and numbers right. Use tabular figures.
- Make the header different from the rows. Keep row height regular.
- Decide the density: compact for expert tools, loose for casual use.
- A chart uses the palette. Do not rely on colour alone: add labels.

## Menus in a game or an experience

- The menu belongs to the world: same fonts, colours, shapes and
  sounds as the product.
- A menu over a running scene needs a dim layer between them, so the
  text is readable.
- The selected item is obvious. Moving the selection gives feedback
  (motion and a quiet sound).

## Access

- Every control works with the keyboard. Focus is always visible.
- Controls on a touch screen are at least 44 px in each direction.
- Text contrast follows `tokens.md`. The minimum font size is 14 px.
- Use real buttons and links, so assistive software can read them.

## Responsive layout

Check each screen at a desktop size and a phone size. On a narrow
screen, stack columns, keep the primary action in reach, and do not
let anything overflow sideways.
