# Spreadsheet application

Shared rules: `STANDARDS.md` (platform, freedom of means, look and sound §2, finished-product standard §4).
Graphics: image assets may be generated with asset-forge (ComfyUI backend; prefer the MiniMax model) or taken from licensed external sources under `STANDARDS.md` §3. The designer chooses which visuals are generated or sourced assets and which are made in code.

Build a spreadsheet application as a serverless, browser-only app. A person who knows Microsoft Excel or Google Sheets can open their files in it and work without help. The product has its own name and its own look: it does not copy the name, logo or look of another product.

## 1. Files

1. **Open:** Excel workbooks (`.xlsx`, `.xlsm`, `.xls`), OpenDocument spreadsheets (`.ods`), and delimited text (`.csv`, `.tsv`). A Google Sheets document is opened from its exported `.xlsx`, `.ods` or `.csv` file.
2. **What an opened workbook keeps:** all sheets and their order, cell values, formulas, number formats, fonts, fills, borders, alignment, merged cells, column widths, row heights, hidden rows and columns, frozen panes, named ranges, conditional formats, data validation, comments, hyperlinks, charts and pivot tables.
3. **Nothing is dropped silently.** When a file holds something the product does not support, the product opens the rest and shows the user a list of what it left out. A function it does not know keeps its formula text and shows an error value in the cell.
4. **Save:** the workbook saves in the browser, and the user can download it as a file in the product's own format, which keeps everything the product supports, scripts included.
5. **Export:** `.xlsx`, `.ods`, `.csv` (the active sheet) and PDF or print with page setup (orientation, margins, scaling, print area, repeated header rows).
6. **Round trip:** a workbook that is exported to `.xlsx` and opened again shows the same values, formulas, formats, charts and pivot tables.
7. VBA macros in an opened file are never run. The product tells the user that the file holds macros.
8. Text import asks for, or detects, the delimiter, the text encoding and the column types.
9. The user can open several workbooks and switch between them.

## 2. Grid and calculation

1. **Cells** hold text, numbers, dates, times, booleans, errors and formulas, addressed in A1 notation. A sheet has at least 1,048,576 rows and 16,384 columns.
2. **Recalculation:** when a cell changes, every cell that depends on it updates, and no other cell is calculated again. A circular reference is reported and does not hang the product.
3. **References:** relative, absolute and mixed (`A1`, `$A$1`, `A$1`), ranges, whole rows and columns, named ranges, and references to other sheets (`Sheet2!A1`). References adjust when rows, columns or sheets are inserted, deleted, moved or renamed.
4. **References to other workbooks:** a formula can read cells of another workbook that is saved in the product. The value refreshes when the workbook opens and on request.
5. **External data:** the user can import a table from a file or from a URL they enter (CSV or JSON), and refresh it later. This is the only network use in this section.
6. **Dynamic arrays:** a formula that returns several values spills into the neighbouring cells, and reports an error when the cells are not empty.
7. **Error values** match Excel: `#DIV/0!`, `#N/A`, `#NAME?`, `#NULL!`, `#NUM!`, `#REF!`, `#VALUE!`, `#SPILL!`.

## 3. Functions

Function names, argument order, defaults and results match Excel. Where Google Sheets has a function with a different name for the same job, that name also works. The product has at least these functions:

- **Math:** SUM, SUMIF, SUMIFS, SUMPRODUCT, PRODUCT, ABS, ROUND, ROUNDUP, ROUNDDOWN, MROUND, CEILING, FLOOR, INT, TRUNC, MOD, QUOTIENT, POWER, SQRT, EXP, LN, LOG, LOG10, PI, RAND, RANDBETWEEN, SIGN, GCD, LCM, FACT, COMBIN, PERMUT, SIN, COS, TAN, ASIN, ACOS, ATAN, ATAN2, DEGREES, RADIANS, SUBTOTAL, AGGREGATE, SEQUENCE.
- **Statistics:** AVERAGE, AVERAGEIF, AVERAGEIFS, COUNT, COUNTA, COUNTBLANK, COUNTIF, COUNTIFS, MIN, MAX, MINIFS, MAXIFS, MEDIAN, MODE, LARGE, SMALL, RANK, PERCENTILE, QUARTILE, STDEV, STDEV.P, VAR, VAR.P, CORREL, COVAR, SLOPE, INTERCEPT, RSQ, FORECAST, TREND, GROWTH, LINEST, NORM.DIST, NORM.INV, T.TEST, FREQUENCY.
- **Logic:** IF, IFS, AND, OR, NOT, XOR, SWITCH, IFERROR, IFNA, TRUE, FALSE, LET, LAMBDA, MAP, REDUCE, BYROW, BYCOL.
- **Lookup:** VLOOKUP, HLOOKUP, XLOOKUP, LOOKUP, INDEX, MATCH, XMATCH, CHOOSE, OFFSET, INDIRECT, ROW, COLUMN, ROWS, COLUMNS, ADDRESS, TRANSPOSE, FILTER, SORT, SORTBY, UNIQUE, HYPERLINK.
- **Text:** CONCATENATE, CONCAT, TEXTJOIN, LEFT, RIGHT, MID, LEN, FIND, SEARCH, REPLACE, SUBSTITUTE, UPPER, LOWER, PROPER, TRIM, CLEAN, TEXT, VALUE, REPT, EXACT, CHAR, CODE, TEXTSPLIT, TEXTBEFORE, TEXTAFTER, REGEXMATCH, REGEXEXTRACT, REGEXREPLACE.
- **Date and time:** TODAY, NOW, DATE, TIME, YEAR, MONTH, DAY, HOUR, MINUTE, SECOND, WEEKDAY, WEEKNUM, EDATE, EOMONTH, DATEDIF, DAYS, NETWORKDAYS, WORKDAY, DATEVALUE, TIMEVALUE.
- **Financial:** PMT, IPMT, PPMT, PV, FV, NPV, IRR, XNPV, XIRR, RATE, NPER, SLN, DB.
- **Information:** ISBLANK, ISNUMBER, ISTEXT, ISLOGICAL, ISERROR, ISERR, ISNA, ISFORMULA, ISEVEN, ISODD, NA, N, TYPE, ERROR.TYPE, CELL.
- **Database and query:** DSUM, DAVERAGE, DCOUNT, DGET, DMAX, DMIN, and a QUERY function that selects, filters, groups and orders a range.

The formula editor completes function names, shows the arguments of the current function, and colours each reference to match a highlight on the grid.

## 4. Editing

1. Select cells, ranges, rows, columns and several separate ranges, with the mouse, the keyboard and touch.
2. Edit in the cell and in a formula bar. A name box shows and accepts the address or name of the selection.
3. Undo and redo cover every change, for at least 100 steps.
4. Cut, copy and paste, with paste options (values, formulas, formats, transpose). Copy and paste work to and from Excel and Google Sheets through the system clipboard.
5. Fill: drag the fill handle to copy or to continue a series (numbers, dates, weekdays, months, a pattern).
6. Insert, delete, move, resize, hide and show rows and columns. Merge and unmerge cells. Freeze rows and columns.
7. Sheets: add, delete, rename, reorder, duplicate, hide, and set a tab colour.
8. Find and replace, in a sheet or the workbook, with match case, whole cell and regular expression options.
9. Comments on cells, with replies and a resolved state, and hyperlinks in cells.
10. The keyboard shortcuts are the ones that Excel and Google Sheets share (for example movement, selection, edit, copy, paste, undo, bold, fill down, find).

## 5. Formatting and organization

1. **Cell formats:** number formats (general, number, currency, accounting, percentage, scientific, fraction, date, time, text and custom format codes that match Excel), font, size, bold, italic, underline, strikethrough, text colour, fill colour, borders, horizontal and vertical alignment, wrap, rotation and indent.
2. **Format painter**, cell styles and clear formatting.
3. **Conditional formatting:** rules on value, text, date, duplicates, top or bottom items, above or below average and a custom formula; colour scales, data bars and icon sets. Rules have an order and the user can edit it.
4. **Sorting:** by one or more columns, each ascending or descending, with or without a header row.
5. **Filtering:** a filter on a range with choice of values, conditions on text, number and date, and filter by colour.
6. **Tables:** a range can become a table with a header row, banded rows, a total row and structured references.
7. **Data validation:** list (with a dropdown), number, date, text length and custom formula; an input message and an error message; reject or warn.
8. **Templates:** a new workbook starts empty or from a template: budget, tracker, schedule, invoice. Each template is complete and works.

## 6. Analysis and visualization

1. **Charts:** column, bar, stacked column and bar, line, area, pie, doughnut, scatter, bubble, combination (columns with a line), histogram and radar; and sparklines in cells.
2. A chart takes its data from ranges and updates when the data changes. The user can move and resize it, and set the title, axis titles, axis scale, legend, data labels, series colours and gridlines. A chart exports as an image.
3. **Pivot tables:** from a range or a table; fields in rows, columns, values and filters; sum, count, average, min, max; group dates and numbers; subtotals and grand totals; sort and filter; refresh; and a pivot chart.
4. **Goal Seek:** find the input value that gives a target result.
5. **Solver:** minimise, maximise or reach a value in one cell by changing other cells, with constraints.
6. **Statistics tools:** descriptive statistics, histogram, correlation, linear regression and moving average, each writing its result to a range.
7. **Get and transform:** on import, the user can pick columns, set types, filter rows and split columns, and the steps run again on refresh.

## 7. Automation with JavaScript

Scripts do the work that VBA, Office Scripts and Google Apps Script do in other products. The language is JavaScript.

1. **Script editor** in the product, with syntax colouring, error messages with line numbers and a console.
2. **Workbook API:** a documented set of objects for the workbook, sheets, ranges, cells, formats, charts and pivot tables. A script can read and write values, formulas and formats, add and remove sheets, sort, filter, build charts and show a message or a prompt.
3. **Macros:** the user runs a script from a menu, a keyboard shortcut, or a button placed on a sheet.
4. **Custom functions:** a script can define a function that formulas use like a built-in function.
5. **Events:** scripts can run when the workbook opens, a cell changes, the selection changes or a sheet is activated.
6. **Macro recorder:** the product records the user's actions and writes them as a script that the user can read, edit and run.
7. **One undo:** everything one macro run changes is undone in one step.
8. **Safety:**
   - Scripts in an opened file do not run until the user allows them for that file.
   - A script can touch the workbook only through the workbook API. It cannot read other workbooks, browser storage, cookies or the page, and it cannot use the network.
   - A script that runs too long can be stopped, and the product stays responsive while a script runs.
9. Scripts are saved with the workbook. The in-product help documents the API, with an example for each object.

## 8. History and protection

1. **Version history:** the product keeps versions of a workbook automatically and when the user names one. The user can view a version, see what changed, restore it or copy it to a new workbook.
2. **Protection:** lock a sheet, a range or the workbook structure, with an optional password. Locked cells refuse edits and say why. The help states that protection prevents mistakes and is not encryption.
3. **Recovery:** after a crash or a closed tab, the product offers the unsaved work when it opens again.

## 9. Several tabs

A workbook that is open in two or more tabs or windows of one browser stays the same in all of them while the user edits. Each tab shows an edit from another tab within one second, and no edit is lost.

## 10. Assistant (optional for the user)

The product works fully without the assistant.

1. The user turns the assistant on by entering the address and key of a language-model service in the settings. The key stays in the browser. With no service set, the assistant is not shown.
2. The assistant can: write a formula from a description, explain a formula, find the error in a formula, organise a range into a table, write a script from a description, and summarise a selection.
3. The assistant proposes; the user accepts. It never changes the workbook without a confirmation, and every accepted change is one undo step.
4. The product shows what data it will send before the first request, and sends only the cells the request needs.

## 11. Quality

1. **Scrolling** stays smooth at 60 fps on a sheet with 100,000 filled rows and 50 columns.
2. **Recalculation** of 100,000 dependent formulas completes in under one second, and the product stays responsive during a longer one.
3. **Opening** a 10 MB `.xlsx` file shows progress and does not freeze the product.
4. **Correctness:** the product has a conformance test set: for each function in section 3, cases with the results that Excel documents, including error cases and empty arguments.
5. **File tests:** fixture files in each format of section 1 open with the expected content, and round-trip tests prove item 1.6.
6. **Touch:** on a tablet the user can do everything. On a phone the user can view, navigate, edit cells and use the menus.

## Finished product (`STANDARDS.md` §4)

This product must be a **finished product**, not only a working feature set: it meets `STANDARDS.md` §4 (opening, menu, help, settings, exit link, complete experience and input quality).

- **Kind:** an application.
- **Usable:** from the first screen, a user can start a workbook from a template, enter data and formulas, format cells, build a chart and a pivot table, record and run a macro, save, close the tab, open the product again and continue, and export to `.xlsx`, with no page reload during the work.
- The opening state is a workbook, or a choice of recent workbooks and templates. An empty workbook shows a hint of how to begin.
- Settings: locale (decimal separator, date format, currency), default font, recalculation (automatic or manual), autosave and the assistant service.
- The menu links back to the hub (§4.1 item 5).

## Out of scope

- Editing by several people at the same time, accounts, share links and permissions.
- A live connection to Google Drive, OneDrive or another cloud store.
- Running VBA.
- Opening files that are encrypted with a password.
- A data model with relations between tables (Power Pivot).
