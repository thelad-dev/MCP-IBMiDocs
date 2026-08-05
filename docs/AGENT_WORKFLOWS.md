# Agent usage of IBM i Docs

Language: **English** | [Deutsch](de/AGENT_WORKFLOWS.md)

## Main contract

The default MCP profile is `agent` and exposes a single tool:

| Tool | Responsibility |
| --- | --- |
| `ibmi_docs_assist` | Receive the full IBM i task and return only the final technical answer. |

The agent does not need to know the retrieval architecture or chain tools manually.

```text
human -> agent -> ibmi_docs_assist -> final answer
```

Internally the server may run embeddings, multi-perspective searches, reranking,
reads, and relevance checks. None of those details are part of the normal public response.

## What to send

`ibmi_docs_assist` accepts a small schema:

- `question`: full task or question.
- `code`: related source, if present.
- `language`: language or technology, if known.
- `version`: preferred IBM i release, if applicable.

Conceptual example:

```json
{
  "question": "How do I compile an RPGLE module?",
  "language": "RPGLE",
  "version": "7.5"
}
```

## What the agent receives

The tool returns exactly one `content` block of type text:

```json
{
  "content": [
    {
      "type": "text",
      "text": "Create RPG Module (CRTRPGMOD) command"
    }
  ]
}
```

It does not return `structuredContent`. It also does not expose:

- corpus indexes;
- embedding or reranking scores;
- document or passage IDs;
- retrieval plans;
- derived queries;
- internal reads;
- coverage or traces;
- instructions to call another tool.

If there is insufficient documentary support, the response states that directly instead of
filling the space with a tangential topic.

## Task examples

### RPGLE or SQLRPGLE development

Send the full task, existing code, and release when available. The agent can
use the documentary response as a basis to create or fix source.

### CLLE

Include the goal and relevant CL fragment. For errors, add the message ID and context
from the joblog or compile.

### DDS

Describe whether it is PF, LF, DSPF, or PRTF and what behavior you want. Selecting a corpus category is not required.

### IBM i administration

State the operational need in natural language: active jobs, joblogs, locks, objects,
members, libraries, queues, or subsystems. A server's proper names may be included as
context; the MCP retrieves applicable general documentation.

### Versions

If you ask for IBM i 7.6 and relevant documentation is only available in another corpus release, the
response may use it but must explicitly state which version it is citing.

## Advanced profiles

The following profiles are opt-in and intended for operators who need to inspect the
runtime:

- `standard`: high-level aliases;
- `full`: search, read, sections, ranking, quality, and traces;
- `maintainer`: advanced project operation.

### PowerShell

```powershell
$env:IBMI_DOCS_TOOL_PROFILE = 'full'
ibmi-docs-mcp
```

### Bash

```bash
export IBMI_DOCS_TOOL_PROFILE=full
ibmi-docs-mcp
```

Advanced tools may return structured data because their purpose is explicit diagnosis.
That does not change the clean contract of `ibmi_docs_assist`.

## Sync

`ibmi_docs_sync` is maintenance. It does not appear in the `agent` profile and registers only when the
operator enables an advanced profile together with `IBMI_DOCS_ALLOW_NETWORK_SYNC=1`.

It must never be used as a prerequisite step to answer a documentary query.

## Local traces

Telemetry is optional, local, and disabled by default:

### PowerShell

```powershell
$env:IBMI_DOCS_TRACE = '1'
$env:IBMI_DOCS_TRACE_FILE = '$HOME\Workspaces\MCP-IBMiDocs\data\ibmi-docs-trace.ndjson'
ibmi-docs trace-report --limit 30
```

### Bash

```bash
export IBMI_DOCS_TRACE=1
export IBMI_DOCS_TRACE_FILE="$HOME/MCP-IBMiDocs/data/ibmi-docs-trace.ndjson"
ibmi-docs trace-report --limit 30
```

A maintainer can use it to reproduce difficult queries without polluting the end-user agent context.

## Optional Skill

The Skill `skills/ibmi-docs/SKILL.md` helps compatible clients decide when to invoke the MCP,
but it is not a runtime requirement. Autonomy and the output contract live inside the server.

## Checklist

- Was only `ibmi_docs_assist` called in the normal profile?
- Does the request contain the full task and available code?
- Does the response contain a single text block?
- Do internal JSON, scores, IDs, or plans appear?
- Is lack of support communicated clearly instead of returning another topic?
- When another release is used, does the response indicate the version?
