---
name: relocation-research
description: Research whether a job that names a city makes business sense as a move for BAM. Use when a posting names a city, an office, a hybrid schedule or a residence requirement, when a packet's location line is anything but remote U.S., or when BAM asks whether a move makes business sense. Writes the figures and the blanks; the verdict is BAM's.
---

# Relocation research

The posting names the city; the sources give the city's figures; BAM supplies his own and decides. This skill
produces one file per posting that lays the figures side by side with `[BAM]` blanks where only he knows the number.
It never decides for him and never states or guesses where he lives today.

Provenance: the criteria are the ones the Thread AI dossier used for New York
(`plans/job-prep/2026-12-03-thread-ai-dossier.md`, sections 9 to 12), named by BAM on 2026-12-17 (witus task 188,
decision 2: "use same criteria for moving to NYC for Thread AI job"). The worked example for nine postings and four
cities is `plans/job-prep/2026-12-17-relocation-research.md`; its section 1 table maps each criterion to its dossier
line. Read that section once before the first run.

## Inputs

- The posting URL or the packet id (`plans/job-prep/packets/<id>-*/notes.md` holds the link). Prefer the employer's
  applicant-tracker API: Ashby `https://api.ashbyhq.com/posting-api/job-board/<slug>?includeCompensation=true`,
  Greenhouse `https://boards-api.greenhouse.io/v1/boards/<slug>/jobs/<id>?questions=false`, Lever
  `https://api.lever.co/v0/postings/<slug>/<id>`.
- The record: `plans/job-prep/CLAUDE-anthony-mcdonald-verified-record.md` (v3.8 or later; relocation and travel lines).
- The rubric: `plans/job-prep/2026-09-14-job-fit-rubric.md` (G1 hub list, C5 location and schedule).
- If the city is one of San Francisco, the Bay Area outside SF, Austin or New York City, the 2026-12-17 research file
  already holds its figures; re-fetch only what is older than 60 days (rents monthly, tax schedules yearly, statutes
  when a session finds a change).

## Steps

1. **Quote the posting.** Fetch it from the ATS API with the User-Agent below. Record the fetch time to the minute
   with its zone. Copy verbatim: the location fields (location, secondary locations, workplace type, remote flag) and
   every sentence in the text about location, office, hybrid days, residence, relocation assistance, travel and pay.
   Where the posting writes a range with a dash, write "to". Done when every sentence that mentions a place or a
   schedule is in the file with quotation marks and nothing about location is paraphrased.
2. **Name the criteria.** List K1 to K11 from the research file's section 1 in a table with the dossier line each
   came from. Done when the eleven are present and none has been reworded.
3. **Fill the city.** For the city the posting names, gather the data points in `reference/city-sources.md`, in that
   order, each with its source and the date on the source. Primary sources first (tax authorities, statutes or the
   state attorney general's summary when the statute site refuses, BEA, airport authorities, league and conference
   sites, state and city film offices, a rent index that publishes its method). Quote two rent indexes and say what
   each measures. Done when every data point has a figure with a citation or a line in section 4 saying why not.
4. **Write the business-sense line** from the research file's section 1, with the posting's figures filled in and a
   `[BAM: ...]` blank for each of his: rent paid today, state and city tax paid today, non-rent monthly spend, months
   of thin crew pay after a move, crew, brand-ambassador and acting income by month, the card payment the pace test
   protects. Done when the line reads as arithmetic BAM can finish on paper.
5. **Scaffold the verdict**, never give it: "Moves if ..." followed by the conditions, each ending in a `[BAM]` blank
   or a question for the screen (hybrid days, the pay tier for the city, relocation assistance, whether a location
   field is a residence requirement). Done when the scaffold contains no verdict word of its own ("should", "worth
   it", "yes", "no").
6. **Record what failed.** A site that answers 403, a JavaScript shell, a 404 on a guessed address: say so, name the
   substitute source, and stop there. Done when every blocked fetch is in section 4 with the alternative used.
7. **Check** with the list below, then report the file path, the criteria, the quoted terms with fetch time, the
   headline figures with sources, and section 4 in plain text.

## Output

`plans/job-prep/<YYYY-MM-DD>-relocation-<company-slug>.md` (gitignored; never staged). Sections, in order:

1. Criteria (K1 to K11 with dossier lines) and the business-sense line.
2. The posting: location terms verbatim with fetch time, relocation assistance, hybrid days, travel, posted pay,
   the city, the verdict scaffold.
3. The city: rent (two indexes, month named), deposit law, state and city income tax (rates, not advice), sales tax,
   cost-of-living index with its base, airports and hub carriers, pro teams and major college programs within about
   90 minutes with venue cities (drive times unmeasured unless a routing source is fetched), film and TV production
   presence, tenant protections for a short lease.
4. What could not be verified and why.
5. References, APA 7, alphabetical, hanging indent as plain text, a "Found by" line under each entry, and
   `[Found with AI]` after every entry reached through a web search. Never on an entry whose finding was not recorded.

## Rules that never bend

- **No home city.** The record names none. Never state, guess or imply where BAM lives, and never compare a city
  against wherever he lives today. Every comparison is the target city's figure minus a `[BAM]` blank.
- **His figures are blanks.** Rent paid today, taxes paid today, spend, debt, crew income: `[BAM: ...]`, never an
  estimate. Figures already in the dossier are pointed to, not recomputed.
- **Sources.** APA 7 in-line citations and a References section. No AI tool, chatbot answer or AI-written page is a
  source. Every source is fetched in the session that cites it.
- **User-Agent** exactly `WitUS (https://www.witus.online)`. Never send a name, email, location or any other personal
  data. A block (403, challenge page, application shell) is reported and another source is used; never work around it.
- **Style.** Zero em or en dashes (write "to" for ranges). No exclamation points. Dollar figures as posted.
- **Challenge rule.** The skill lays out figures and the case on each side; the verdict is BAM's. A finding that cuts
  against the move is written as plainly as one that favors it.

## How to verify

- `/usr/bin/grep -cE $'\u2014|\u2013' <file>` prints 0 (grep exit 1 means 0 matches).
- `LC_ALL=C grep -c $'\x21' <file>` prints 0 (no exclamation points).
- `grep -ciE 'current cit[y]|lives i[n]|his cit[y]' <file>` prints 0 (no comparison against where he lives today).
- Every `(Author, year)` in the text has an entry in References; every entry has a "Found by" line.
- Every quoted location term appears verbatim in the fetched ATS record saved in the session's scratchpad.
- Every figure in section 3 carries a citation, or section 4 names it.
- The verdict scaffold contains at least one `[BAM]` blank and no verdict of its own.
