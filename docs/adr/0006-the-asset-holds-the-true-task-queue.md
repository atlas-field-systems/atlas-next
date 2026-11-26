---
status: accepted
date: 2026-11-26
---

# The Asset holds the true Task queue

The Asset's copy of its Task queue is the truth. Core shows the last order the Asset reported. Adding, moving or removing a Task is a request that shows as pending until the Asset confirms it. We chose this over Core owning the queue so the operator never sees an order the Asset isn't running, at the cost of visible delay on slow links.

How the order reaches the Asset: ADR-0019.
