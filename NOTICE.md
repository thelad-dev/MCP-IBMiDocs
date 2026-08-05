# NOTICE

Language: **English** | [Deutsch](NOTICE.de.md)

## Independent project

MCP IBM i Docs is a community, independent project. It is not affiliated with, sponsored by, approved by, or maintained by IBM.

## Trademarks

IBM, IBM i, AS/400, Rational Developer for i, RDi, Db2, and other IBM product or service names mentioned in this repository may be trademarks or registered trademarks of International Business Machines Corporation in the United States and/or other countries.

Use of those names is strictly nominative and descriptive: they identify technologies, technical documentation, and compatibility. This project does not use IBM logos or IBM visual identity elements.

Official IBM reference on copyright and trademarks:

- https://www.ibm.com/legal/copyright-trademark

## IBM and third-party documentary content

The repository's ISC license applies only to original code, scripts, configuration, and original documentation created for this project. It does not apply to documentation, publications, examples, pages, text, trademarks, trade names, or other materials from IBM or third parties.

Any content from IBM Documentation, IBM Docs, IBM Rational Developer for i help, or other IBM sources retains IBM's ownership and applicable terms. This project keeps source metadata, version, canonical URL, hashes, and coverage manifests for technical traceability.

Relevant official references:

- https://www.ibm.com/legal/terms
- https://www.ibm.com/docs
- https://www.ibm.com/legal/copyright-trademark

## No official endorsement

Publishing this project, its indexes, Data Packs, or MCP tools does not imply review, approval, endorsement, or certification by IBM.

## Derived semantic model

The local model `ibmi-docs/multilingual-e5-base-ibmi-v1` is an adaptation of
[`intfloat/multilingual-e5-base`](https://huggingface.co/intfloat/multilingual-e5-base),
published under the MIT license. A copy of that license ships with the model in
`models/ibmi-e5-base-finetuned-v1/LICENSE-MIT.txt`. The neural head
`ibmi-docs/e5-query-to-corpus-head-v1` transforms embeddings from that model and was
trained against IBM i Data Pack vectors; its weights and the same MIT license
ship in `models/ibmi-neural-query-head-v1/`.

The local reranker derives from
[`cross-encoder/mmarco-mMiniLMv2-L12-H384-v1`](https://huggingface.co/cross-encoder/mmarco-mMiniLMv2-L12-H384-v1).
This base model is distributed under Apache License 2.0; a copy of the license
ships in `models/ibmi-reranker-finetuned-v1/LICENSE-APACHE-2.0.txt`.
External datasets used during tuning are not included in the npm package and are not part of the
runtime corpus.

## Correction or takedown requests

If a rights holder believes material in the repository should be corrected, attributed differently, or removed, they may open an issue in the repository with the details needed for review.
