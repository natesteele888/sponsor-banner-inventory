# Board sponsor sheet: LYBS > Create sponsor PDF

A script that lives inside the board's sponsor sheet. It adds a **LYBS** menu
with **Create sponsor PDF**. One click reads the sheet as it is right now,
builds the three-page board-meeting summary and emails the PDF to the person
who clicked. It sends to nobody else and changes nothing on the sheet.

- Page 1: paid, owed, pledged and still-waiting totals, then business names
  (paid with info packet back, paid with packet not back, signed up and not
  paid), with levels only.
- Page 2: contacted with no answer yet, by town (Lunenburg, Fitchburg,
  Leominster, nearby towns, town not on file), each with a box to initial.
- Page 3: not reached yet, then walk-ins, with the same boxes.

Which list a business is on comes from its Status cell. "Packet back" means
it is on the Packets tab of the "LYBS Sponsor Info Packets" sheet, found by
name (or a `PACKET_SHEET_ID` Script Property).

## Set up (once)

1. Open the sponsor sheet, then Extensions > Apps Script.
2. Paste `SponsorPdf.gs` into a file of that name. In Project Settings, tick
   "Show appsscript.json", and paste `appsscript.json` over it. Save.
3. Reload the sheet. Click LYBS > Create sponsor PDF. Google asks once to
   allow it: Continue, pick your account, Allow.

It reads the sheet, reads the packets sheet, and sends email as you, to you.
No sheet id, address or sponsor is written in these files.

Test: `node tests/sponsorpdf.test.js` (made-up names only).
