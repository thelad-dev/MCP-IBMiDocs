Language: [English](SECURITY.md) | **Deutsch**

# Sicherheitsrichtlinie

## Probleme melden

Issue privat oder öffentlich auf GitHub öffnen mit:

- Paketversion
- Data-Pack-Version
- Betriebssystem
- Reproduktionsschritte
- relevante Logs ohne Secrets

## Geltungsbereich

Dieses Projekt ist ein lokaler dokumentarischer MCP. Nützliche Sicherheitsmeldungen umfassen:

- unerwartete Befehlsausführung
- Lesen außerhalb des konfigurierten Data Packs
- Offenlegung lokaler Pfade oder Secrets
- Umgehung der Anti-RDi-Runtime-Richtlinie
- Abhängigkeits-Schwachstellen
- Korruption von Data Packs

## Runtime-Richtlinie

Die öffentliche Runtime darf weder erfordern noch abfragen:

- installiertes RDi
- aktives Eclipse Help
- private lokale Endpunkte von Eclipse/RDi Help, nur für Bootstrap
- lokale Bootstrap-Endpunkte

`ibmi_docs_sync` darf nur öffentliches IBM Docs abfragen, wenn explizit mit `IBMI_DOCS_ALLOW_NETWORK_SYNC=1` aktiviert.
