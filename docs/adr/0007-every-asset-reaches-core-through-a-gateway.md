---
status: accepted
date: 2026-11-26
---

# Every Asset reaches Core through a gateway

Every Asset reaches Core through a gateway and a Fieldlink, even an Asset on IP. Core talks only to gateways, Command Interfaces and Plugins, never to Assets directly. We accept running a gateway even for a Wi-Fi drone so the Core API can be set in stone. Any different link or API shape near the Asset belongs in a Fieldlink, such as an IP Fieldlink, not in Core.
