---
status: accepted
date: 2026-11-26
---

# Plugins and gateways connect to Core the same way

Plugins and gateways use one way of connecting to Core: connect, register, and declare what they offer. Gateways offer Assets; Plugins offer actions, through Plugin-specific parts of the Core API. Core does not limit what a Plugin may do, including creating Tasks. Closing that door would add code to maintain; a Plugin that should not create Tasks is simply built not to.
