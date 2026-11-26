---
status: accepted
date: 2026-11-26
---

# Everything connected is fully trusted

Any program connected to Core (Command Interface, gateway, Plugin) can read everything and do anything. There are no per-program permissions. Security happens at the connection: who may connect at all. We chose this over a permission system to keep less code to build and maintain.
