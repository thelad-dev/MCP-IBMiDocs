# Usage recipes

Language: **English** | [Deutsch](de/RECIPES.md)

These recipes use the contract a normal agent sees: a single tool, `ibmi_docs_assist`, and a
single final answer. You do not need to choose categories, search IDs, or chain reads.

## 1. Diagnose an RNF message

```json
{
  "question": "Diagnose RNF5393 during compilation of this RPGLE source and tell me what to review.",
  "language": "RPGLE",
  "code": "...related source..."
}
```

The MCP internally retrieves documentation it considers relevant. If it does not find sufficient
support for that message, it states that directly instead of substituting another RNF.

## 2. Compile RPGLE or SQLRPGLE

```json
{
  "question": "How do I compile this SQLRPGLE source with embedded SQL and /COPY?",
  "language": "SQLRPGLE",
  "version": "7.5",
  "code": "...related source..."
}
```

You do not need to call search, read, or sections first. `ibmi_docs_assist` performs retrieval and
returns the final technical guidance.

## 3. Query modern RPG

```json
{
  "question": "Explain how to send a message to the joblog with SND-MSG, %MSG, and %TARGET.",
  "language": "RPGLE",
  "version": "7.6"
}
```

The public response does not include scores, chunk IDs, derived queries, or the internal corpus path.

## 4. Create DDS

```json
{
  "question": "Design a DDS PF with a composite key and explain the relevant keywords.",
  "language": "DDS",
  "version": "7.4"
}
```

Include constraints or functional decisions in `question`; the MCP cannot infer business rules
that are not present in the request.

## 5. IBM i administration

```json
{
  "question": "How do I review active jobs and then inspect the joblog of one of them?",
  "version": "7.5"
}
```

Server-specific object, program, library, or table names may be sent as
context. The engine retrieves applicable general documentation without requiring those names to exist in
the corpus.

## 6. Data and Db2 for i

```json
{
  "question": "What Db2 for i data type should I use to store a time without date and how is it represented?",
  "version": "7.5"
}
```

If related documentation is only available in another Data Pack release, the response
may use it but must identify the release actually consulted.

## Equivalent CLI usage

```bash
ibmi-docs assist "What is the command used to invoke RLU?"
ibmi-docs assist "How do I compile an RPGLE module?" --language RPGLE --ibmi-version 7.5
```

The CLI prints only the final answer. Internal diagnostics appear only when a
maintainer explicitly requests them:

```bash
ibmi-docs assist "How do I compile an RPGLE module?" --language RPGLE --debug-json
```

## Debugging for maintainers

Search, read, ranking, quality, and trace tools are reserved for advanced profiles. They should not
be enabled for daily agent use:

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

To measure the same contract an end user receives, use MCP tests over `stdio` and the
question-bank gate. Do not use internal `CorpusRepository` results as a substitute for a
real MCP call.
