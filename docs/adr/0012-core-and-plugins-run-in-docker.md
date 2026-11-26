---
status: accepted
date: 2026-11-26
---

# Core and Plugins run in Docker

Core and every Plugin run in Docker on Core's machine, managed from a terminal app (TUI) that installs, starts, updates and stops Core and installs and runs Plugins. We chose this over installing directly on the host so the owner can install and update everything with one tool and keep it organized.

Working choice (agent, owner delegated the layout): one Docker Compose project for Core's machine, with one container for Core and one per running Plugin.
