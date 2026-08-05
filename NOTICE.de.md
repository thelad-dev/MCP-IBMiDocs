Language: [English](NOTICE.md) | **Deutsch**

# NOTICE

## Unabhängiges Projekt

MCP IBM i Docs ist ein community-basiertes, unabhängiges Projekt. Es ist nicht mit IBM verbunden, gesponsert, genehmigt oder von IBM gewartet.

## Marken

IBM, IBM i, AS/400, Rational Developer for i, RDi, Db2 und andere in diesem Repository genannte IBM-Produkt- oder Servicenamen können Marken oder eingetragene Marken der International Business Machines Corporation in den USA und/oder anderen Ländern sein.

Die Nutzung dieser Namen ist ausschließlich nominativ und beschreibend: zur Identifikation von Technologien, technischer Dokumentation und Kompatibilität. Dieses Projekt nutzt keine IBM-Logos oder IBM-Visuelle-Identität-Elemente.

Offizielle IBM-Referenz zu Copyright und Marken:

- https://www.ibm.com/legal/copyright-trademark

## IBM- und Drittanbieter-Dokumentation

Die ISC-Lizenz des Repositories gilt ausschließlich für Originalcode, Skripte, Konfiguration und für dieses Projekt erstellte Originaldokumentation. Sie gilt nicht für Dokumentation, Publikationen, Beispiele, Seiten, Texte, Marken, Handelsnamen oder sonstiges Material von IBM oder Dritten.

Inhalt aus IBM Documentation, IBM Docs, IBM Rational Developer for i Help oder anderen IBM-Quellen bleibt im Eigentum von IBM unter den jeweils geltenden Bedingungen. Dieses Projekt bewahrt Quellen-Metadaten, Version, kanonische URL, Hashes und Coverage-Manifeste zur technischen Nachverfolgbarkeit.

Relevante offizielle Referenzen:

- https://www.ibm.com/legal/terms
- https://www.ibm.com/docs
- https://www.ibm.com/legal/copyright-trademark

## Keine offizielle Unterstützung

Die Veröffentlichung dieses Projekts, seiner Indizes, Data Packs oder MCP-Tools impliziert keine Prüfung, Genehmigung, Unterstützung oder Zertifizierung durch IBM.

## Abgeleitetes semantisches Modell

Das lokale Modell `ibmi-docs/multilingual-e5-base-ibmi-v1` ist eine Anpassung von
[`intfloat/multilingual-e5-base`](https://huggingface.co/intfloat/multilingual-e5-base),
veröffentlicht unter MIT-Lizenz. Die Kopie dieser Lizenz liegt beim Modell unter
`models/ibmi-e5-base-finetuned-v1/LICENSE-MIT.txt`. Der neuronale Head
`ibmi-docs/e5-query-to-corpus-head-v1` transformiert Embeddings dieses Modells und wurde
gegen Vektoren des IBM-i-Data-Packs trainiert; Gewichte und dieselbe MIT-Lizenz liegen unter
`models/ibmi-neural-query-head-v1/`.

Der lokale Reranker leitet ab von
[`cross-encoder/mmarco-mMiniLMv2-L12-H384-v1`](https://huggingface.co/cross-encoder/mmarco-mMiniLMv2-L12-H384-v1).
Dieses Basismodell wird unter Apache License 2.0 verteilt; die Lizenzkopie liegt unter
`models/ibmi-reranker-finetuned-v1/LICENSE-APACHE-2.0.txt`.
Externe Datasets aus dem Fine-Tuning sind weder im npm-Paket noch Teil des Runtime-Corpus enthalten.

## Korrektur- oder Entfernungsanfragen

Rechteinhaber, die Material im Repository korrigiert, anders zugeschrieben oder entfernt haben wollen, können ein Issue mit den nötigen Details zur Prüfung öffnen.
