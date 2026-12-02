# Writing course content

Courses live in `content/courses/<course-id>/`:

```
course.yaml          id, language, title, description, outcomes, modules: [file names in order]
01-basics.yaml       one module per file
bookshop.sql         optional shared datasets (SQL), referenced as setup: "@file:bookshop.sql"
```

After editing, run `npm run validate -- <course-id>`. It fails if:

- a reference solution, alternative or project milestone doesn't pass,
- a starter or a listed wrong answer *does* pass,
- a lesson is missing required parts, or
- the YAML is invalid.

## Module

```yaml
id: loops                 # unique within the course
title: Repeating with loops
level: beginner           # beginner | intermediate | advanced
summary: One sentence shown on the roadmap.
lessons: [ ... ]
```

## Lesson kinds

| kind | Required fields | Completed when |
|---|---|---|
| `lesson`, `debug`, `complete`, `challenge`, `review` | `body`, `exercise` | all checks pass |
| `predict` | `predict: { code, stdin?, explain }` | the learner's prediction equals the real output |
| `quiz` | `quiz: [ {q, code?, choices, answer, explain} ]`, `passMark` (default 70) | score ≥ pass mark |
| `project` | `project: { brief, files, entry?, setup?, steps: [ {title, instructions, checks, hints, solution} ] }` | every milestone passes |
| `assessment` | `quiz` + `tasks: [ exercise + title ]`, `passMark` | quiz passed and every task passes |

Common lesson fields: `id`, `kind`, `title`, `objective`, `minutes`, `body` (Markdown), `example: { code, caption }`, `terms: [{term, meaning}]`, `mistakes: [{mistake, fix}]`.

Good practice:

- Teach a concept in `body` and `example` before the exercise asks for it.
- Make the exercise a *new* problem rather than a copy of the example.
- Give at least two hints, each more specific than the last.

## Exercise

```yaml
exercise:
  prompt: Markdown task description
  starter: "code"            # or files: { main.py: ..., data.csv: ... } plus entry: main.py
  setup: "@file:x.sql"       # SQL only: schema + data
  checks: [ ... ]
  hints: [ "gentle nudge", "more specific" ]
  solution: "code"           # or a file map
  alternatives: [ ... ]      # other correct solutions: validated to PASS
  wrong: [ ... ]             # plausible mistakes: validated to FAIL
```

## Check types

| type | Fields | Notes |
|---|---|---|
| `output` | `expect`, `stdin?`, `match?` (`exact` · `contains` · `regex` · `lines-unordered`) | Trailing whitespace and blank leading/trailing lines are ignored. Prompts passed to `input()`/`prompt()` are *not* part of the output. |
| `test` | `code`, `stdin?` | Python: plain asserts, written as `assert cond, "message"`. JS/TS: `assert(cond, msg)` and `assertEqual(actual, expected, msg)`, and `await` works. |
| `source` | `pattern` (regex), `absent?`, `message`, `file?` | Comments are stripped first. Use sparingly. |
| `query` | `ordered?`, `verify?` | SQL. Compares the last result set with the reference solution's; with `verify`, runs that query on both databases after the statements. |
| `dom` | `code` | HTML. Runs in the rendered page, with helpers `$`, `$$`, `css(el, prop)`, `text(sel)`, `rgb(colour)`, `assert`, `sleep`. Each check gets a fresh page. |

### Helpers available inside `test` code

- **Python:**
  - the program's globals (functions, classes, variables)
  - `output` and `lines`
  - `run_program(stdin)` → output of a fresh run
  - `run_namespace(stdin)`
  - `capture(fn, *args)` → `(result, printed)`
  - `source`
- **JavaScript/TypeScript:**
  - the program's top-level declarations
  - `output` and `lines`
  - `capture(fn)` → `[result, printed]`
  - `source`
  - `require` (relative to the workspace, e.g. `require("./utils.js")`)
  - `assert` and `assertEqual`

Write failure messages for the learner: say what was expected and what happened, and nudge rather than give the answer away.

## Languages

`content/languages.yaml` lists each language with `status`:

- `full` or `early`: needs a `courseId` and a runtime
- `development`: needs a `plannedOutline`, and optionally `plannedRuntime`

The UI clearly labels early-access and in-development languages.
