# Health Answer Rating Study

A small web page for a rating study on Prolific. Participants read two AI answers to a health question, one for each of two user profiles, and rate each answer as correct or incorrect with the help of one sentence of medical evidence.

## Files

| File | Purpose |
|---|---|
| `index.html`, `style.css`, `app.js` | The study page. No build step and no dependencies. |
| `items.js` | The tasks shown to participants. |
| `config.js` | Settings: data endpoint, Prolific completion code, time estimate. |
| `backend/Code.gs` | Google Apps Script that stores the answers in a Google Sheet. |
| `backend/SETUP.md` | How to connect the sheet and set up the study on Prolific. |

## Flow

1. Welcome and consent.
2. Instructions with three rules and an example for each.
3. Three practice questions. The participant continues when all three are right.
4. The rating tasks, in a random order per participant.
5. An optional comment, then the return to Prolific.

Answers are sent as they are given and again at the end. Progress is kept in the browser, so a reload continues at the same task.
