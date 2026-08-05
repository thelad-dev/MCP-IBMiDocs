---
name: ibmi-docs
description: Use when answering, planning, coding, debugging, reviewing, compiling or explaining anything related to IBM i/AS400, RPGLE, SQLRPGLE, CLLE, DDS, Db2 for i, 5250 commands, messages, jobs, objects or libraries.
---

# IBM i Docs MCP usage Skill

Language: **English** | [Deutsch](SKILL.de.md)

## Purpose

Use the `ibmi-docs` MCP to check IBM i answers against the local documentary corpus before
responding or modifying code. The MCP is designed for agents: in the normal profile the main entry
is `ibmi_docs_assist`.

## Main rule

For any IBM i/AS400 task, call `ibmi_docs_assist` first with the full task.

Include, when available:

- `question`: what the user wants to achieve.
- `language`: `RPGLE`, `SQLRPGLE`, `CLLE`, `DDS`, `COBOL`, `Db2 for i`, or other IBM i technology.
- `version`: target IBM i release if the user provided it.
- `code`: relevant code for review or correction.

## Do not delegate sub-tools to the user

Use directly the single text block returned by `ibmi_docs_assist`. Do not ask the user or the agent to manually call `ibmi_docs_read`, `ibmi_docs_sections`, or
`ibmi_docs_search`.

Low-level tools are only for audit or debugging if the operator enabled an advanced profile.

The normal profile does not expose JSON, scores, IDs, plans, coverage, or read documents. That data is
maintenance telemetry and must not be requested during a user task.

## Do not use sync to answer

Do not call `ibmi_docs_sync` to resolve a user query. Syncing or rebuilding the corpus
is maintenance, not documentary query. If the tool does not appear, that is correct.

## Recommended patterns

### Create or fix RPGLE/SQLRPGLE

Call `ibmi_docs_assist` with:

- `language`: `RPGLE` or `SQLRPGLE`.
- `code`: source if present.

Then use the output to propose source, compile commands, and a validation checklist.

### Create or fix CLLE

Call `ibmi_docs_assist` with:

- `language`: `CLLE`.
- `code`: source if present.

Review commands, parameters, `MONMSG`, messages, and suggested validations in the response.

### Design DDS or display/report

Call `ibmi_docs_assist` with `language: DDS` and the full task. Use the final response to avoid
inventing keywords, record levels, keys, indicators, or constraints.

### Commands, jobs, locks, objects, or administration

Call `ibmi_docs_assist` with the full command or need. If the user asks "how do I see
active jobs" or "how do I review locks", the tool itself should return applicable documentary
guidance; do not request a second call or retrieval metadata.

For IBM i administration, include known commands or concepts in the question when available: `WRKACTJOB`, `WRKOBJLCK`, `DSPJOB`, `WRKJOB`, joblog, object, member, library,
subsystem/job queue. The MCP expands these terms and retrieves procedural topics even when there is no
perfect canonical page per command.

### RNF/CPF/MCH/SQL messages

Call `ibmi_docs_assist` with the exact message and all available context.

## How to use the output

The public output is already the final answer. If it states that it did not find sufficiently related documentary evidence, do not invent syntax or parameters; communicate that limitation and continue
only with another verifiable source.
